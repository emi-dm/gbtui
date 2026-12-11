// `?`: every key binding, grouped.

import type { Screen } from "../state.ts"
import { panel, put } from "../theme/fx.ts"
import { sectionTitle } from "../widgets/chrome.ts"

const GROUPS: [string, [string, string][]][] = [
  ["Everywhere", [["?", "this help"], ["w (Home, Help)", "docs in the browser"], ["t / T", "next / previous theme"], ["q / Esc", "back (quit on Home)"], ["Ctrl+C", "quit"]]],
  ["Lists", [["↑↓ / j k", "move"], ["g / G", "top / bottom"], ["/", "filter"], ["Enter", "open"], ["Space", "mark (compare, batch)"]]],
  ["Home", [["1–9 0", "sections"], ["r", "new run"], ["o", "observatory"], ["a", "approvals"]]],
  ["Observatory", [["c", "cancel"], ["f", "follow log"], ["w", "wrap"], ["r", "open results"]]],
  ["Results", [["Enter", "detail"], ["d", "compare two marked runs"], ["n", "note"], ["v", "toggle valid"], ["a", "archive"], ["D", "delete"]]],
]

export function helpScreen(): Screen {
  return {
    id: "help",
    title: "Help",
    keys(key, ui) {
      if (key.name === "char" && key.text === "w") {
        void import("./home.ts").then((m) => m.openDocs(ui))
        return true
      }
      return false
    },
    help: () => [{ keys: "w", label: "docs (browser)" }],
    view(frame, area, ui) {
      const t = ui.theme
      sectionTitle(frame, area.x + 2, area.y + 1, "Keys", ui, t.bg, "w: full docs in the browser · gbt --help")
      let x = area.x + 2
      let y = area.y + 3
      const colW = Math.min(44, Math.floor((area.columns - 6) / 2))
      for (const [title, rows] of GROUPS) {
        const h = rows.length + 2
        if (y + h > area.y + area.rows) {
          y = area.y + 3
          x += colW + 2
        }
        const inner = panel(frame, { x, y, columns: colW, rows: h }, t.raised, t.rule, title, t.text)
        rows.forEach(([k, d], i) => {
          put(frame, inner.x, inner.y + i, k.padEnd(12), t.accent, t.raised, { bold: true })
          put(frame, inner.x + 12, inner.y + i, d, t.soft, t.raised)
        })
        y += h + 1
      }
    },
  }
}
