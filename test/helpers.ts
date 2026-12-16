export interface Recorded {
  url: string
  init: any
}

export function mockFetch(responses: Array<{ status?: number; body?: unknown; raw?: string }>) {
  const calls: Recorded[] = []
  let i = 0
  const fn = async (url: string, init: any) => {
    calls.push({ url, init })
    const r = responses[Math.min(i++, responses.length - 1)]
    const status = r.status ?? 200
    const raw = r.raw ?? (r.body === undefined ? "" : JSON.stringify(r.body))
    return { status, ok: status >= 200 && status < 300, text: async () => raw }
  }
  return { fn, calls }
}

export const ASSISTANT_ID = "6f1c2b3a-1111-4222-8333-444455556666"
export const CALL_ID = "0b9d8c7e-aaaa-4bbb-8ccc-ddddeeeeffff"
export const CAMPAIGN_ID = "11111111-2222-4333-8444-555555555555"
export const NUMBER_ID = "99999999-8888-4777-8666-555544443333"
