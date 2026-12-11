// Where gbtui keeps its own state. Nothing here is shared with gbench-tui.

import { mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export interface Paths {
  config: string
  cache: string
  data: string
  results: string
}

export function resolvePaths(env: NodeJS.ProcessEnv = process.env): Paths {
  const home = homedir()
  const config = env.GBTUI_HOME ?? join(env.XDG_CONFIG_HOME ?? join(home, ".config"), "gbtui")
  const cache = env.GBTUI_CACHE ?? join(env.XDG_CACHE_HOME ?? join(home, ".cache"), "gbtui")
  const data = env.GBTUI_DATA ?? join(env.XDG_DATA_HOME ?? join(home, ".local", "share"), "gbtui")
  return { config, cache, data, results: env.GBTUI_RESULTS ?? join(data, "results") }
}

export function ensureDir(dir: string): string {
  mkdirSync(dir, { recursive: true })
  return dir
}
