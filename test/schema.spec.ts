import { describe, it, expect } from "@jest/globals"
import fs from "fs"
import path from "path"
import FamulorIntegration from "../src/datasource"

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { validate } = require("../scripts/validate-schema.js")
const schema = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "schema.json"), "utf8"))

describe("schema.json", () => {
  it("passes Budibase's datasource plugin validation", () => {
    expect(() => validate(schema)).not.toThrow()
  })

  it("would fail validation for a field without `required`", () => {
    const broken = JSON.parse(JSON.stringify(schema))
    delete broken.schema.datasource.apiKey.required
    expect(() => validate(broken)).toThrow()
  })

  it("has an implementation for every query and nothing else", () => {
    const queries = Object.keys(schema.schema.query).sort()
    const methods = Object.getOwnPropertyNames(FamulorIntegration.prototype)
      .filter(m => m !== "constructor" && m !== "testConnection")
      .sort()
    expect(methods).toEqual(queries)
  })

  it("marks only reads as readable and keeps the API key secret", () => {
    const readable = Object.entries<any>(schema.schema.query)
      .filter(([, q]) => q.readable)
      .map(([k]) => k)
    expect(readable).not.toContain("makeCall")
    expect(readable).not.toContain("addCampaignLead")
    expect(schema.schema.datasource.apiKey.type).toBe("password")
    expect(schema.schema.features.connection).toBe(true)
  })
})
