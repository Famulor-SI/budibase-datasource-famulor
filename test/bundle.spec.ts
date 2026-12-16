import { describe, it, expect } from "@jest/globals"
import fs from "fs"
import path from "path"

const dist = path.join(__dirname, "..", "dist")
const built = fs.existsSync(path.join(dist, "plugin.min.js"))

// Runs after `npm run build`: loads the bundle the way Budibase does.
;(built ? describe : describe.skip)("built plugin bundle", () => {
  it("exports the integration and a hashed schema", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const plugin = require(path.join(dist, "plugin.min.js"))
    expect(typeof plugin.integration).toBe("function")
    expect(plugin.schema.schema.friendlyName).toBe("Famulor")
    const schema = JSON.parse(fs.readFileSync(path.join(dist, "schema.json"), "utf8"))
    expect(schema.hash).toMatch(/^[0-9a-f]{40}$/)
    expect(schema.version).toBe(require("../package.json").version)
    const instance = new plugin.integration({ apiKey: "fam_x" }, async () => ({ status: 200, ok: true, text: async () => '{"data":[]}' }))
    return expect(instance.listAssistants({})).resolves.toEqual([])
  })
})
