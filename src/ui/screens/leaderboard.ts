// Leaderboard: latest valid score per model × suite, heat-coloured cells,
// horizontal scroll across suites, comparable-only and per-pillar filters.

import { truncate, widthOf } from "tui"
import { buildLeaderboard } from "../../core/leaderboard.ts"
import type { Screen } from "../state.ts"
import { fillRect, gradText, panel, pill, put } from "../theme/fx.ts"
import { mix, scoreColor } from "../theme/theme.ts"
import { sectionTitle } from "../widgets/chrome.ts"

export default function leaderboardScreen(): Screen {
  let index = 0
  let colOffset = 0
  let comparableOnly = false
  let pillarIdx = -1
  return {
    id: "leaderboard",
    title: "Leaderboard",
    view(frame, area, ui) {
      const t = ui.theme
      const pillars = ui.catalog?.pillars.map((p) => p.name) ?? []
      const pillar = pillarIdx >= 0 ? pillars[pillarIdx] : undefined
      const lb = buildLeaderboard(ui.runs.list(), { comparableOnly, pillar })
      const page = { x: area.x + 2, y: area.y + 1, columns: area.columns - 4, rows: area.rows - 1 }
      sectionTitle(frame, page.x, page.y, "Leaderboard", ui, t.bg, "gbench's per-suite scores, latest valid run")
      let px = page.x
      px = pill(frame, px, page.y + 1, comparableOnly ? "comparable only" : "all results", comparableOnly ? t.good : t.faint, t.bg, t.bg) + 1
      pill(frame, px, page.y + 1, pillar ? pillar.toLowerCase() : "all pillars", pillar ? t.accent2 : t.faint, t.bg, t.bg)
      const inner = panel(frame, { x: page.x, y: page.y + 3, columns: page.columns, rows: page.rows - 4 }, t.raised, t.rule)
      put(frame, page.x, page.y + page.rows - 1, "mean* is gbtui's average of gbench's scores, not a gbench metric", t.faint, t.bg, { italic: true })
      if (!lb.rows.length) {
        put(frame, inner.x, inner.y + 1, "No scored runs yet.", t.muted, t.raised)
        return
      }
      index = Math.min(index, lb.rows.length - 1)
      const nameW = Math.min(30, Math.max(14, ...lb.rows.map((r) => widthOf(r.model) + (r.quant ? widthOf(r.quant) + 1 : 0))))
      const cellW = 8
      const fixed = 4 + nameW + 2 + 7 + 2
      const fit = Math.max(1, Math.floor((inner.columns - fixed) / cellW))
      colOffset = Math.max(0, Math.min(colOffset, Math.max(0, lb.suites.length - fit)))
      const suites = lb.suites.slice(colOffset, colOffset + fit)
      // Header.
      put(frame, inner.x, inner.y, "#", t.faint, t.raised, { bold: true })
      put(frame, inner.x + 4, inner.y, "MODEL", t.faint, t.raised, { bold: true })
      put(frame, inner.x + 4 + nameW + 2, inner.y, "MEAN*", t.faint, t.raised, { bold: true })
      suites.forEach((s, i) => {
        const label = truncate(s, cellW - 1)
        gradText(frame, inner.x + fixed + i * cellW + (cellW - 1 - widthOf(label)), inner.y, label, [t.pillars[i % t.pillars.length] ?? t.accent, t.muted], t.raised, { bold: true })
      })
      if (colOffset > 0) put(frame, inner.x + fixed - 2, inner.y, "‹", t.accent, t.raised)
      if (colOffset + fit < lb.suites.length) put(frame, inner.x + inner.columns - 1, inner.y, "›", t.accent, t.raised)
      const gy = Math.round(ui.anim(frame, "lb:hl", index, 420, 34))
      lb.rows.slice(0, inner.rows - 1).forEach((row, i) => {
        const y = inner.y + 1 + i
        const bg = i === gy ? t.sel : t.raised
        fillRect(frame, { x: inner.x - 1, y, columns: inner.columns + 2, rows: 1 }, bg)
        if (i === gy) put(frame, inner.x - 1, y, "▍", t.accent, bg)
        const medal = i === 0 ? t.warn : i === 1 ? mix(t.muted, 0xffffff, 0.3) : i === 2 ? mix(t.warn, t.bad, 0.5) : t.faint
        put(frame, inner.x, y, String(i + 1).padStart(2), medal, bg, { bold: i < 3 })
        const nameEnd = put(frame, inner.x + 4, y, truncate(row.model, nameW), t.text, bg, { bold: i === index })
        if (row.quant && nameEnd + 1 < inner.x + 4 + nameW) put(frame, nameEnd + 1, y, truncate(row.quant, inner.x + 4 + nameW - nameEnd - 1), t.accent2, bg)
        put(frame, inner.x + 4 + nameW + 2, y, (row.mean?.toFixed(1) ?? "—").padStart(5), scoreColor(t, row.mean), bg, { bold: true })
        suites.forEach((s, ci) => {
          const v = row.scores[s]
          const cx = inner.x + fixed + ci * cellW
          if (!v) {
            put(frame, cx + cellW - 2, y, "·", t.faint, bg)
            return
          }
          // Heat cell: a tinted block behind the number.
          const c = scoreColor(t, v.value)
          fillRect(frame, { x: cx, y, columns: cellW - 1, rows: 1 }, mix(bg, c, 0.18))
          put(frame, cx + cellW - 1 - 5, y, v.value.toFixed(1).padStart(5), c, mix(bg, c, 0.18), { bold: true })
          if (v.comparable === false) put(frame, cx, y, "°", t.warn, mix(bg, c, 0.18))
        })
      })
    },
    keys(key, ui) {
      if (key.name === "up" || key.text === "k") index = Math.max(0, index - 1)
      else if (key.name === "down" || key.text === "j") index++
      else if (key.name === "left") colOffset = Math.max(0, colOffset - 1)
      else if (key.name === "right") colOffset++
      else if (key.name === "char" && key.text === "c") comparableOnly = !comparableOnly
      else if (key.name === "char" && key.text === "p") {
        const n = ui.catalog?.pillars.length ?? 0
        pillarIdx = pillarIdx + 1 >= n ? -1 : pillarIdx + 1
      } else if (key.name === "char" && key.text === "o") {
        void Promise.all([import("node:fs"), import("../../core/report.ts"), import("../theme/theme.ts")]).then(([fs, rep, th]) => {
          const runs = ui.runs.list()
          const path = `${ui.svc.config.resultsDir}/report.html`
          fs.writeFileSync(path, rep.renderReport(buildLeaderboard(runs, { comparableOnly }), runs, th.webColors(ui.theme.name)))
          ui.toast(`report written: ${path}`, "good", 7000)
        })
      } else if (key.name === "enter") {
        const lb = buildLeaderboard(ui.runs.list(), { comparableOnly })
        const row = lb.rows[index]
        const runId = row ? Object.values(row.scores)[0]?.runId : undefined
        if (runId) void import("./results.ts").then((m) => ui.push(m.runDetailScreen(runId)))
      } else return false
      return true
    },
    help: () => [
      { keys: "←→", label: "suites" },
      { keys: "c", label: "comparable" },
      { keys: "p", label: "pillar" },
      { keys: "o", label: "HTML report" },
      { keys: "Enter", label: "run" },
    ],
  }
}
