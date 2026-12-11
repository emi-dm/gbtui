// Every screen renders at a small and a large size without throwing, and no
// text spills over a panel's right border.

import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { createServices } from "../../src/core/services.ts"
import { renderHeadless } from "../../src/ui/app.ts"
import type { Screen } from "../../src/ui/state.ts"

const fake = fileURLToPath(new URL("../fake/gbench", import.meta.url))
const SCREENS = ["run", "live", "jobs", "endpoints", "results", "leaderboard", "suites", "metrics", "hfmem", "data", "system", "settings"]

function svc() {
  const root = mkdtempSync(join(tmpdir(), "gbtui-screens-"))
  return createServices({ ...process.env, GBTUI_HOME: join(root, "c"), GBTUI_CACHE: join(root, "k"), GBTUI_DATA: join(root, "d"), GBTUI_GBENCH: fake, GBTUI_NO_NOTIFY: "1" })
}

for (const [cols, rows] of [[80, 24], [160, 44]] as const) {
  test(`home and every screen render at ${cols}x${rows}`, async () => {
    const s = svc()
    await s.config.upsertEndpoint({ name: "lfm3", baseUrl: "http://127.0.0.1:9/v1", model: "lfm3:1.7b-nvfp4", tokenizer: "LiquidAI/LFM3-1.7B", provider: "ollama", quant: "nvfp4" }, true)
    for (const name of ["home", ...SCREENS]) {
      const { app, ui } = await renderHeadless(s, { columns: cols, rows })
      if (name !== "home") {
        const mod = (await import(`../../src/ui/screens/${name}.ts`)) as { default: () => Screen }
        ui.push(mod.default())
      }
      app.advance(300)
      app.settle()
      const screen = app.screen()
      assert.equal(screen.length, rows, name)
      for (const line of screen) {
        // A panel row that starts with "│" must also end with "│" (nothing spilled over).
        const trimmed = line.replace(/\s+$/, "")
        const opens = (trimmed.match(/│/g) ?? []).length
        if (/^\s*│/.test(trimmed) && opens === 1) assert.fail(`${name} ${cols}x${rows}: unclosed panel row:\n${trimmed}`)
      }
      for (const s2 of ui.stack) s2.leave?.(ui)
    }
  })
}

test("dialogs show even when a screen returns early (no endpoints; SQL error)", async () => {
  const s = svc()
  const { app, ui } = await renderHeadless(s, { columns: 100, rows: 30 })
  const ep = (await import("../../src/ui/screens/endpoints.ts")).default()
  ui.push(ep)
  app.advance(50)
  app.settle()
  assert.ok(app.screen().join("\n").includes("no endpoints"))
  app.press("a")
  app.settle()
  assert.ok(app.screen().join("\n").includes("Endpoint URL"), app.screen().join("\n"))
  app.press("escape")
  app.settle()
  ep.leave?.(ui)
  const data = (await import("../../src/ui/screens/data.ts")).default()
  ui.pop()
  ui.push(data)
  app.press("e")
  app.settle()
  assert.ok(app.screen().join("\n").includes("SQL (read-only)"))
})
