import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { parseInfraRequired, parsePreflight } from "../../src/gbench/preflight.ts"

const fx = (f: string) => readFileSync(new URL(`../fixtures/gbench-0.6.0/${f}`, import.meta.url), "utf8")
const known = ["gsm8k", "cruxeval", "bfcl", "swe_bench_live"]

test("a real preflight table is parsed into global and suite checks", () => {
  const r = parsePreflight(fx("preflight-mixed.log"), known)
  assert.equal(r.parsed, true)
  assert.equal(r.passed, 4)
  assert.equal(r.failed, 4)
  assert.equal(r.checks.length, 8)
  const disk = r.checks.find((c) => c.name.startsWith("disk free"))
  assert.equal(disk?.global, true)
  assert.equal(disk?.ok, false)
  const bfcl = r.checks.find((c) => c.name === "bfcl")
  assert.equal(bfcl?.global, false)
  assert.equal(bfcl?.missingImage, "gbench-bfcl:2026.3.23")
  assert.equal(bfcl?.truncated, true)
  assert.match(bfcl?.docsUrl ?? "", /docs\/evals\/bfcl\.md$/)
  assert.equal(r.checks.find((c) => c.name === "gsm8k")?.ok, true)
})

test("output without a table is reported as unparsed, not as passing", () => {
  const r = parsePreflight("Traceback (most recent call last):\n  boom\n")
  assert.equal(r.parsed, false)
  assert.deepEqual(r.checks, [])
})

test("INFRA REQUIRED lines are extracted", () => {
  const out = "x [INFRA REQUIRED] codeforces cannot run on this host: bubblewrap is unavailable\n"
  assert.deepEqual(parseInfraRequired(out), [{ suite: "codeforces", reason: "bubblewrap is unavailable" }])
})
