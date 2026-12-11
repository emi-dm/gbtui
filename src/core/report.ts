// A standalone HTML report (leaderboard + runs), themed like the TUI.

import type { Leaderboard } from "./leaderboard.ts"
import type { RunSummary } from "./runs.ts"

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string)

export interface ReportColors {
  bg: string
  card: string
  ink: string
  muted: string
  rule: string
  accent: string
  good: string
  warn: string
  bad: string
  gradient: string[]
}

function heat(v: number, c: ReportColors): string {
  return v >= 88 ? c.good : v >= 55 ? c.accent : v >= 35 ? c.warn : c.bad
}

export function renderReport(lb: Leaderboard, runs: RunSummary[], c: ReportColors, generated = new Date()): string {
  const rows = lb.rows.map((r, i) => `<tr><td class="rank">${i + 1}</td><td>${esc(r.model)}${r.quant ? ` <span class="q">${esc(r.quant)}</span>` : ""}</td><td class="num">${r.mean?.toFixed(1) ?? "—"}</td>${lb.suites.map((s) => {
    const v = r.scores[s]
    return v ? `<td class="num" style="color:${heat(v.value, c)}" title="${esc(v.runId)} · ${esc(v.scaffoldId ?? "")}${v.comparable === false ? " · not leaderboard-comparable" : ""}">${v.value.toFixed(1)}${v.comparable === false ? "°" : ""}</td>` : `<td class="num dim">·</td>`
  }).join("")}</tr>`).join("\n")
  const runRows = runs.slice(0, 200).map((r) => `<tr><td class="dim">${esc(r.started.replace("T", " ").slice(0, 16))}</td><td>${esc(r.id)}</td><td>${esc(r.model)}</td><td>${esc(r.kind)}</td><td>${esc(r.status)}</td><td>${r.scores.map((s) => `${esc(s.name)} ${s.value === null ? "—" : s.value.toFixed(1)}`).join(" · ")}</td><td class="dim">${esc(r.scaffoldIds.join(", "))}</td></tr>`).join("\n")
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>gbench results</title>
<style>
:root{--bg:${c.bg};--card:${c.card};--ink:${c.ink};--muted:${c.muted};--rule:${c.rule};--accent:${c.accent}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
header{padding:32px 40px 8px}h1{margin:0;font-size:28px;background:linear-gradient(90deg,${c.gradient.join(",")});-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{color:var(--muted)}section{margin:24px 40px;background:var(--card);border:1px solid var(--rule);border-radius:14px;padding:20px;overflow-x:auto}
h2{margin:0 0 12px;font-size:16px}table{border-collapse:collapse;width:100%}th,td{padding:6px 10px;border-bottom:1px solid var(--rule);text-align:left;white-space:nowrap}
th{color:var(--muted);font-weight:600;text-transform:uppercase;font-size:12px}.num{text-align:right}.dim{color:var(--muted)}.rank{color:var(--muted);width:2em}
.q{color:var(--accent);font-size:12px}footer{margin:0 40px 40px;color:var(--muted);font-size:12px}
</style></head><body>
<header><h1>g·bench results</h1><div class="sub">${lb.rows.length} models · ${runs.length} runs · generated ${esc(generated.toISOString().replace("T", " ").slice(0, 16))} by gbtui</div></header>
<section><h2>Leaderboard</h2><table><thead><tr><th>#</th><th>model</th><th class="num">mean*</th>${lb.suites.map((s) => `<th class="num">${esc(s)}</th>`).join("")}</tr></thead><tbody>
${rows || `<tr><td colspan="3" class="dim">no scored runs</td></tr>`}
</tbody></table></section>
<section><h2>Runs</h2><table><thead><tr><th>started</th><th>run</th><th>model</th><th>kind</th><th>status</th><th>scores</th><th>scaffold</th></tr></thead><tbody>
${runRows}
</tbody></table></section>
<footer>Scores are gbench's own numbers. mean* is gbtui's average of them, not a gbench metric. ° = not leaderboard-comparable (hover for the run and scaffold).</footer>
</body></html>
`
}
