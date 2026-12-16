# Famulor datasource for Budibase

Use [Famulor](https://www.famulor.io) AI voice agents in your [Budibase](https://github.com/Budibase/budibase) apps: show assistants, calls with transcripts and campaign progress in tables, add leads to campaigns from a form, and start an outbound call from a button.

The plugin talks to the public Famulor REST API v1 (`https://app.famulor.io/api/v1`) with a workspace API key. The host is fixed, so the datasource cannot be pointed at another address.

## Queries

| Query | Type | Famulor endpoint |
| --- | --- | --- |
| List assistants | read | `GET /assistants` |
| List calls | read | `GET /calls` (assistant, campaign, status, direction, created from/to, transcript search) |
| Get call with transcript | read | `GET /calls/{id}`, plus a flat `transcript_text` column |
| List campaigns | read | `GET /campaigns` |
| Get campaign stats | read | `GET /campaigns/{id}/stats` |
| List phone numbers | read | `GET /phone-numbers` |
| Add lead to campaign | write | `POST /campaigns/{id}/leads` (one lead; does not start the campaign) |
| Start outbound call | write | `POST /calls` (dials a real number, billed to your workspace) |

All list queries take `limit` (1-200, default 50) and `offset`. IDs, phone numbers (E.164, e.g. `+4930123456`), dates and variables are checked before anything is sent. A write is sent once and never retried, so a call is never placed twice.

**Start outbound call** returns `queued: true` and a `scheduled_callback_id` when *Wait up to 15 min for a free line* is on and all lines are busy. Waiting uses the assistant's assigned number, so the query refuses a caller phone number ID together with waiting.

## Install

1. Download `budibase-datasource-famulor-<version>.tar.gz` from the releases (or build it, see below).
2. In Budibase go to **Settings → Plugins → Add plugin → Upload** and pick the file. Self-hosted Budibase can also import from the GitHub URL.
3. Add a data source, choose **Famulor** and paste a workspace API key. Create one in Famulor under **Settings → API & MCP**; your plan needs API access. Restrict the key's scopes to what the app needs (read queries: `assistants:read`, `calls:read`, `campaigns:read`, `phone_numbers:read`; Add lead: `leads:write`; Start call: `calls:write`).
4. Click **Test connection**, then add queries.

## Develop

```bash
npm install
npm test            # unit, schema and bundle tests (no network)
npm run build       # dist/plugin.min.js, dist/schema.json and the .tar.gz to upload
FAMULOR_TEST_API_KEY=fam_... npm run test:live   # read-only check against app.famulor.io
```

`npm run build` refuses a `schema.json` that Budibase's plugin validator would reject (`scripts/validate-schema.js` mirrors it).

## Links

- Famulor API reference: https://docs.famulor.io/api-reference/introduction
- Budibase custom plugins: https://docs.budibase.com/docs/custom-plugin

## License

MIT
