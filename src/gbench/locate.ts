// Finds the gbench executable and builds the environment for gbench child
// processes. gbtui never imports gbench; it only runs this executable.

import { run } from "../core/proc.ts"
import { accessSync, constants } from "node:fs"
import { homedir } from "node:os"
import { delimiter, join } from "node:path"

export interface GbenchInstall {
  /** Absolute path, or the bare name when it came from PATH. */
  bin: string
  source: "config" | "env" | "path" | "uv-tool"
}

function executable(p: string): boolean {
  try {
    accessSync(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function onPath(name: string, env: NodeJS.ProcessEnv): string | undefined {
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (dir && executable(join(dir, name))) return join(dir, name)
  }
  return undefined
}

/** Resolution order: explicit setting → GBTUI_GBENCH → PATH → uv tool bin dir. */
export function locateGbench(configured?: string, env: NodeJS.ProcessEnv = process.env): GbenchInstall | undefined {
  if (configured && executable(configured)) return { bin: configured, source: "config" }
  if (env.GBTUI_GBENCH && executable(env.GBTUI_GBENCH)) return { bin: env.GBTUI_GBENCH, source: "env" }
  const fromPath = onPath("gbench", env)
  if (fromPath) return { bin: fromPath, source: "path" }
  const uvBin = env.UV_TOOL_BIN_DIR ?? join(env.XDG_BIN_HOME ?? join(homedir(), ".local", "bin"))
  const candidate = join(uvBin, "gbench")
  if (executable(candidate)) return { bin: candidate, source: "uv-tool" }
  return undefined
}

/** Environment for a gbench child: unbuffered output, web tokens stripped, extra knobs applied. */
export function gbenchEnv(base: NodeJS.ProcessEnv, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, PYTHONUNBUFFERED: "1" }
  delete env.GBENCH_WEB_TOKEN
  delete env.GBENCH_WEB_AUTH_TOKEN
  // Wide, colourless logs are easier to parse and to show.
  env.COLUMNS ??= "200"
  env.NO_COLOR ??= "1"
  return { ...env, ...extra }
}

export interface ExecResult {
  code: number | null
  stdout: string
  stderr: string
}

/** Runs gbench to completion (for --version, --help, --list, --dry-run, --preflight). */
export function runGbench(
  bin: string,
  args: string[],
  opts: { env?: NodeJS.ProcessEnv; timeoutMs?: number; cwd?: string } = {},
): Promise<ExecResult> {
  return run(bin, args, { env: gbenchEnv(opts.env ?? process.env), timeoutMs: opts.timeoutMs ?? 60_000, cwd: opts.cwd })
}

/**
 * Recognises a broken gbench install (for example a uv tool venv whose
 * interpreter was replaced by a system Python upgrade) from its output.
 */
export function diagnoseBrokenInstall(output: string): string | undefined {
  if (/ModuleNotFoundError: No module named 'gbench'/.test(output)) {
    return "gbench's virtualenv lost its interpreter. Reinstall with: uv tool install --reinstall --python 3.12 --managed-python \"gbench @ git+https://github.com/google-deepmind/gbench\" --with transformers"
  }
  if (/No module named 'transformers'/.test(output)) {
    return "gbench needs transformers to load --tokenizer. Reinstall with --with transformers."
  }
  return undefined
}
