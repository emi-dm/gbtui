// Is gbtui itself running inside a Docker Sandbox (like an agent session)?
// Then the host runtime is already Linux, localhost is the microVM's own, and
// network blocks come back from the sandbox proxy as HTTP 403 explanations.

import { existsSync } from "node:fs"

export interface SandboxEnv {
  inside: boolean
  name?: string
}

export function detectSandbox(env: NodeJS.ProcessEnv = process.env, fileExists: (p: string) => boolean = existsSync): SandboxEnv {
  const name = env.SANDBOX_NAME || env.SANDBOX_VM_ID
  if (name) return { inside: true, name }
  if (fileExists("/etc/sandbox-persistent.sh")) return { inside: true }
  return { inside: false }
}

export type ProxyBlock =
  | { kind: "approval"; host: string; commands: string[] }
  | { kind: "local-deny"; host: string; commands: string[] }
  | { kind: "org-policy"; host?: string; commands: string[] }
  | { kind: "default-deny"; host: string; commands: string[] }

/**
 * Turns a sandbox proxy 403 body (or a log line quoting one) into an
 * actionable hint with the exact commands for the user's host.
 */
export function parseProxyBlock(text: string, sandboxName = "<sandbox-name>"): ProxyBlock | undefined {
  let m = text.match(/Approval required for ([^\s.]+(?:\.[^\s.]+)*(?::\d+)?)/)
  if (m?.[1]) {
    return { kind: "approval", host: m[1], commands: ["sbx policy approval ls", "sbx policy approval respond <approval-id> --option <option-id>"] }
  }
  m = text.match(/Blocked by local rule for (\S+)/)
  if (m?.[1]) {
    return { kind: "local-deny", host: m[1], commands: [`sbx policy ls ${sandboxName} --wide`, `sbx policy rm network --sandbox ${sandboxName} --resource ${m[1]}`] }
  }
  if (/Blocked by org policy/.test(text)) {
    return { kind: "org-policy", commands: [] }
  }
  m = text.match(/Blocked by network policy: domain (\S+)/)
  if (m?.[1]) {
    return { kind: "default-deny", host: m[1], commands: [`sbx policy allow network --sandbox ${sandboxName} ${m[1]}`] }
  }
  return undefined
}

/** Hosts a gbench log reports as refused with 403 (e.g. the HF dataset CDN). */
export function forbiddenHostsInLog(text: string): string[] {
  const hosts = new Set<string>()
  for (const mm of text.matchAll(/403 Forbidden\)?,?\s*domain:\s*https?:\/\/([^/\s:]+)/g)) if (mm[1]) hosts.add(mm[1])
  for (const mm of text.matchAll(/Approval required for ([^\s:]+)/g)) if (mm[1]) hosts.add(mm[1])
  return [...hosts]
}
