import { test } from "node:test"
import assert from "node:assert/strict"
import { findPillar, pillarKey, suitesOfPillar, type Catalog } from "../../src/gbench/catalog.ts"

const cat: Catalog = {
  pillars: [
    { index: 2, name: "MATHEMATICS & PROOFS", suites: ["aime", "gsm8k"], namedOnly: [] },
    { index: 3, name: "CODING & ALGORITHMIC DESIGN", suites: ["cruxeval", "lcb", "copilot_bench_swe"], namedOnly: ["copilot_bench_swe"] },
  ],
  suites: [], golden: [], presets: [], degraded: [],
}

test("pillars by number, short key or substring; named-only suites left out", () => {
  assert.equal(pillarKey("CODING & ALGORITHMIC DESIGN"), "coding")
  assert.equal(findPillar(cat, "coding")?.index, 3)
  assert.equal(findPillar(cat, "3")?.index, 3)
  assert.equal(findPillar(cat, "proofs")?.index, 2)
  assert.equal(findPillar(cat, "Mathematics")?.index, 2)
  assert.equal(findPillar(cat, "nope"), undefined)
  assert.deepEqual(suitesOfPillar(cat.pillars[1]!), ["cruxeval", "lcb"])
})
