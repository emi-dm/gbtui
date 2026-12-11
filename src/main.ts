#!/usr/bin/env node
// gbt / gbtui entry point: no arguments → the TUI; anything else → the CLI.

import "./cli/commands/system.ts"
import "./cli/commands/endpoint.ts"
import "./cli/commands/local.ts"
import "./cli/commands/run.ts"
import "./cli/commands/results.ts"
import "./cli/commands/mem.ts"
import "./cli/commands/runtime.ts"
import "./cli/commands/view.ts"
import "./cli/commands/skill.ts"
import "./cli/commands/data.ts"
import "./cli/commands/analysis.ts"
import "./cli/commands/legacy.ts"
import { dispatch, usage } from "./cli/registry.ts"
import { createServices } from "./core/services.ts"

const argv = process.argv.slice(2)

if (argv.length === 0 || argv[0] === "tui") {
  const { runTui } = await import("./ui/app.ts")
  await runTui(createServices())
} else if (argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
  process.stdout.write(`${usage()}\n`)
} else if (argv[0] === "--version") {
  const { VERSION } = await import("./assets.ts")
  process.stdout.write(`gbtui ${VERSION}\n`)
} else {
  process.exitCode = await dispatch(argv, () => createServices())
}
