// Command registry and dispatcher for `gbt <command>`.

import type { Services } from "../core/services.ts"
import { helpText, inputSchema, parseArgs, type OptSpec, type Parsed } from "./args.ts"
import { CliError, failure, paginate, pickFields, success, type Envelope } from "./envelope.ts"

export interface Ctx {
  svc: Services
  args: Parsed
  json: boolean
  /** Writes human output (suppressed in --json mode). */
  say(text: string): void
}

export interface CommandResult {
  data: unknown
  /** Human rendering; defaults to pretty JSON. */
  text?: string
  exitCode?: number
  /** For list outputs: paginate this array (data becomes {items, next_cursor, total}). */
  list?: unknown[]
}

export interface Command {
  name: string
  summary: string
  opts: OptSpec[]
  /** Short description of `data` for agents (shown by `gbt schema`). */
  output?: Record<string, unknown>
  run(ctx: Ctx): Promise<CommandResult>
}

const commands = new Map<string, Command>()

export function register(...cmds: Command[]): void {
  for (const c of cmds) commands.set(c.name, c)
}

export function allCommands(): Command[] {
  return [...commands.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function findCommand(words: string[]): { cmd: Command; rest: string[] } | undefined {
  // Two-word commands first ("endpoint add"), then one word.
  if (words.length >= 2) {
    const two = commands.get(`${words[0]} ${words[1]}`)
    if (two) return { cmd: two, rest: words.slice(2) }
  }
  const one = words[0] ? commands.get(words[0]) : undefined
  return one ? { cmd: one, rest: words.slice(1) } : undefined
}

export function schemaOf(cmd: Command): Record<string, unknown> {
  return { command: cmd.name, summary: cmd.summary, input: inputSchema(cmd.opts), output: cmd.output ?? { type: "object" } }
}

export function usage(): string {
  const lines = ["gbt — the terminal UI and agent CLI for gbench", "", "  gbt                 open the TUI", "  gbt <command> ...   run a command (add --json for the v1.0 envelope)", "", "Commands:"]
  const width = Math.max(...allCommands().map((c) => c.name.length)) + 2
  for (const c of allCommands()) lines.push(`  ${c.name.padEnd(width)}${c.summary}`)
  lines.push("", "gbt schema [command] --json   machine-readable input/output schemas")
  return lines.join("\n")
}

function write(stream: NodeJS.WriteStream, env: Envelope, pretty: boolean): void {
  stream.write(`${JSON.stringify(env, null, pretty ? 2 : undefined)}\n`)
}

/** Runs a command line; returns the process exit code. */
export async function dispatch(argv: string[], makeServices: () => Services): Promise<number> {
  const words = argv.filter((a) => !a.startsWith("-"))
  const found = findCommand(words)
  const json = argv.includes("--json")
  const pretty = json && process.stdout.isTTY === true
  if (!found) {
    const e = new CliError("invalid_args", words[0] ? `unknown command "${words.join(" ")}"` : "no command given", { hint: "gbt --help" })
    if (json) write(process.stdout, failure(e), pretty)
    else process.stderr.write(`${e.message}\n\n${usage()}\n`)
    return e.exitCode
  }
  const { cmd } = found
  // Drop the command words from argv, keep everything else in order.
  const nameWords = cmd.name.split(" ")
  const rest = [...argv]
  for (const w of nameWords) rest.splice(rest.indexOf(w), 1)
  try {
    const args = parseArgs(rest, cmd.opts)
    if (args.help) {
      process.stdout.write(`${helpText(cmd.name, cmd.summary, cmd.opts)}\n`)
      return 0
    }
    const ctx: Ctx = { svc: makeServices(), args, json, say: (t) => (json ? undefined : process.stdout.write(`${t}\n`)) }
    const result = await cmd.run(ctx)
    let data = result.data
    if (result.list) {
      const page = paginate(result.list, args.limit as number | undefined, args.cursor as string | undefined)
      data = { ...page, items: pickFields(page.items, (args.fields as string[] | undefined) ?? []) }
    } else {
      data = pickFields(data, (args.fields as string[] | undefined) ?? [])
    }
    if (json) write(process.stdout, success(data), pretty)
    else if (result.text !== undefined) process.stdout.write(result.text ? `${result.text}\n` : "")
    else process.stdout.write(`${JSON.stringify(data, null, 2)}\n`)
    return result.exitCode ?? 0
  } catch (err) {
    const e = toCliError(err)
    if (json) write(process.stdout, failure(e), pretty)
    else process.stderr.write(`error: ${e.message}${e.hint ? `\nhint: ${e.hint}` : ""}\n`)
    return e.exitCode
  }
}

export function toCliError(err: unknown): CliError {
  if (err instanceof CliError) return err
  const e = err as Error & { hint?: string; flag?: string; holder?: { label?: string; pid?: number } }
  switch (e?.name) {
    case "GbenchMissingError":
      return new CliError("gbench_missing", e.message, { hint: e.hint })
    case "UnsupportedFlagError":
      return new CliError("gbench_unsupported_flag", e.message, { hint: "this gbench version lacks a flag gbtui needs; run gbt doctor", data: { flag: e.flag } })
    case "InvalidSpecError":
      return new CliError("invalid_args", e.message)
    case "RunActiveError":
      return new CliError("run_active", e.message, { hint: "gbt status / gbt cancel", data: e.holder })
    default:
      return new CliError("internal_error", e?.message ?? String(err))
  }
}
