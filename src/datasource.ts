import type { ConnectionInfo, IntegrationBase } from "@budibase/types"
import {
  CALL_DIRECTIONS,
  CALL_STATUSES,
  CAMPAIGN_STATUSES,
  FamulorClient,
  FetchLike,
  jsonObject,
  normalizeVariables,
  optionalDate,
  optionalEnum,
  optionalUuid,
  page,
  requireE164,
  requireUuid,
  toBool,
  transcriptText,
} from "./famulor"

export interface FamulorConfig {
  apiKey: string
}

type Fields = Record<string, any>

function rows(payload: { data: any }): any[] {
  const data = payload.data
  if (Array.isArray(data)) return data.filter(item => item && typeof item === "object")
  if (data && typeof data === "object") return [data]
  throw new Error("Famulor returned an unexpected response.")
}

function one(payload: { data: any }): Record<string, any> {
  const data = payload.data
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Famulor returned an unexpected response.")
  }
  return data
}

/**
 * Budibase datasource for Famulor. Every key under `query` in schema.json is a
 * method here; Budibase calls `integration[queryVerb](fields)`.
 * Readable queries return rows; write queries return the created record.
 */
class FamulorIntegration implements IntegrationBase {
  private readonly client: FamulorClient

  constructor(config: FamulorConfig, fetchImpl?: FetchLike) {
    this.client = new FamulorClient(config?.apiKey, fetchImpl)
  }

  async testConnection(): Promise<ConnectionInfo> {
    try {
      await this.client.get("/assistants", { limit: 1 })
      return { connected: true }
    } catch (err: any) {
      return { connected: false, error: err?.message || String(err) }
    }
  }

  async listAssistants(query: Fields = {}) {
    return rows(await this.client.get("/assistants", page(query.limit, query.offset)))
  }

  async listCalls(query: Fields = {}) {
    const params = {
      assistant_id: optionalUuid(query.assistantId, "Assistant ID"),
      campaign_id: optionalUuid(query.campaignId, "Campaign ID"),
      status: optionalEnum(query.status, CALL_STATUSES, "Status"),
      direction: optionalEnum(query.direction, CALL_DIRECTIONS, "Direction"),
      from: optionalDate(query.from, "Created from"),
      to: optionalDate(query.to, "Created to"),
      q: typeof query.search === "string" ? query.search.trim() : undefined,
      ...page(query.limit, query.offset),
    }
    return rows(await this.client.get("/calls", params))
  }

  async getCall(query: Fields = {}): Promise<Record<string, any>[]> {
    const id = requireUuid(query.callId, "Call ID")
    const call = one(await this.client.get(`/calls/${id}`))
    return [{ ...call, transcript_text: transcriptText(call) }]
  }

  async listCampaigns(query: Fields = {}) {
    const params = {
      status: optionalEnum(query.status, CAMPAIGN_STATUSES, "Status"),
      ...page(query.limit, query.offset),
    }
    return rows(await this.client.get("/campaigns", params))
  }

  async getCampaignStats(query: Fields = {}) {
    const id = requireUuid(query.campaignId, "Campaign ID")
    return [one(await this.client.get(`/campaigns/${id}/stats`))]
  }

  async listPhoneNumbers(query: Fields = {}) {
    const params = {
      assistant_id: optionalUuid(query.assistantId, "Assistant ID"),
      ...page(query.limit, query.offset),
    }
    return rows(await this.client.get("/phone-numbers", params))
  }

  /** Adds one lead to a campaign. Does not start the campaign. */
  async addCampaignLead(query: Fields = {}) {
    const id = requireUuid(query.campaignId, "Campaign ID")
    const lead: Record<string, unknown> = { phone: requireE164(query.phone, "Phone") }
    const name = typeof query.name === "string" ? query.name.trim() : ""
    if (name) lead.name = name
    const email = typeof query.email === "string" ? query.email.trim() : ""
    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error("Email must be a valid email address.")
      }
      lead.email = email
    }
    const customFields = jsonObject(query.customFields, "Custom fields")
    if (Object.keys(customFields).length) lead.custom_fields = customFields
    return [one(await this.client.post(`/campaigns/${id}/leads`, lead))]
  }

  /**
   * Starts one outbound call. This dials a real phone number and is billed to
   * the workspace behind the API key. Sent once, never retried.
   */
  async makeCall(query: Fields = {}) {
    const body: Record<string, unknown> = {
      assistant_id: requireUuid(query.assistantId, "Assistant ID"),
      to_number: requireE164(query.toNumber, "Number to call"),
    }
    const callerId = optionalUuid(query.phoneNumberId, "Caller phone number ID")
    const wait = toBool(query.waitForCapacity)
    if (callerId && wait) {
      throw new Error(
        "Waiting for a free line uses the assistant's assigned number. " +
          "Leave the caller phone number ID empty or turn waiting off."
      )
    }
    if (callerId) body.phone_number_id = callerId
    const variables = normalizeVariables(query.variables)
    if (Object.keys(variables).length) body.variables = variables
    if (wait) body.wait_for_capacity = true

    const response = await this.client.post("/calls", body)
    const data = one(response)
    if (response.httpStatus === 202 || data.queued === true) {
      return [
        {
          queued: true,
          scheduled_callback_id: String(data.scheduled_callback_id || ""),
        },
      ]
    }
    return [{ queued: false, ...data }]
  }
}

export default FamulorIntegration
