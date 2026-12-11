import { test } from "node:test"
import assert from "node:assert/strict"
import { cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { openDb, queryDb, syncDb } from "../../src/core/db.ts"
import { exportRuns } from "../../src/core/export.ts"
import { RunIndex } from "../../src/core/runs.ts"
import { createRedactor } from "../../src/gbench/redact.ts"

function fixtureIndex(): RunIndex {
  const root = mkdtempSync(join(tmpdir(), "gbtui-data-"))
  cpSync(fileURLToPath(new URL("../fixtures/gbench-0.6.0/runs/golden-error", import.meta.url)), join(root, "golden"), { recursive: true })
  cpSync(fileURLToPath(new URL("../fixtures/gbench-0.6.0/runs/gsm8k-error", import.meta.url)), join(root, "gsm8k"), { recursive: true })
  return new RunIndex(root)
}

test("sqlite: sync, views, read-only queries", () => {
  const idx = fixtureIndex()
  const db = openDb(join(idx.root, "gbench_results.db"))
  const r = syncDb(db, idx.list({ includeArchived: true }))
  assert.equal(r.runs, 2)
  const scores = queryDb(db, "select suite, value from scores order by suite")
  assert.deepEqual(scores.map((s) => s.suite), ["golden", "gsm8k"])
  assert.equal(scores[1]?.value, null, "a withheld score stays NULL")
  assert.deepEqual(queryDb(db, "select * from v_leaderboard"), [], "no valid scored rows in error runs")
  assert.throws(() => queryDb(db, "delete from runs"), /only a single SELECT/)
  assert.throws(() => queryDb(db, "select 1; drop table runs"), /only a single SELECT/)
  syncDb(db, idx.list({ includeArchived: true }))
  assert.equal(queryDb(db, "select count(*) as n from runs")[0]?.n, 2, "sync is idempotent")
  db.close()
})

test("export: jsonl and parquet with a dataset card, secrets redacted", () => {
  const idx = fixtureIndex()
  const out = mkdtempSync(join(tmpdir(), "gbtui-exp-"))
  const red = createRedactor({ SECRET_TOKEN: "lfm3:1.7b-nvfp4-secret" }, ["remote-endpoint"])
  const r = exportRuns(idx, red, { runs: ["gsm8k", "golden"], out, format: "jsonl", schema: "gbench", reasoning: "separate" })
  assert.equal(r.scores, 2)
  assert.ok(existsSync(join(out, "README.md")))
  const scores = readFileSync(join(out, "data", "scores.jsonl"), "utf8")
  assert.ok(!scores.includes("remote-endpoint"), "extra secrets are redacted")
  const pq = exportRuns(idx, red, { runs: ["gsm8k", "golden"], out: join(out, "pq"), format: "parquet", schema: "chatml", reasoning: "think_tags" })
  assert.ok(pq.files.some((f) => f.endsWith("scores.parquet")))
})
