import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createCapabilities, findFlag, hasFlag } from "../../src/gbench/capabilities.ts"

const fx = (f: string) => readFileSync(new URL(`../fixtures/gbench-0.6.0/${f}`, import.meta.url), "utf8")
const caps = createCapabilities(fx("version.txt"), fx("help.txt"))

test("version is parsed", () => {
  assert.equal(caps.version, "0.6.0")
})

test("core flags are discovered with their arity", () => {
  assert.equal(findFlag(caps, "--models")?.nargs, "many")
  assert.equal(findFlag(caps, "--remote-endpoint")?.nargs, "one")
  assert.equal(findFlag(caps, "--golden-only")?.nargs, "none")
  assert.equal(findFlag(caps, "--list-plugins")?.nargs, "optional")
  assert.equal(findFlag(caps, "--remote-endpoint")?.group, "Configuration")
})

test("aliases resolve to the canonical flag", () => {
  assert.equal(findFlag(caps, "--golden-model-id")?.name, "--served-model-id")
  assert.equal(findFlag(caps, "--stress-tpot-threshold")?.name, "--itl-slo-ms")
})

test("choices are parsed", () => {
  assert.deepEqual(findFlag(caps, "--preset")?.choices, ["quick", "default"])
  assert.ok(findFlag(caps, "--campaign")?.choices?.includes("chat-like"))
})

test("unknown flags are reported as missing", () => {
  assert.equal(hasFlag(caps, "--does-not-exist"), false)
  assert.ok(caps.flags.length > 60, `only ${caps.flags.length} flags`)
})
