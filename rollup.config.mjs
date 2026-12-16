import resolve from "@rollup/plugin-node-resolve"
import commonjs from "@rollup/plugin-commonjs"
import terser from "@rollup/plugin-terser"
import json from "@rollup/plugin-json"
import typescript from "@rollup/plugin-typescript"
import * as tar from "tar"
import fs from "fs"
import crypto from "crypto"
import { createRequire } from "module"

const require = createRequire(import.meta.url)
const pkg = require("./package.json")
const { validate } = require("./scripts/validate-schema.js")

const assets = ["schema.json", "package.json"]
if (fs.existsSync("icon.svg")) assets.push("icon.svg")

// Refuse a schema.json Budibase would reject on upload.
const validateSchema = () => ({
  buildStart() {
    validate(JSON.parse(fs.readFileSync("schema.json", "utf8")))
  },
})

// Remove old bundles and copy the plugin assets into dist.
const copyAssets = () => ({
  buildStart() {
    fs.mkdirSync("dist", { recursive: true })
    for (const f of fs.readdirSync("dist")) {
      if (f.endsWith(".tar.gz")) fs.unlinkSync(`dist/${f}`)
    }
  },
  writeBundle() {
    for (const a of assets) fs.copyFileSync(a, `dist/${a}`)
  },
})

// Write the bundle hash and version into dist/schema.json, as Budibase expects.
const hash = () => ({
  writeBundle() {
    const hex = crypto
      .createHash("sha1")
      .update(fs.readFileSync("dist/plugin.min.js"))
      .digest("hex")
    const schema = JSON.parse(fs.readFileSync("dist/schema.json", "utf8"))
    fs.writeFileSync(
      "dist/schema.json",
      JSON.stringify({ ...schema, hash: hex, version: pkg.version }, null, 2)
    )
  },
})

// Pack dist into the tarball that is uploaded to Budibase.
const bundle = () => ({
  async writeBundle() {
    await tar.create(
      { gzip: true, cwd: "dist", file: `dist/${pkg.name}-${pkg.version}.tar.gz` },
      [...assets, "plugin.min.js"]
    )
  },
})

export default {
  input: "src/index.ts",
  output: {
    sourcemap: false,
    format: "cjs",
    file: "dist/plugin.min.js",
    inlineDynamicImports: true,
    exports: "default",
  },
  plugins: [
    validateSchema(),
    resolve({ preferBuiltins: true, browser: false, exportConditions: ["node"] }),
    typescript({ tsconfig: "./tsconfig.json" }),
    commonjs(),
    json(),
    terser(),
    copyAssets(),
    hash(),
    bundle(),
  ],
}
