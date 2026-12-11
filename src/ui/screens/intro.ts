// Opening: an aurora shader behind the GBENCH wordmark, revealed by a prism
// sweep. Any key skips; it ends by itself after ~1.2 s.

import { drawShader, rgb, type Frame } from "tui"
import type { Services } from "../../core/services.ts"
import type { Screen, UiState } from "../state.ts"
import { put, shimmerArt } from "../theme/fx.ts"
import { along, mix } from "../theme/theme.ts"
import { WORDMARK } from "../theme/palettes.ts"

const DURATION = 1200

export function wantsIntro(svc: Services): boolean {
  const out = process.stdout
  return svc.config.settings.intro !== false && out.isTTY === true && (out.columns ?? 0) >= 92 && (out.rows ?? 0) >= 24 && !svc.config.settings.reducedMotion && svc.env.GBTUI_NO_INTRO !== "1" && !svc.env.NO_COLOR
}

export function introScreen(): Screen {
  let start = -1
  return {
    id: "intro",
    title: "",
    view(frame: Frame, area, ui: UiState) {
      const t = ui.theme
      if (start < 0) start = frame.time
      const el = frame.time - start
      const p = Math.min(1, el / DURATION)
      const ease = 1 - (1 - Math.min(1, el / 700)) ** 3
      // Aurora: slow sine bands in the palette's gradient, dimmed toward the edges.
      const fade = Math.min(1, el / 300) * (p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1)
      const bg = t.bg
      const br = (bg >> 16) & 255
      const bgg = (bg >> 8) & 255
      const bb = bg & 255
      drawShader(frame, area, (x, y, time) => {
        const u = x / Math.max(1, area.columns)
        const v = y / Math.max(1, area.rows * 2)
        const band = Math.sin(u * 5.2 + time * 1.1 + Math.sin(v * 3 + time * 0.7) * 1.6) * 0.5 + 0.5
        const glow = Math.max(0, 1 - Math.abs(v - 0.45 - Math.sin(u * 3 + time * 0.83) * 0.12) * 3.2) * band
        const c = along(t.gradient, u + time / 8, true)
        const a = glow * 0.55 * fade
        // drawShader's time is in seconds and rgb() takes 0..1 channels.
        return rgb((br + (((c >> 16) & 255) - br) * a) / 255, (bgg + (((c >> 8) & 255) - bgg) * a) / 255, (bb + ((c & 255) - bb) * a) / 255)
      })
      const w = Array.from(WORDMARK[0] ?? "").length
      const x = area.x + Math.floor((area.columns - w) / 2)
      const y = area.y + Math.floor((area.rows - WORDMARK.length) / 2) - 2
      shimmerArt(frame, x, y, WORDMARK, t.gradient, t.bg, frame.time, ease * 1.1)
      const tag = "the canonical terminal UI for gbench"
      const tx = area.x + Math.floor((area.columns - tag.length) / 2)
      const tagColor = mix(t.bg, t.muted, Math.max(0, Math.min(1, (el - 450) / 350)))
      put(frame, tx, y + WORDMARK.length + 2, tag, tagColor, t.bg, { italic: true })
      if (p >= 1) ui.pop()
      else frame.animate()
    },
    keys(_key, ui) {
      ui.pop()
      return true
    },
  }
}
