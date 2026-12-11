// gbtui legacy — find (and with --remove, clean up) the old Python gbench-tui.
// Run it as `gbtui legacy`: while the old one is installed, `gbt` may be it.

import { findLegacy, removeLegacy } from "../../core/legacy.ts"
import { CliError } from "../envelope.ts"
import { register } from "../registry.ts"

register({
  name: "legacy",
  summary: "Find the old Python gbench-tui (its gbt command, skill, MCP entries); --remove cleans it up",
  opts: [
    { name: "remove", type: "boolean", description: "Uninstall it and remove its skill and MCP entries (configs are backed up)" },
    { name: "yes", alias: "y", type: "boolean", description: "Confirm --remove" },
  ],
  async run(ctx) {
    const findings = await findLegacy(ctx.svc.env)
    const list = findings.map((f) => ({ kind: f.kind, path: f.path, detail: f.detail }))
    if (!ctx.args.remove) {
      const text = findings.length
        ? ["The old Python gbench-tui is still installed:", ...findings.map((f) => `  • ${f.detail}: ${f.path}`), "", "Remove it with: gbtui legacy --remove --yes"].join("\n")
        : "No trace of the old Python gbench-tui."
      return { data: { found: list }, text }
    }
    if (!ctx.args.yes) throw new CliError("invalid_args", `this removes ${findings.length} item(s) of the old gbench-tui`, { hint: "gbtui legacy --remove --yes" })
    const r = await removeLegacy(findings, ctx.svc.env)
    const text = [
      ...r.removed.map((f) => `✓ removed ${f.detail}: ${f.path}`),
      ...r.backups.map((b) => `  backup: ${b}`),
      ...r.failed.map((f) => `✗ ${f.finding.detail}: ${f.error}`),
      ...findings.filter((f) => f.kind === "mcp-manual").map((f) => `! edit by hand: ${f.path}`),
    ].join("\n") || "nothing to remove"
    return { data: { removed: r.removed, backups: r.backups, failed: r.failed }, text, exitCode: r.failed.length ? 2 : 0 }
  },
})
