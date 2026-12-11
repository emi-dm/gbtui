// Writes gbtui's documentation page and opens it in the browser (TUI `w`, `gbt docs`).

import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { VERSION } from "../assets.ts"
import { classOf } from "../runtime/requirements.ts"
import { renderDocs } from "./docs-site.ts"
import type { Services } from "./services.ts"

/** Renders the page with the live gbench catalog when gbench is installed. */
export async function writeDocs(svc: Services, commands?: { name: string; summary: string }[], out?: string): Promise<string> {
  let info: Awaited<ReturnType<Services["gbench"]["load"]>> | undefined
  try {
    info = await svc.gbench.load()
  } catch {
    // no gbench: the page still has every suite's notes, ungrouped
  }
  const cat = info?.catalog
  const html = renderDocs({
    version: VERSION,
    gbenchVersion: info?.capabilities.version,
    pillars: cat?.pillars.map((p) => ({ name: p.name, suites: p.suites })),
    needs: cat ? (s) => classOf(s) : undefined,
    tools: cat ? (s) => cat.suites.find((x) => x.name === s)?.tools === true : undefined,
    commands,
  })
  const file = out ?? join(svc.config.paths.cache, "docs", "index.html")
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, html)
  return file
}

/** Opens a file or URL with the desktop's default handler; false when there is none. */
export function openInBrowser(target: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open"
  const args = process.platform === "win32" ? ["/c", "start", "", target] : [target]
  if (process.platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY) return Promise.resolve(false)
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true })
    child.on("error", () => resolve(false))
    child.on("spawn", () => {
      child.unref()
      resolve(true)
    })
  })
}
