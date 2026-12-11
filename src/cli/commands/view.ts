// gbt view <screen> — what the human sees, as text, for agents.

import { CliError } from "../envelope.ts"
import { register } from "../registry.ts"

const SCREENS = ["home", "live", "jobs", "endpoints", "results", "leaderboard", "suites", "metrics", "hfmem", "data", "system", "settings"] as const

register({
  name: "view",
  summary: "Render a TUI screen as text (the same view functions the human sees)",
  opts: [
    { name: "screen", type: "string", positional: true, default: "home", choices: SCREENS, description: "Screen to render" },
    { name: "run", type: "string", description: "For results: render this run's detail" },
    { name: "width", type: "number", default: 120, description: "Columns" },
    { name: "height", type: "number", default: 40, description: "Rows" },
  ],
  async run(ctx) {
    const { renderHeadless } = await import("../../ui/app.ts")
    const screen = ctx.args.screen as (typeof SCREENS)[number]
    if (!SCREENS.includes(screen)) throw new CliError("invalid_args", `unknown screen ${screen}`)
    const { app, ui } = await renderHeadless(ctx.svc, { columns: ctx.args.width as number, rows: ctx.args.height as number })
    if (screen !== "home") {
      const { screens } = await import("../../ui/screens/index.ts")
      const make = screens[screen as keyof typeof screens]
      if (!make) throw new CliError("invalid_args", `unknown screen ${screen}`)
      if (ctx.args.run && screen === "results") {
        const { runDetailScreen } = await import("../../ui/screens/results.ts")
        ui.push(runDetailScreen(ctx.args.run as string))
      } else ui.push(await make())
      await new Promise((r) => setTimeout(r, 600))
    }
    app.advance(400)
    app.settle()
    // Shaded pixels (half blocks) are decoration; agents get plain text.
    const lines = app.screen().map((l) => l.replace(/\u2580/g, " ").replace(/\s+$/, ""))
    return { data: { screen, width: ctx.args.width, height: ctx.args.height, text: lines.join("\n"), lines }, text: lines.join("\n") }
  },
})
