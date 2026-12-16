/**
 * Minimal client for the public Famulor REST API v1.
 *
 * The host is fixed to https://app.famulor.io: users never enter a URL, so the
 * plugin cannot be pointed at another address. Requests authenticate with a
 * workspace API key (`fam_...`) as a Bearer token; the key decides the
 * workspace, so no tenant header is sent.
 */

export const API_ROOT = "https://app.famulor.io/api/v1"
export const MAX_PAGE_SIZE = 200
export const REQUEST_TIMEOUT_MS = 30_000

// ASCII digits only: `\d` would accept other Unicode decimal digits.
const E164 = /^\+[1-9][0-9]{7,14}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VARIABLE_NAME = /^[a-z][a-z0-9_]{0,63}$/
const FORBIDDEN_VARIABLE_NAMES = new Set(["constructor", "prototype", "__proto__"])
const MAX_VARIABLE_LENGTH = 2000

export const CALL_STATUSES = [
  "queued",
  "ringing",
  "in_progress",
  "completed",
  "failed",
  "no_answer",
  "busy",
] as const
export const CALL_DIRECTIONS = ["inbound", "outbound", "web"] as const
export const CAMPAIGN_STATUSES = [
  "draft",
  "running",
  "paused",
  "completed",
  "archived",
] as const

export type FetchLike = (url: string, init: any) => Promise<any>

export interface Envelope {
  data: any
  meta?: any
  /** HTTP status of the answer, e.g. 202 for a call queued for a free line. */
  httpStatus: number
}

export class FamulorApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    const label = code ? `${status} (${code})` : String(status)
    super(`Famulor API error ${label}: ${message}`)
    this.name = "FamulorApiError"
    this.status = status
    this.code = code
  }
}

export function requireApiKey(value: unknown): string {
  const key = typeof value === "string" ? value.trim() : ""
  if (!key) {
    throw new Error("Enter a Famulor workspace API key (Settings → API & MCP).")
  }
  if (/\s/.test(key)) {
    throw new Error("The Famulor API key must not contain spaces.")
  }
  return key
}

function text(value: unknown): string {
  if (value === undefined || value === null) return ""
  return String(value).trim()
}

export function requireUuid(value: unknown, label: string): string {
  const id = text(value)
  if (!id) throw new Error(`${label} is required.`)
  if (!UUID.test(id)) throw new Error(`${label} must be a UUID, got "${id}".`)
  return id
}

export function optionalUuid(value: unknown, label: string): string | undefined {
  return text(value) ? requireUuid(value, label) : undefined
}

export function requireE164(value: unknown, label = "Phone number"): string {
  const number = text(value).replace(/[\s\-()]/g, "")
  if (!E164.test(number)) {
    throw new Error(`${label} must be in E.164 format, for example +4930123456.`)
  }
  return number
}

export function optionalEnum<T extends readonly string[]>(
  value: unknown,
  allowed: T,
  label: string
): T[number] | undefined {
  const v = text(value).toLowerCase()
  if (!v) return undefined
  if (!(allowed as readonly string[]).includes(v)) {
    throw new Error(`${label} must be one of ${allowed.join(", ")}.`)
  }
  return v as T[number]
}

export function optionalDate(value: unknown, label: string): string | undefined {
  const v = text(value)
  if (!v) return undefined
  if (Number.isNaN(Date.parse(v))) {
    throw new Error(`${label} must be an ISO 8601 date or date-time.`)
  }
  return v
}

function toInt(value: unknown, fallback: number, label: string): number {
  if (value === undefined || value === null || text(value) === "") return fallback
  const n = Number(value)
  if (!Number.isInteger(n)) throw new Error(`${label} must be a whole number.`)
  return n
}

export function page(limit: unknown, offset: unknown): { limit: number; offset: number } {
  const l = toInt(limit, 50, "Limit")
  const o = toInt(offset, 0, "Offset")
  return {
    limit: Math.min(Math.max(l, 1), MAX_PAGE_SIZE),
    offset: Math.max(o, 0),
  }
}

export function toBool(value: unknown): boolean {
  if (typeof value === "boolean") return value
  return ["true", "1", "yes", "on"].includes(text(value).toLowerCase())
}

/** Parse a JSON field that Budibase may pass as an object or as a string. */
export function jsonObject(value: unknown, label: string): Record<string, unknown> {
  if (value === undefined || value === null || value === "") return {}
  let parsed: unknown = value
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value)
    } catch {
      throw new Error(`${label} must be a JSON object.`)
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`)
  }
  return parsed as Record<string, unknown>
}

/** Keep flat string/number/boolean values with valid names; the API rejects the rest. */
export function normalizeVariables(
  value: unknown
): Record<string, string | number | boolean> {
  const input = jsonObject(value, "Variables")
  const out: Record<string, string | number | boolean> = {}
  for (const [key, item] of Object.entries(input)) {
    if (!VARIABLE_NAME.test(key) || FORBIDDEN_VARIABLE_NAMES.has(key)) {
      throw new Error(
        `Variable name "${key}" must start with a lowercase letter and use only a-z, 0-9 and _ (max 64).`
      )
    }
    if (typeof item === "number" && Number.isFinite(item)) out[key] = item
    else if (typeof item === "boolean") out[key] = item
    else if (typeof item === "string") {
      if (item.length > MAX_VARIABLE_LENGTH) {
        throw new Error(`Variable "${key}" is longer than ${MAX_VARIABLE_LENGTH} characters.`)
      }
      out[key] = item
    } else {
      throw new Error(`Variable "${key}" must be a string, number or boolean.`)
    }
  }
  return out
}

export function buildQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue
    search.set(k, String(v))
  }
  const qs = search.toString()
  return qs ? `?${qs}` : ""
}

/** Flatten a call transcript into `speaker: text` lines. */
export function transcriptText(call: any): string {
  if (!call || typeof call !== "object") return ""
  const structured = call.structured_transcript
  if (typeof structured === "string" && structured.trim()) return structured.trim()
  const transcript = call.transcript
  const items = transcript && !Array.isArray(transcript) ? transcript.items : transcript
  if (!Array.isArray(items)) return ""
  const lines: string[] = []
  for (const item of items) {
    if (!item || typeof item !== "object") continue
    const t = contentText(item.content ?? item.text)
    if (t) lines.push(`${item.role || item.sender || "message"}: ${t}`)
  }
  return lines.join("\n")
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content.trim()
  if (Array.isArray(content)) {
    return content.map(contentText).filter(Boolean).join(" ").trim()
  }
  if (content && typeof content === "object" && typeof (content as any).text === "string") {
    return (content as any).text.trim()
  }
  return ""
}

export class FamulorClient {
  private readonly apiKey: string
  private readonly fetchImpl: FetchLike

  constructor(apiKey: unknown, fetchImpl?: FetchLike) {
    this.apiKey = requireApiKey(apiKey)
    const f = fetchImpl ?? (globalThis as any).fetch
    if (typeof f !== "function") {
      throw new Error("This Budibase version has no fetch API (Node.js 18+ is required).")
    }
    this.fetchImpl = f
  }

  async request(method: "GET" | "POST", path: string, body?: unknown): Promise<Envelope> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    let response: any
    try {
      response = await this.fetchImpl(`${API_ROOT}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: controller.signal,
      })
    } catch (err: any) {
      if (err?.name === "AbortError") {
        throw new Error(`Famulor did not answer within ${REQUEST_TIMEOUT_MS / 1000} seconds.`)
      }
      throw new Error(`Could not reach Famulor: ${err?.message || err}`)
    } finally {
      clearTimeout(timer)
    }

    const raw: string = await response.text()
    let payload: any = undefined
    if (raw) {
      try {
        payload = JSON.parse(raw)
      } catch {
        payload = undefined
      }
    }

    if (!response.ok) {
      let code = ""
      let message = ""
      if (payload && typeof payload === "object") {
        const error = payload.error
        if (error && typeof error === "object") {
          code = String(error.code || "")
          message = String(error.message || "")
        } else if (typeof payload.message === "string") {
          message = payload.message
        }
      }
      if (!message) message = raw.trim().slice(0, 200) || "request failed"
      if (!code && response.status === 401) code = "unauthorized"
      if (!code && response.status === 403) code = "forbidden"
      // Never echo the key back, even if a proxy reflected the header.
      message = message.split(this.apiKey).join("[redacted]")
      throw new FamulorApiError(response.status, code, message)
    }

    if (!payload || typeof payload !== "object" || !("data" in payload)) {
      throw new Error(
        `Famulor returned HTTP ${response.status} without the expected JSON envelope.`
      )
    }
    return { ...payload, httpStatus: response.status } as Envelope
  }

  get(path: string, params: Record<string, unknown> = {}): Promise<Envelope> {
    return this.request("GET", `${path}${buildQuery(params)}`)
  }

  post(path: string, body: unknown): Promise<Envelope> {
    return this.request("POST", path, body)
  }
}
