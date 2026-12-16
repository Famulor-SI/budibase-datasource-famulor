import { describe, it, expect } from "@jest/globals"
import FamulorIntegration from "../src/datasource"
import { API_ROOT, FamulorApiError, transcriptText, requireE164, page } from "../src/famulor"
import { mockFetch, ASSISTANT_ID, CALL_ID, CAMPAIGN_ID, NUMBER_ID } from "./helpers"

const KEY = "fam_test_key_123"

function make(responses: Parameters<typeof mockFetch>[0]) {
  const m = mockFetch(responses)
  return { ds: new FamulorIntegration({ apiKey: KEY }, m.fn), calls: m.calls }
}

describe("configuration", () => {
  it("requires an API key", () => {
    expect(() => new FamulorIntegration({ apiKey: "  " }, async () => ({}))).toThrow(/API key/)
  })

  it("sends the key as Bearer token to the fixed Famulor host", async () => {
    const { ds, calls } = make([{ body: { data: [] } }])
    await ds.listAssistants({})
    expect(calls[0].url).toBe(`${API_ROOT}/assistants?limit=50&offset=0`)
    expect(calls[0].init.headers.Authorization).toBe(`Bearer ${KEY}`)
    expect(calls[0].init.method).toBe("GET")
    expect(calls[0].init.redirect).toBe("error")
  })
})

describe("testConnection", () => {
  it("reports success", async () => {
    const { ds, calls } = make([{ body: { data: [] } }])
    await expect(ds.testConnection()).resolves.toEqual({ connected: true })
    expect(calls[0].url).toContain("/assistants?limit=1")
  })

  it("reports an invalid key without echoing it", async () => {
    const { ds } = make([{ status: 401, body: { error: { code: "unauthorized", message: `bad key ${KEY}` } } }])
    const info = await ds.testConnection()
    expect(info.connected).toBe(false)
    expect(info.error).toContain("401 (unauthorized)")
    expect(info.error).not.toContain(KEY)
  })
})

describe("read queries", () => {
  it("lists assistants with clamped paging", async () => {
    const { ds, calls } = make([{ body: { data: [{ id: ASSISTANT_ID, name: "A" }], meta: {} } }])
    const out = await ds.listAssistants({ limit: "500", offset: "-3" })
    expect(out).toEqual([{ id: ASSISTANT_ID, name: "A" }])
    expect(calls[0].url).toBe(`${API_ROOT}/assistants?limit=200&offset=0`)
  })

  it("lists calls with filters mapped to API names and empty filters dropped", async () => {
    const { ds, calls } = make([{ body: { data: [{ id: CALL_ID }] } }])
    await ds.listCalls({
      assistantId: ASSISTANT_ID,
      campaignId: "",
      status: "Completed",
      direction: "inbound",
      from: "2026-12-01",
      search: " refund ",
      limit: 10,
    })
    const url = new URL(calls[0].url)
    expect(url.pathname).toBe("/api/v1/calls")
    expect(Object.fromEntries(url.searchParams)).toEqual({
      assistant_id: ASSISTANT_ID,
      status: "completed",
      direction: "inbound",
      from: "2026-12-01",
      q: "refund",
      limit: "10",
      offset: "0",
    })
  })

  it("rejects bad filters before any request", async () => {
    const { ds, calls } = make([{ body: { data: [] } }])
    await expect(ds.listCalls({ status: "done" })).rejects.toThrow(/Status must be one of/)
    await expect(ds.listCalls({ assistantId: "42" })).rejects.toThrow(/UUID/)
    await expect(ds.listCalls({ from: "yesterday" })).rejects.toThrow(/ISO 8601/)
    await expect(ds.listCalls({ limit: "1.5" })).rejects.toThrow(/whole number/)
    expect(calls).toHaveLength(0)
  })

  it("gets a call and adds a flat transcript", async () => {
    const { ds, calls } = make([
      {
        body: {
          data: {
            id: CALL_ID,
            status: "completed",
            transcript: { items: [{ role: "assistant", content: ["Hallo", "!"] }, { role: "user", content: "Hi" }, { role: "tool", content: [] }] },
          },
        },
      },
    ])
    const [call] = await ds.getCall({ callId: CALL_ID })
    expect(calls[0].url).toBe(`${API_ROOT}/calls/${CALL_ID}`)
    expect(call.transcript_text).toBe("assistant: Hallo !\nuser: Hi")
    expect(call.status).toBe("completed")
  })

  it("requires a call ID", async () => {
    const { ds } = make([{ body: { data: {} } }])
    await expect(ds.getCall({})).rejects.toThrow(/Call ID is required/)
  })

  it("lists campaigns, campaign stats and phone numbers", async () => {
    const { ds, calls } = make([
      { body: { data: [{ id: CAMPAIGN_ID, status: "running" }] } },
      { body: { data: { campaign_id: CAMPAIGN_ID, total_leads: 3 } } },
      { body: { data: [{ id: NUMBER_ID }] } },
    ])
    expect(await ds.listCampaigns({ status: "running" })).toHaveLength(1)
    expect(await ds.getCampaignStats({ campaignId: CAMPAIGN_ID })).toEqual([{ campaign_id: CAMPAIGN_ID, total_leads: 3 }])
    expect(await ds.listPhoneNumbers({ assistantId: ASSISTANT_ID })).toEqual([{ id: NUMBER_ID }])
    expect(calls.map(c => new URL(c.url).pathname)).toEqual([
      "/api/v1/campaigns",
      `/api/v1/campaigns/${CAMPAIGN_ID}/stats`,
      "/api/v1/phone-numbers",
    ])
    expect(calls[0].url).toContain("status=running")
  })

  it("raises Famulor's error code and message", async () => {
    const { ds } = make([{ status: 403, body: { error: { code: "insufficient_scope", message: "calls:read required" } } }])
    await expect(ds.listCalls({})).rejects.toThrow("Famulor API error 403 (insufficient_scope): calls:read required")
  })

  it("rejects a 2xx answer without the data envelope", async () => {
    const { ds } = make([{ raw: "<html>proxy</html>" }])
    await expect(ds.listAssistants({})).rejects.toThrow(/expected JSON envelope/)
  })

  it("reports network errors", async () => {
    const ds = new FamulorIntegration({ apiKey: KEY }, async () => {
      throw new Error("ECONNRESET")
    })
    await expect(ds.listAssistants({})).rejects.toThrow("Could not reach Famulor: ECONNRESET")
  })

  it("is a FamulorApiError for non-2xx answers", async () => {
    const { ds } = make([{ status: 429, raw: "slow down" }])
    const err = await ds.listAssistants({}).catch(e => e)
    expect(err).toBeInstanceOf(FamulorApiError)
    expect(err.status).toBe(429)
    expect(err.message).toContain("slow down")
  })
})

describe("makeCall", () => {
  it("posts one call with variables, once", async () => {
    const { ds, calls } = make([{ status: 201, body: { data: { id: CALL_ID, status: "queued" } } }])
    const out = await ds.makeCall({
      assistantId: ASSISTANT_ID,
      toNumber: "+49 30 654321",
      variables: '{"customer_name":"Anna","vip":true,"visits":3}',
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].init.method).toBe("POST")
    expect(calls[0].url).toBe(`${API_ROOT}/calls`)
    expect(JSON.parse(calls[0].init.body)).toEqual({
      assistant_id: ASSISTANT_ID,
      to_number: "+4930654321",
      variables: { customer_name: "Anna", vip: true, visits: 3 },
    })
    expect(out).toEqual([{ queued: false, id: CALL_ID, status: "queued" }])
  })

  it("returns the scheduled callback when the call waits for a line", async () => {
    const { ds, calls } = make([{ status: 202, body: { data: { queued: true, scheduled_callback_id: "cb-1" } } }])
    const out = await ds.makeCall({ assistantId: ASSISTANT_ID, toNumber: "+4930654321", waitForCapacity: "true" })
    expect(JSON.parse(calls[0].init.body).wait_for_capacity).toBe(true)
    expect(out).toEqual([{ queued: true, scheduled_callback_id: "cb-1" }])
  })

  it("refuses a caller ID together with waiting, before any request", async () => {
    const { ds, calls } = make([{ body: { data: {} } }])
    await expect(
      ds.makeCall({ assistantId: ASSISTANT_ID, toNumber: "+4930654321", phoneNumberId: NUMBER_ID, waitForCapacity: true })
    ).rejects.toThrow(/assigned number/)
    expect(calls).toHaveLength(0)
  })

  it("sends an explicit caller ID when not waiting", async () => {
    const { ds, calls } = make([{ status: 201, body: { data: { id: CALL_ID } } }])
    await ds.makeCall({ assistantId: ASSISTANT_ID, toNumber: "+4930654321", phoneNumberId: NUMBER_ID })
    expect(JSON.parse(calls[0].init.body).phone_number_id).toBe(NUMBER_ID)
  })

  it.each([
    [{ assistantId: ASSISTANT_ID, toNumber: "030123456" }, /E\.164/],
    [{ assistantId: ASSISTANT_ID, toNumber: "+49\u0663\u0660\u0661\u0662\u0663\u0664\u0665\u0666" }, /E\.164/],
    [{ assistantId: "abc", toNumber: "+4930123456" }, /UUID/],
    [{ assistantId: ASSISTANT_ID, toNumber: "+4930123456", variables: '{"Name":"x"}' }, /lowercase/],
    [{ assistantId: ASSISTANT_ID, toNumber: "+4930123456", variables: '{"a":{"b":1}}' }, /string, number or boolean/],
    [{ assistantId: ASSISTANT_ID, toNumber: "+4930123456", variables: "[1]" }, /JSON object/],
    [{ assistantId: ASSISTANT_ID, toNumber: "+4930123456", variables: `{"a":"${"x".repeat(2001)}"}` }, /longer than 2000/],
  ])("validates input %#", async (input, error) => {
    const { ds, calls } = make([{ body: { data: {} } }])
    await expect(ds.makeCall(input)).rejects.toThrow(error)
    expect(calls).toHaveLength(0)
  })
})

describe("addCampaignLead", () => {
  it("posts a single lead object", async () => {
    const { ds, calls } = make([{ status: 201, body: { data: { id: "lead-1", phone: "+4915123456789" } } }])
    const out = await ds.addCampaignLead({
      campaignId: CAMPAIGN_ID,
      phone: "+49 151 23456789",
      name: " Anna ",
      email: "anna@example.com",
      customFields: { plan: "pro" },
    })
    expect(calls[0].url).toBe(`${API_ROOT}/campaigns/${CAMPAIGN_ID}/leads`)
    expect(JSON.parse(calls[0].init.body)).toEqual({
      phone: "+4915123456789",
      name: "Anna",
      email: "anna@example.com",
      custom_fields: { plan: "pro" },
    })
    expect(out).toEqual([{ id: "lead-1", phone: "+4915123456789" }])
  })

  it("validates email and campaign ID", async () => {
    const { ds, calls } = make([{ body: { data: {} } }])
    await expect(ds.addCampaignLead({ campaignId: CAMPAIGN_ID, phone: "+4915123456789", email: "nope" })).rejects.toThrow(/Email/)
    await expect(ds.addCampaignLead({ phone: "+4915123456789" })).rejects.toThrow(/Campaign ID/)
    expect(calls).toHaveLength(0)
  })
})

describe("helpers", () => {
  it("prefers structured_transcript", () => {
    expect(transcriptText({ structured_transcript: " a: b ", transcript: [{ role: "x", text: "y" }] })).toBe("a: b")
    expect(transcriptText({ transcript: [{ sender: "user", text: "hi" }] })).toBe("user: hi")
    expect(transcriptText(null)).toBe("")
  })

  it("normalizes numbers and pages", () => {
    expect(requireE164("+1 (415) 555-0100")).toBe("+14155550100")
    expect(page(undefined, undefined)).toEqual({ limit: 50, offset: 0 })
    expect(page(0, 5)).toEqual({ limit: 1, offset: 5 })
  })
})
