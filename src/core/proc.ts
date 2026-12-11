// Process helpers shared by probes and by the gbench/hf-mem layers. Built on
// spawn (not execFile) so error handling is explicit and portable.

import { spawn } from "node:child_process"

export interface ProcResult {
  code: number | null
  stdout: string
  stderr: string
  /** Set when the executable could not be started (ENOENT, EACCES...). */
  spawnError?: string
}

export function run(file: string, args: string[], opts: { timeoutMs?: number; env?: NodeJS.ProcessEnv; input?: string; cwd?: string } = {}): Promise<ProcResult> {
  return new Promise((resolve) => {
    let stdout = ""
    let stderr = ""
    let settled = false
    const done = (r: ProcResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(r)
    }
    const child = spawn(file, args, { env: opts.env ?? process.env, cwd: opts.cwd, stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"] })
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      done({ code: null, stdout, stderr: `${stderr}\n(timed out after ${opts.timeoutMs ?? 15_000} ms)` })
    }, opts.timeoutMs ?? 15_000)
    child.stdout?.setEncoding("utf8")
    child.stderr?.setEncoding("utf8")
    child.stdout?.on("data", (d: string) => {
      stdout += d
    })
    child.stderr?.on("data", (d: string) => {
      stderr += d
    })
    child.on("error", (e: Error) => {
      const code = (e as NodeJS.ErrnoException).code
      done({ code: null, stdout, stderr, spawnError: typeof code === "string" ? code : e.message })
    })
    child.on("close", (code: number | null) => done({ code, stdout, stderr }))
    if (opts.input !== undefined) child.stdin?.end(opts.input)
  })
}

export async function which(name: string): Promise<boolean> {
  const r = await run("sh", ["-c", `command -v ${name}`], { timeoutMs: 5000 })
  return r.code === 0 && r.stdout.trim().length > 0
}
