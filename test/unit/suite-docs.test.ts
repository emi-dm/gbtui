import { test } from "node:test"
import assert from "node:assert/strict"
import { SUITE_DOCS, suiteDoc } from "../../src/gbench/suite-docs.ts"

test("every suite doc is keyed by its name and filled in", () => {
  for (const [key, doc] of Object.entries(SUITE_DOCS)) {
    assert.equal(doc.name, key)
    assert.ok(doc.title.trim(), `${key}: title`)
    assert.ok(doc.summary.trim(), `${key}: summary`)
    assert.ok(doc.headline.name.trim(), `${key}: headline.name`)
    assert.ok(doc.headline.meaning.trim(), `${key}: headline.meaning`)
    assert.ok(doc.summary.length <= 400, `${key}: summary too long for the side panel (${doc.summary.length})`)
    for (const m of [doc.headline, ...doc.metrics]) {
      assert.ok(m.meaning.length <= 240, `${key}.${m.name}: meaning too long (${m.meaning.length})`)
    }
  }
})

test("covers the gbench suite list", () => {
  assert.ok(Object.keys(SUITE_DOCS).length >= 85, `only ${Object.keys(SUITE_DOCS).length} suites`)
  assert.equal(suiteDoc("gsm8k")?.headline.name, "accuracy")
  assert.equal(suiteDoc("agent_dojo")?.metrics.find((m) => m.name === "attack_success_rate")?.better, "lower")
  assert.equal(suiteDoc("no_such_suite"), undefined)
})
