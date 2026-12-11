import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { mergeProvenance, parseList, pillarOf } from "../../src/gbench/catalog.ts"

const fx = (f: string) => readFileSync(new URL(`../fixtures/gbench-0.6.0/${f}`, import.meta.url), "utf8")
const catalog = mergeProvenance(parseList(fx("list-all.txt")), fx("eval-provenance.txt"))

test("pillars are parsed with their suites and named-only marks", () => {
  assert.equal(catalog.pillars.length, 6)
  const coding = catalog.pillars.find((p) => p.name.startsWith("CODING"))
  assert.ok(coding)
  assert.ok(coding.suites.includes("cruxeval"))
  assert.deepEqual(coding.namedOnly, ["swe_lancer"])
})

test("all 89 suites are parsed with provenance, tools and pillar", () => {
  assert.equal(catalog.suites.length, 89)
  const bfcl = catalog.suites.find((s) => s.name === "bfcl")
  assert.equal(bfcl?.tools, true)
  assert.equal(bfcl?.provenance, "pinned")
  assert.equal(bfcl?.pillar, "TOOL USE & AGENTIC WORKFLOWS")
  assert.match(bfcl?.upstreamRef ?? "", /^6ea5797/)
  assert.equal(pillarOf(catalog, "gsm8k"), "MATHEMATICS & PROOFS")
})

test("suites outside --evals all are flagged", () => {
  const outside = catalog.suites.filter((s) => !s.inEvalsAll).map((s) => s.name).sort()
  assert.deepEqual(outside, ["custom_jsonl", "swe_lancer", "ui_control_osworld"])
})

test("golden tasks and presets are parsed", () => {
  assert.equal(catalog.golden.length, 16)
  assert.deepEqual(catalog.golden[0], {
    id: "audio_transcription_smoketest",
    category: "multimodal_audio",
    description: "",
  })
  assert.deepEqual(catalog.presets.map((p) => p.name), ["quick", "default"])
  assert.deepEqual(catalog.degraded, [])
})

test("an unrecognised format degrades instead of throwing", () => {
  const c = parseList("something completely different\n  with lines\n")
  assert.deepEqual(c.suites, [])
  assert.deepEqual(c.degraded, ["pillars", "suites", "golden", "presets"])
})

test("suites only present in the pillar list are kept", () => {
  const text = "Built-in pillars (1):\n\n  1. X  (2)\n      alpha  beta*\n"
  const c = parseList(text)
  assert.deepEqual(c.suites.map((s) => [s.name, s.inEvalsAll]), [["alpha", true], ["beta", false]])
  assert.ok(c.degraded.includes("suites"), "the suites table itself was missing")
})
