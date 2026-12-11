// Leaderboard: the latest score per (model, quant, suite), from valid runs
// only. Scores are gbench's own numbers; averages are labelled as gbtui's
// summary and never presented as a gbench metric.

import type { RunSummary, Score } from "./runs.ts"

export interface LeaderRow {
  model: string
  quant?: string
  /** suite → score (latest valid run that produced it). */
  scores: Record<string, { value: number; runId: string; comparable?: boolean; scaffoldId?: string }>
  /** Mean over the % scores in this row (gbtui summary). */
  mean?: number
  pillarMeans: Record<string, number>
  runs: number
  lastRun: string
}

export interface Leaderboard {
  rows: LeaderRow[]
  suites: string[]
  comparableOnly: boolean
}

const EXCLUDED_RUN = new Set(["cancelled", "failed_to_start", "running"])
const EXCLUDED_SCORE = /^(error|timeout|infra_required|infra required|skipped)$/i

export function usableScore(s: Score, comparableOnly: boolean): boolean {
  if (s.unit !== "%" || s.value === null) return false
  if (EXCLUDED_SCORE.test(s.status)) return false
  if (comparableOnly && s.comparable === false) return false
  return true
}

export function buildLeaderboard(runs: RunSummary[], opts: { comparableOnly?: boolean; pillar?: string } = {}): Leaderboard {
  const comparableOnly = opts.comparableOnly ?? false
  const rows = new Map<string, LeaderRow>()
  // Oldest first so newer runs overwrite older scores.
  const ordered = [...runs].filter((r) => r.valid && !r.archived && !EXCLUDED_RUN.has(r.status) && r.kind !== "preflight").sort((a, b) => a.started.localeCompare(b.started))
  for (const run of ordered) {
    const key = `${run.model.toLowerCase()}|${run.quant ?? ""}`
    const row = rows.get(key) ?? { model: run.model, quant: run.quant, scores: {}, pillarMeans: {}, runs: 0, lastRun: run.started }
    let used = false
    for (const s of run.scores) {
      if (!usableScore(s, comparableOnly)) continue
      if (opts.pillar && s.pillar !== opts.pillar) continue
      row.scores[s.name] = { value: s.value as number, runId: run.id, comparable: s.comparable, scaffoldId: s.scaffoldId }
      used = true
    }
    if (used) {
      row.runs++
      row.lastRun = run.started
      rows.set(key, row)
    }
  }
  const pillarOf = new Map<string, string>()
  for (const r of runs) for (const s of r.scores) if (s.pillar) pillarOf.set(s.name, s.pillar)
  const out = [...rows.values()]
  for (const row of out) {
    const vals = Object.values(row.scores).map((v) => v.value)
    row.mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : undefined
    const byPillar = new Map<string, number[]>()
    for (const [suite, v] of Object.entries(row.scores)) {
      const p = pillarOf.get(suite)
      if (!p) continue
      byPillar.set(p, [...(byPillar.get(p) ?? []), v.value])
    }
    for (const [p, vs] of byPillar) row.pillarMeans[p] = vs.reduce((a, b) => a + b, 0) / vs.length
  }
  out.sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1) || a.model.localeCompare(b.model))
  const suites = [...new Set(out.flatMap((r) => Object.keys(r.scores)))].sort()
  return { rows: out, suites, comparableOnly }
}

export function leaderboardMarkdown(lb: Leaderboard): string {
  const head = ["#", "Model", "Quant", "Mean*", ...lb.suites]
  const lines = [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`]
  lb.rows.forEach((r, i) => {
    const cells = lb.suites.map((s) => (r.scores[s] ? r.scores[s].value.toFixed(1) : "—"))
    lines.push(`| ${i + 1} | ${r.model} | ${r.quant ?? ""} | ${r.mean?.toFixed(1) ?? "—"} | ${cells.join(" | ")} |`)
  })
  lines.push("", `*Mean is gbtui's average of gbench's per-suite scores${lb.comparableOnly ? " (leaderboard_comparable results only)" : ""}; it is not a gbench metric.`)
  return lines.join("\n")
}
