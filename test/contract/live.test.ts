// Runs against the gbench installed on this machine (CI canary: gbench@main).
// Skipped when gbench is not installed.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GbenchClient } from "../../src/gbench/client.ts"
import { hasFlag } from "../../src/gbench/capabilities.ts"
import { locateGbench } from "../../src/gbench/locate.ts"

const installed = locateGbench() !== undefined
const client = new GbenchClient({ cacheDir: mkdtempSync(join(tmpdir(), "gbtui-contract-")) })

/** Every flag literal argv.ts can emit. */
function flagsUsedByArgv(): string[] {
  const src = readFileSync(new URL("../../src/gbench/argv.ts", import.meta.url), "utf8")
  return [...new Set([...src.matchAll(/"(--[a-z][a-z0-9-]+)"/g)].map((m) => m[1] ?? ""))].filter(Boolean)
}

test("every flag gbtui emits exists in the installed gbench", { skip: !installed }, async () => {
  const { capabilities } = await client.load(true)
  const missing = flagsUsedByArgv().filter((f) => !hasFlag(capabilities, f))
  assert.deepEqual(missing, [], `gbench ${capabilities.version} lacks: ${missing.join(", ")}`)
})

test("the catalog parses without degraded sections", { skip: !installed }, async () => {
  const { catalog } = await client.load()
  assert.deepEqual(catalog.degraded, [])
  assert.ok(catalog.suites.length > 20)
  assert.ok(catalog.pillars.length > 0)
  assert.ok(catalog.suites.every((s) => s.pillar || !s.inEvalsAll), "every suite in --evals all has a pillar")
})

test("gbench accepts a generated eval argv (--dry-run)", { skip: !installed }, async () => {
  const r = await client.dryRun({
    endpoint: { baseUrl: "http://127.0.0.1:9/v1", model: "m", tokenizer: "gpt2" },
    resultsDir: mkdtempSync(join(tmpdir(), "gbtui-dry-")),
    mode: { kind: "evals", suites: ["gsm8k"], maxOutputTokens: 64, limit: 1 },
  })
  assert.ok(r.ok, r.output.split("\n").slice(-5).join("\n"))
})

test("gbench accepts every mode gbtui generates (--dry-run)", { skip: !installed }, async () => {
  const endpoint = { baseUrl: "http://127.0.0.1:9/v1", model: "m", tokenizer: "gpt2" }
  const modes = [
    { kind: "evals", suites: ["gsm8k", "gpqa_diamond"], maxOutputTokens: 64, limit: 2, thinking: true, temperature: 0.2, concurrency: 2, suiteTimeout: 600, shard: "1/2" },
    { kind: "golden", tasks: ["math_canonical", "structured_json"] },
    { kind: "golden" },
    { kind: "performance", profile: "personal" },
    { kind: "performance", profile: "serving", preset: "quick", campaigns: ["chat-like"], batchSizes: [1, 4], textOnly: true },
    { kind: "performance", profile: "stress" },
    { kind: "quality" },
  ] as const
  for (const mode of modes) {
    const r = await client.dryRun({ endpoint, resultsDir: mkdtempSync(join(tmpdir(), "gbtui-dry-")), mode: mode as never, tags: { quant: "q4" } })
    assert.ok(r.ok, `${JSON.stringify(mode)}\n${r.output.split("\n").slice(-6).join("\n")}`)
  }
})
