import { test } from "node:test"
import assert from "node:assert/strict"
import { detectCaller } from "../../src/core/origin.ts"
import { describeEvent, actorOf } from "../../src/ui/widgets/notebook.ts"
import { renderReport } from "../../src/core/report.ts"
import { webColors } from "../../src/ui/theme/theme.ts"

test("coding agents are recognised from their environment", () => {
  assert.deepEqual(detectCaller({ CLAUDECODE: "1" }), { origin: "agent", agent: "claude-code" })
  assert.deepEqual(detectCaller({ GEMINI_CLI: "1" }), { origin: "agent", agent: "gemini-cli" })
  assert.deepEqual(detectCaller({ GBTUI_AGENT: "my-bot" }), { origin: "agent", agent: "my-bot" })
  assert.deepEqual(detectCaller({}), { origin: "cli" })
  assert.deepEqual(detectCaller({}, "agent"), { origin: "agent", agent: "agent" })
  assert.deepEqual(detectCaller({ CLAUDECODE: "1" }, "cli"), { origin: "cli" }, "an explicit --origin cli wins")
})

test("the lab notebook narrates events and skips noise", () => {
  const base = { ts: "2026-12-10T18:00:00Z", origin: "agent", agent: "claude-code" }
  assert.equal(describeEvent({ ...base, event: "run_started", kind: "evals", endpoint: "lfm3", runtime: "host" })?.text, "starts evals on lfm3 · host")
  assert.equal(describeEvent({ ...base, event: "run_finished", status: "verdict_failed", exit_code: 1 })?.tone, "warn")
  assert.equal(describeEvent({ ...base, event: "progress" }), undefined)
  assert.equal(actorOf({ origin: "tui" }), "you")
  assert.equal(actorOf(base), "claude-code")
})

test("the HTML report escapes and marks non-comparable scores", () => {
  const html = renderReport({ rows: [{ model: "<m>", scores: { gsm8k: { value: 33.3, runId: "r1", comparable: false } }, pillarMeans: {}, runs: 1, lastRun: "" , mean: 33.3 }], suites: ["gsm8k"], comparableOnly: false }, [], webColors("nord"))
  assert.ok(html.includes("&lt;m&gt;"))
  assert.ok(html.includes("33.3°"))
  assert.ok(!html.includes("<m>"))
})
