import { test } from "node:test"
import assert from "node:assert/strict"
import { buildFeed } from "../../src/ui/widgets/notebook.ts"
import type { GbtEvent } from "../../src/core/events.ts"

test("the notebook folds a run's events into one entry", () => {
  const ev = (ts: string, e: Partial<GbtEvent>) => ({ ts: `2026-12-11T09:${ts}Z`, origin: "agent", ...e }) as GbtEvent
  const feed = buildFeed([
    ev("00:00", { event: "endpoint_added", agent: "claude-code", endpoint: "lfm3", tokenizer: "LiquidAI/LFM3-1.7B" } as Partial<GbtEvent>),
    ev("01:00", { event: "run_started", agent: "claude-code", run_id: "r1", endpoint: "lfm3", runtime: "sbx", kind: "evals" } as Partial<GbtEvent>),
    ev("01:02", { event: "suite_started", agent: "claude-code", run_id: "r1", suite: "gsm8k" } as Partial<GbtEvent>),
    ev("01:30", { event: "suite_started", agent: "claude-code", run_id: "r1", suite: "aime" } as Partial<GbtEvent>),
    ev("01:45", { event: "run_finished", agent: "claude-code", run_id: "r1", status: "harness_error", exit_code: 2 } as Partial<GbtEvent>),
  ])
  assert.equal(feed.length, 2)
  assert.equal(feed[0]?.kind, "note")
  const run = feed[1]
  assert.ok(run?.kind === "run")
  assert.deepEqual(run.suites, ["gsm8k", "aime"])
  assert.equal(run.status, "harness_error")
  assert.equal(run.actor, "claude-code")
  assert.equal(run.runtime, "sbx")
  assert.equal(((run.end ?? 0) - run.at) / 1000, 45)
})
