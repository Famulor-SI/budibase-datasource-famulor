import { describe, it, expect } from "@jest/globals"
import FamulorIntegration from "../src/datasource"

// Read-only live check against app.famulor.io. Runs only with FAMULOR_LIVE=1
// and FAMULOR_TEST_API_KEY set. Never starts a call or writes anything, and
// prints only counts and types (no key, numbers or transcripts).
const key = process.env.FAMULOR_TEST_API_KEY
const live = process.env.FAMULOR_LIVE === "1" && !!key

;(live ? describe : describe.skip)("live (read-only)", () => {
  const ds = new FamulorIntegration({ apiKey: key as string })
  const log: Record<string, unknown> = {}

  it("connects", async () => {
    const info = await ds.testConnection()
    expect(info.connected).toBe(true)
  })

  it("rejects an invalid key", async () => {
    const bad = new FamulorIntegration({ apiKey: "fam_invalid_key_for_test" })
    const info = await bad.testConnection()
    expect(info.connected).toBe(false)
    log.invalidKey = (info.error || "").match(/\d{3} \(\w+\)/)?.[0]
  })

  it("reads assistants, calls, one call, campaigns, stats and numbers", async () => {
    const assistants = await ds.listAssistants({ limit: 3 })
    log.assistants = assistants.length
    expect(assistants.every((a: any) => typeof a.id === "string" && a.id.length === 36)).toBe(true)

    const calls = await ds.listCalls({ limit: 3 })
    log.calls = calls.length
    log.callStatuses = [...new Set(calls.map((c: any) => c.status))]
    if (calls.length) {
      const [call] = await ds.getCall({ callId: calls[0].id })
      log.getCall = { status: call.status, transcriptChars: call.transcript_text.length }
    }

    const campaigns = await ds.listCampaigns({ limit: 3 })
    log.campaigns = campaigns.length
    if (campaigns.length) {
      const [stats] = await ds.getCampaignStats({ campaignId: campaigns[0].id })
      log.statsKeys = Object.keys(stats).length
    }

    const numbers = await ds.listPhoneNumbers({ limit: 3 })
    log.phoneNumbers = numbers.length
    // eslint-disable-next-line no-console
    console.log("LIVE", JSON.stringify(log))
  }, 60000)
})
