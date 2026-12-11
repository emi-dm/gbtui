// Before a run: the suites' grader/harness images that are missing in the
// runtime the run will use. Nothing is built until the person accepts:
//   y / Enter  build them (sbx: inside the sandbox), then start the run
//   s          start the run anyway (those suites will fail as infra missing)
//   Esc        back to the form

import { truncate, wrap } from "tui"
import { buildImages, type InfraPlan } from "../../core/provision.ts"
import type { Screen, UiState } from "../state.ts"
import { panel, pill, put, spinner } from "../theme/fx.ts"
import { sectionTitle } from "../widgets/chrome.ts"
import { logColor } from "./live.ts"

export function provisionScreen(plan: InfraPlan, launch: (ui: UiState) => void): Screen {
  let phase: "ask" | "building" | "failed" | "done" = "ask"
  const log: string[] = []
  let started = 0

  const build = (ui: UiState) => {
    phase = "building"
    started = Date.now()
    void buildImages(ui.svc, plan, (l) => {
      log.push(l)
      if (log.length > 2000) log.shift()
      ui.redraw()
    }).then((ok) => {
      phase = ok ? "done" : "failed"
      ui.redraw()
      if (ok) {
        ui.toast(`${plan.builds.length} image(s) built in ${plan.runtime} — starting the run`, "good", 6000)
        ui.pop()
        launch(ui)
      }
    })
  }

  return {
    id: "provision",
    title: "Images",
    view(frame, area, ui) {
      const t = ui.theme
      const page = { x: area.x + 2, y: area.y + 1, columns: area.columns - 4, rows: area.rows - 1 }
      sectionTitle(frame, page.x, page.y, "Images needed", ui, t.bg, `these suites need local images in ${plan.where} — gbench never pulls them`)
      let y = page.y + 2

      const listH = Math.min(page.rows - 8, 4 + plan.builds.length + (plan.manual.length ? 2 + plan.manual.length * 2 : 0))
      const box = panel(frame, { x: page.x, y, columns: page.columns, rows: Math.max(5, listH) }, t.raised, t.rule, `${plan.builds.length} to build · runtime ${plan.runtime}`, t.text, t.warn)
      let by = box.y
      put(frame, box.x, by++, truncate(`from gbench ${plan.commit?.slice(0, 8) ?? plan.gbenchVersion ?? ""} (the exact commit installed in ${plan.runtime}), built with its own Dockerfiles`, box.columns), t.muted, t.raised)
      by++
      for (const b of plan.builds) {
        if (by >= box.y + box.rows) break
        const x = pill(frame, box.x, by, "grader image", t.accent2, t.bg, t.raised)
        const end = put(frame, x + 1, by, truncate(b.tag, Math.floor(box.columns * 0.55)), t.text, t.raised, { bold: true })
        put(frame, end + 2, by++, truncate(`← ${b.suites.join(", ")}`, box.x + box.columns - end - 2), t.soft, t.raised)
      }
      if (plan.manual.length && by < box.y + box.rows - 1) {
        by++
        put(frame, box.x, by++, "Not done by gbtui (do it yourself, or those suites fail):", t.warn, t.raised, { bold: true })
        for (const m of plan.manual) {
          for (const [i, line] of wrap(`${m.suites.length ? `${m.suites.join(", ")}: ` : ""}${m.text}`, box.columns - 2).slice(0, 2).entries()) {
            if (by >= box.y + box.rows) break
            put(frame, box.x, by++, `${i ? "  " : "• "}${line}`, t.muted, t.raised)
          }
        }
      }
      y += box.rows + 3

      if (plan.runtime === "sbx" && phase === "ask") {
        put(frame, page.x, y - 1, truncate("sbx: built inside the sandbox's own Docker; gbtui adds a network rule for build sources (Docker Hub, distro mirrors, PyPI, npm, GitHub…) scoped to this sandbox only.", page.columns), t.faint, t.bg, { italic: true })
      }
      const logR = { x: page.x, y: y + 1, columns: page.columns, rows: page.y + page.rows - y - 1 }
      if (phase === "ask") {
        const lr = panel(frame, logR, t.raised, t.rule, "Build these images now?", t.text, t.accent)
        put(frame, lr.x, lr.y, "y / Enter", t.good, t.raised, { bold: true })
        put(frame, lr.x + 12, lr.y, "build, then start the run (can take minutes; images can be several GB)", t.text, t.raised)
        put(frame, lr.x, lr.y + 1, "s", t.warn, t.raised, { bold: true })
        put(frame, lr.x + 12, lr.y + 1, "start the run anyway — those suites end as \"infrastructure missing\"", t.text, t.raised)
        put(frame, lr.x, lr.y + 2, "Esc", t.muted, t.raised, { bold: true })
        put(frame, lr.x + 12, lr.y + 2, "back to the form", t.text, t.raised)
        if (lr.rows > 5) put(frame, lr.x, lr.y + 4, truncate("same from the CLI: gbt provision --evals … --yes  ·  gbt run … --build-images", lr.columns), t.faint, t.raised)
        return
      }
      const secs = Math.round((Date.now() - started) / 1000)
      const title = phase === "building" ? `${spinner(frame.time)} building · ${Math.floor(secs / 60)}m${String(secs % 60).padStart(2, "0")}s` : phase === "failed" ? "build failed — s: run anyway · r: retry · Esc: back" : "built"
      const lr = panel(frame, logR, t.raised, t.rule, title, t.text, phase === "failed" ? t.bad : t.info)
      log.slice(-lr.rows).forEach((l, i) => {
        const c = /^>>> /.test(l) ? t.accent : /error|failed/i.test(l) ? t.bad : logColor(t, l).color
        put(frame, lr.x, lr.y + i, truncate(l, lr.columns), c, t.raised, { bold: /^>>> /.test(l) })
      })
      if (phase === "building") ui.ambient()
    },
    keys(key, ui) {
      const ch = key.name === "char" ? key.text : ""
      if (phase === "building") return key.name === "escape" ? (ui.toast("the build keeps running in the background of this screen; wait for it", "warn"), true) : false
      if (key.name === "escape") {
        ui.pop()
        return true
      }
      if (phase === "ask" && (ch === "y" || key.name === "enter")) build(ui)
      else if ((phase === "ask" || phase === "failed") && ch === "s") {
        ui.pop()
        launch(ui)
      } else if (phase === "failed" && ch === "r") build(ui)
      else return false
      return true
    },
    help: () =>
      phase === "ask"
        ? [{ keys: "y", label: "build & run" }, { keys: "s", label: "run anyway" }, { keys: "Esc", label: "back" }]
        : phase === "failed"
          ? [{ keys: "r", label: "retry" }, { keys: "s", label: "run anyway" }, { keys: "Esc", label: "back" }]
          : [],
  }
}
