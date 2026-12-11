// The frame around every screen: header (brand, breadcrumbs, live run pill),
// footer (key hints, telemetry) and toasts.

import { truncate, widthOf, type Frame, type Rect } from "tui"
import { fraction } from "../../gbench/progress.ts"
import type { HelpEntry, UiState } from "../state.ts"
import { breathe, fillRect, gradBar, gradText, pill, prismRule, put, spinner } from "../theme/fx.ts"
import { memColor, mix, readable, type Rgb } from "../theme/theme.ts"

export function drawHeader(frame: Frame, r: Rect, ui: UiState): void {
  const t = ui.theme
  fillRect(frame, r, t.bg)
  // Brand badge: one solid colour (the theme's accent), readable text on it.
  const badge = " ◆ g·bench "
  put(frame, r.x + 1, r.y, badge, readable(t.bg, t.accent, 4.5), t.accent, { bold: true })
  let x = r.x + 2 + badge.length
  const crumbs = ui.stack.map((s) => s.title)
  crumbs.forEach((c, i) => {
    const last = i === crumbs.length - 1
    x = put(frame, x, r.y, i === 0 ? " " : " › ", t.faint, t.bg)
    x = put(frame, x, r.y, c, last ? t.text : t.muted, t.bg, { bold: last })
  })
  // Right side: live run or theme name.
  const live = ui.liveRun
  let right = r.x + r.columns - 1
  const themeLabel = ` ${t.label} `
  if (live && !live.finished) {
    const f = fraction(live.progress)
    const label = ` ${spinner(frame.time)} ${live.endpoint} · ${live.progress.suite ?? live.kind} ${f === undefined ? "" : `${Math.floor(f * 100)}%`} `
    right -= widthOf(label) + 2
    pill(frame, right, r.y, label, mix(t.bg, t.info, 0.35 + 0.25 * (ui.reduced ? 1 : breathe(frame.time))), t.text, t.bg)
    ui.ambient()
  } else {
    right -= widthOf(themeLabel) + 1
    put(frame, right, r.y, themeLabel, t.faint, t.bg)
  }
  if (ui.pending.length) {
    const p = ` ◷ ${ui.pending.length} approval${ui.pending.length > 1 ? "s" : ""} `
    right -= widthOf(p) + 3
    pill(frame, right, r.y, p, t.warn, t.bg, t.bg)
  }
  prismRule(frame, r.x, r.y + 1, r.columns, t.gradient, t.bg, 0)
}

export function drawFooter(frame: Frame, r: Rect, ui: UiState, help: HelpEntry[]): void {
  const t = ui.theme
  fillRect(frame, r, t.bg)
  let x = r.x + 1
  for (const h of help) {
    const w = widthOf(h.keys) + widthOf(h.label) + 3
    if (x + w > r.x + r.columns - 34) break
    x = put(frame, x, r.y, h.keys, t.accent, t.bg, { bold: true })
    x = put(frame, x + 1, r.y, h.label, t.muted, t.bg)
    x += 2
  }
  // Telemetry: gbench version · RAM.
  const mem = ui.memHistory[ui.memHistory.length - 1] ?? 0
  const memLabel = `RAM ${Math.round(mem * 100)}%`
  const barW = 8
  let rx = r.x + r.columns - barW - widthOf(memLabel) - 3
  rx = put(frame, rx, r.y, memLabel, t.faint, t.bg)
  gradBar(frame, { x: rx + 1, y: r.y, columns: barW, rows: 1 }, mem, [t.good, memColor(t, mem)], t.ruleDim, t.bg)
  const g = ui.gbench ? `gbench ${ui.gbench.capabilities.version}` : ui.gbenchError ? "gbench missing" : "gbench …"
  put(frame, r.x + r.columns - barW - widthOf(memLabel) - widthOf(g) - 6, r.y, g, ui.gbenchError ? t.bad : t.faint, t.bg)
}

const KIND_ICON = { info: "ℹ", good: "✓", warn: "!", bad: "✗" } as const

export function drawToasts(frame: Frame, area: Rect, ui: UiState): void {
  const t = ui.theme
  const now = Date.now()
  let y = area.y + 1
  for (const toast of ui.toasts) {
    const color: Rgb = toast.kind === "good" ? t.good : toast.kind === "warn" ? t.warn : toast.kind === "bad" ? t.bad : t.info
    const msg = truncate(toast.text, Math.min(60, area.columns - 10))
    const w = widthOf(msg) + 6
    const age = now - toast.at
    // Slide in from the right, slide out at the end of its life.
    const enter = ui.reduced ? 1 : Math.min(1, age / 220)
    const leave = ui.reduced ? 1 : Math.min(1, (toast.ttl - age) / 260)
    const k = Math.max(0, Math.min(enter, leave))
    const x = area.x + area.columns - Math.round(w * (1 - (1 - k) ** 3)) - 1
    const bg = t.overlay
    fillRect(frame, { x, y, columns: w, rows: 1 }, bg)
    put(frame, x, y, "▌", color, bg)
    put(frame, x + 2, y, KIND_ICON[toast.kind], color, bg, { bold: true })
    put(frame, x + 4, y, msg, t.text, bg)
    y += 2
    if (k < 1) frame.animate()
  }
}

/** Title line used at the top of a screen body: big label + gradient underline. */
export function sectionTitle(frame: Frame, x: number, y: number, title: string, ui: UiState, bg: Rgb, subtitle?: string): void {
  const t = ui.theme
  const end = gradText(frame, x, y, title, t.gradient, bg, { bold: true })
  if (subtitle) put(frame, end + 2, y, subtitle, t.faint, bg)
}
