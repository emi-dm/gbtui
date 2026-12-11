// Discovers what the installed gbench CLI supports by parsing `gbench --help`
// (argparse output) and `gbench --version`. Nothing else in gbtui may assume a
// flag exists: argv.ts asks this module first.

export type Nargs = "none" | "one" | "many" | "optional"

export interface FlagSpec {
  /** Canonical long name, e.g. "--models". */
  name: string
  /** Other spellings argparse accepts, e.g. ["--golden-model-id"]. */
  aliases: string[]
  metavar?: string
  choices?: string[]
  nargs: Nargs
  /** argparse group title, e.g. "Model Selection". */
  group: string
  help: string
}

export interface Capabilities {
  version: string
  flags: FlagSpec[]
}

const OPTION_LINE = /^ {2}(-{1,2}[A-Za-z0-9][^\s,]*.*)$/
const GROUP_LINE = /^([A-Za-z][^:]*):\s*$/

/** Splits "  --a X, --b X    help text" into the signature part and inline help. */
function splitSignature(line: string): [string, string] {
  const body = line.slice(2)
  const gap = body.search(/ {2,}/)
  if (gap < 0) return [body.trim(), ""]
  return [body.slice(0, gap).trim(), body.slice(gap).trim()]
}

/** Parses one signature variant like "--models MODELS [MODELS ...]". */
function parseVariant(variant: string): { flag: string; metavar?: string; choices?: string[]; nargs: Nargs } {
  const v = variant.trim()
  const space = v.indexOf(" ")
  const flag = space < 0 ? v : v.slice(0, space)
  const rest = space < 0 ? "" : v.slice(space + 1).trim()
  if (!rest) return { flag, nargs: "none" }
  let nargs: Nargs = "one"
  if (rest.includes("...")) nargs = "many"
  else if (rest.startsWith("[")) nargs = "optional"
  const choiceMatch = rest.match(/\{([^}]*)\}/)
  const choices = choiceMatch?.[1]?.split(",").map((s) => s.trim()).filter(Boolean)
  const metavar = choices ? undefined : rest.replace(/[[\]]/g, "").split(" ")[0]
  return { flag, metavar, choices, nargs }
}

/** Splits a signature on ", -" so choice lists like {a,b} stay intact. */
function splitVariants(signature: string): string[] {
  return signature.split(/,\s+(?=-)/)
}

export function parseHelp(text: string): FlagSpec[] {
  const lines = text.split(/\r?\n/)
  const flags: FlagSpec[] = []
  let group = ""
  let current: FlagSpec | undefined
  let inUsage = true
  for (const line of lines) {
    if (inUsage) {
      // The usage block ends at the first blank line.
      if (line.trim() === "") inUsage = false
      continue
    }
    const g = line.match(GROUP_LINE)
    if (g) {
      group = g[1] ?? ""
      current = undefined
      continue
    }
    const opt = line.match(OPTION_LINE)
    if (opt && !line.startsWith("   ")) {
      const [signature, inlineHelp] = splitSignature(line)
      const variants = splitVariants(signature).map(parseVariant)
      const longs = variants.filter((v) => v.flag.startsWith("--"))
      const primary = longs[0] ?? variants[0]
      if (!primary) continue
      current = {
        name: primary.flag,
        aliases: variants.map((v) => v.flag).filter((f) => f !== primary.flag),
        metavar: primary.metavar,
        choices: primary.choices,
        nargs: primary.nargs,
        group,
        help: inlineHelp,
      }
      flags.push(current)
      continue
    }
    if (current && line.trim()) {
      current.help = current.help ? `${current.help} ${line.trim()}` : line.trim()
    }
  }
  return flags
}

export function parseVersion(text: string): string {
  const m = text.match(/(\d+\.\d+(?:\.\d+)?(?:[.\-+][0-9A-Za-z.]+)?)/)
  return m?.[1] ?? "unknown"
}

export function createCapabilities(versionText: string, helpText: string): Capabilities {
  return { version: parseVersion(versionText), flags: parseHelp(helpText) }
}

/** Finds a flag by its canonical name or any alias. */
export function findFlag(caps: Capabilities, flag: string): FlagSpec | undefined {
  return caps.flags.find((f) => f.name === flag || f.aliases.includes(flag))
}

export function hasFlag(caps: Capabilities, flag: string): boolean {
  return findFlag(caps, flag) !== undefined
}
