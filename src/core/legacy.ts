// Finds (and, on request, removes) what the old Python gbench-tui left behind:
// its `gbt` / `gbench-tui` commands (a uv tool), its `gbench-tui` agent skill,
// and its `gbench-tui` MCP server entries in agents' configs. Nothing is
// touched unless `remove` is called; every edited config is backed up first.

import { copyFileSync, existsSync, readFileSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, join } from "node:path"
import { writeJsonAtomic } from "./fsx.ts"
import { run, which } from "./proc.ts"

export const LEGACY_NAME = "gbench-tui"

export interface LegacyFinding {
  kind: "uv-tool" | "command" | "skill" | "mcp" | "mcp-manual"
  path: string
  detail: string
}

function isLegacyScript(path: string): boolean {
  try {
    if (statSync(path).size > 1_000_000) return false
    const head = readFileSync(path, "utf8").slice(0, 2000)
    return /gbtui\.cli|gbench_tui|gbench-tui/.test(head) && /python/i.test(head)
  } catch {
    return false
  }
}

function skillDirs(home: string, cwd: string): string[] {
  return [
    join(home, ".agents", "skills", LEGACY_NAME),
    join(home, ".claude", "skills", LEGACY_NAME),
    join(home, ".cursor", "skills", LEGACY_NAME),
    join(home, ".gemini", "config", "skills", LEGACY_NAME),
    join(home, ".opencode", "skills", LEGACY_NAME),
    join(cwd, ".agents", "skills", LEGACY_NAME),
  ]
}

function mcpFiles(home: string, cwd: string): string[] {
  return [
    join(home, ".claude.json"),
    join(cwd, ".mcp.json"),
    join(home, ".cursor", "mcp.json"),
    join(home, ".gemini", "config", "mcp_config.json"),
    join(home, ".config", "opencode", "opencode.json"),
  ]
}

/** Every object in a config that holds the legacy server, as [container, key] pairs. */
function legacyEntries(data: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const visit = (o: unknown, depth: number) => {
    if (!o || typeof o !== "object" || depth > 4) return
    const obj = o as Record<string, unknown>
    for (const key of ["mcpServers", "mcp"]) {
      const servers = obj[key]
      if (servers && typeof servers === "object" && LEGACY_NAME in (servers as object)) out.push(servers as Record<string, unknown>)
    }
    // Claude Code also keeps per-project servers under projects.<path>.mcpServers.
    if (obj.projects && typeof obj.projects === "object") for (const p of Object.values(obj.projects as object)) visit(p, depth + 1)
  }
  visit(data, 0)
  return out
}

export async function findLegacy(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): Promise<LegacyFinding[]> {
  const home = env.HOME ?? homedir()
  const found: LegacyFinding[] = []
  if (await which("uv")) {
    const r = await run("uv", ["tool", "list"], { timeoutMs: 15_000, env })
    if (r.code === 0 && new RegExp(`^${LEGACY_NAME}\\b`, "m").test(r.stdout)) found.push({ kind: "uv-tool", path: LEGACY_NAME, detail: "uv tool (provides gbt and gbench-tui)" })
  }
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    for (const name of ["gbt", LEGACY_NAME]) {
      const p = join(dir, name)
      if (existsSync(p) && isLegacyScript(p) && !found.some((f) => f.path === p)) found.push({ kind: "command", path: p, detail: `Python ${name} (gbench-tui)` })
    }
  }
  for (const d of new Set(skillDirs(home, cwd))) {
    if (existsSync(join(d, "SKILL.md"))) found.push({ kind: "skill", path: d, detail: "gbench-tui agent skill" })
  }
  for (const f of new Set(mcpFiles(home, cwd))) {
    if (!existsSync(f)) continue
    try {
      if (legacyEntries(JSON.parse(readFileSync(f, "utf8"))).length) found.push({ kind: "mcp", path: f, detail: `MCP server "${LEGACY_NAME}"` })
    } catch {
      // not plain JSON: checked below as text
    }
  }
  const jsonc = join(home, ".config", "opencode", "opencode.jsonc")
  if (existsSync(jsonc) && readFileSync(jsonc, "utf8").includes(`"${LEGACY_NAME}"`)) {
    found.push({ kind: "mcp-manual", path: jsonc, detail: `MCP server "${LEGACY_NAME}" in a JSONC file (has comments): remove it by hand` })
  }
  return found
}

export interface RemovalResult {
  removed: LegacyFinding[]
  backups: string[]
  failed: { finding: LegacyFinding; error: string }[]
}

export async function removeLegacy(findings: LegacyFinding[], env: NodeJS.ProcessEnv = process.env): Promise<RemovalResult> {
  const out: RemovalResult = { removed: [], backups: [], failed: [] }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  // The uv tool owns the commands; uninstall it first, then drop stray scripts.
  for (const f of findings.filter((x) => x.kind === "uv-tool")) {
    const r = await run("uv", ["tool", "uninstall", LEGACY_NAME], { timeoutMs: 120_000, env })
    if (r.code === 0) out.removed.push(f)
    else out.failed.push({ finding: f, error: (r.stderr || r.stdout).trim().split("\n").pop() ?? "uv tool uninstall failed" })
  }
  for (const f of findings) {
    try {
      if (f.kind === "command") {
        if (existsSync(f.path) && isLegacyScript(f.path)) rmSync(f.path)
        out.removed.push(f)
      } else if (f.kind === "skill") {
        rmSync(f.path, { recursive: true, force: true })
        out.removed.push(f)
      } else if (f.kind === "mcp") {
        const data: unknown = JSON.parse(readFileSync(f.path, "utf8"))
        const backup = `${f.path}.bak-${stamp}`
        copyFileSync(f.path, backup)
        out.backups.push(backup)
        for (const servers of legacyEntries(data)) delete servers[LEGACY_NAME]
        writeJsonAtomic(f.path, data)
        out.removed.push(f)
      }
    } catch (e) {
      out.failed.push({ finding: f, error: (e as Error).message })
    }
  }
  return out
}

/** The first `gbt` on PATH, and whether it is the old Python one. */
export function gbtOnPath(env: NodeJS.ProcessEnv = process.env): { path?: string; legacy: boolean } {
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    const p = join(dir, "gbt")
    if (dir && existsSync(p)) return { path: p, legacy: isLegacyScript(p) }
  }
  return { legacy: false }
}
