// Data: the SQLite mirror (gbench_results.db) — sync it, run saved or ad-hoc
// read-only queries, and export runs as a dataset.

import { split, truncate, widthOf } from "tui"
import { createRedactor } from "../../gbench/redact.ts"
import { dbPath, openDb, queryDb, syncDb } from "../../core/db.ts"
import { exportRuns } from "../../core/export.ts"
import type { Screen, UiState } from "../state.ts"
import { panel, put } from "../theme/fx.ts"
import { sectionTitle } from "../widgets/chrome.ts"
import { DataList } from "../widgets/datalist.ts"
import { Prompt } from "../widgets/forms.ts"

const SAVED: [string, string][] = [
  ["Model summary", "select * from v_model_summary order by mean_pct_gbtui desc"],
  ["Leaderboard", "select model, quant, suite, value, comparable, scaffold_id from v_leaderboard order by suite, value desc"],
  ["Runs", "select run_id, started, model, kind, status, runtime from runs order by started desc"],
  ["Not comparable", "select run_id, suite, value, comparable_reason from scores where comparable = 0"],
  ["Withheld scores", "select run_id, suite, status from scores where value is null"],
]

export default function dataScreen(): Screen {
  const saved = new DataList("data:saved")
  const out = new DataList("data:rows")
  const prompt = new Prompt()
  let rows: Record<string, unknown>[] = []
  let sql = SAVED[0]?.[1] ?? ""
  let error: string | undefined
  let synced = ""
  let focus: "saved" | "rows" = "saved"

  const exec = (ui: UiState, q: string) => {
    sql = q
    const db = openDb(dbPath(ui.svc.config.resultsDir))
    try {
      rows = queryDb(db, q, 2000)
      error = undefined
    } catch (e) {
      rows = []
      error = (e as Error).message
    } finally {
      db.close()
    }
  }
  const sync = (ui: UiState) => {
    const db = openDb(dbPath(ui.svc.config.resultsDir))
    const r = syncDb(db, ui.runs.list({ includeArchived: true, force: true }), ui.catalog)
    db.close()
    synced = `${r.runs} runs · ${r.scores} scores`
  }

  return {
    id: "data",
    title: "Data",
    overlay: (frame, area, ui) => prompt.draw(frame, area, ui),
    capturing: () => prompt.active,
    enter(ui) {
      sync(ui)
      exec(ui, sql)
    },
    view(frame, area, ui) {
      const t = ui.theme
      const page = { x: area.x + 2, y: area.y + 1, columns: area.columns - 4, rows: area.rows - 1 }
      sectionTitle(frame, page.x, page.y, "Data", ui, t.bg, `${dbPath(ui.svc.config.resultsDir)} · ${synced}`)
      const body = { x: page.x, y: page.y + 2, columns: page.columns, rows: page.rows - 2 }
      const [left, right] = split(body, "columns", [28, -1], 2)
      if (!left || !right) return
      const li = panel(frame, left, t.raised, focus === "saved" ? t.accent : t.rule, "Queries", t.text, t.accent)
      saved.draw(frame, { x: li.x - 1, y: li.y, columns: li.columns + 2, rows: li.rows - 4 }, ui, [{ label: "", width: "flex" }], SAVED.map(([n]) => ({ id: n, cells: [n] })), { header: false, focused: focus === "saved" })
      put(frame, li.x, li.y + li.rows - 3, "e  edit SQL", t.faint, t.raised)
      put(frame, li.x, li.y + li.rows - 2, "S  re-sync", t.faint, t.raised)
      put(frame, li.x, li.y + li.rows - 1, "x  export marked runs", t.faint, t.raised)
      const ri = panel(frame, right, t.raised, focus === "rows" ? t.accent : t.rule, truncate(sql, right.columns - 8), t.text, t.accent2)
      if (error) {
        put(frame, ri.x, ri.y, truncate(error, ri.columns), t.bad, t.raised)
        return
      }
      const cols = rows[0] ? Object.keys(rows[0]) : []
      const width = (c: string) => Math.min(28, Math.max(widthOf(c), ...rows.slice(0, 50).map((r) => widthOf(String(r[c] ?? "")))))
      out.draw(frame, { x: ri.x - 1, y: ri.y, columns: ri.columns + 2, rows: ri.rows }, ui, cols.map((c, i) => ({ label: c, width: i === 1 ? ("flex" as const) : width(c), align: typeof rows[0]?.[c] === "number" ? ("right" as const) : ("left" as const) })),
        rows.map((r, i) => ({ id: String(i), cells: cols.map((c) => (r[c] === null || r[c] === undefined ? "—" : typeof r[c] === "number" ? (Number.isInteger(r[c]) ? String(r[c]) : (r[c] as number).toFixed(2)) : String(r[c]))) })),
        { empty: "no rows", focused: focus === "rows" })
    },
    keys(key, ui) {
      if (prompt.active) return prompt.keys(key)
      if (key.name === "tab") {
        focus = focus === "saved" ? "rows" : "saved"
        return true
      }
      if (key.name === "char" && key.text === "e") {
        prompt.open({ title: "SQL (read-only)", label: "tables runs, scores, benchmarks · views v_leaderboard, v_model_summary", value: sql, onSubmit: (q) => q && exec(ui, q) })
        return true
      }
      if (key.name === "char" && key.text === "S") {
        sync(ui)
        exec(ui, sql)
        ui.toast(`synced: ${synced}`, "good", 2500)
        return true
      }
      if (key.name === "char" && key.text === "x") {
        void import("./results.ts").then((m) => ui.push(m.default()))
        ui.toast("mark runs with Space, then press x to export them", "info", 5000)
        return true
      }
      if (focus === "saved") {
        if (saved.keys(key)) {
          const q = SAVED.find(([n]) => n === saved.selected?.id)?.[1]
          if (q && q !== sql) exec(ui, q)
          return true
        }
        return false
      }
      return out.keys(key)
    },
    help: () => [
      { keys: "Tab", label: "pane" },
      { keys: "e", label: "SQL" },
      { keys: "S", label: "sync" },
      { keys: "x", label: "export" },
    ],
  }
}

/** Export marked runs (used by Results). */
export function exportMarked(ui: UiState, ids: string[], outDir: string, format: "jsonl" | "parquet"): string {
  const r = exportRuns(ui.runs, createRedactor(ui.svc.env), { runs: ids, out: outDir, format, schema: "gbench", reasoning: "separate" })
  return `${r.samples} samples · ${r.scores} scores → ${outDir}`
}
