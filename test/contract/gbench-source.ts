// gbench's official contract lives in its repository (docs/cli-reference.md,
// docs/results.md, docs/scaffold-versioning.md, docs/environment-variables.md),
// not in the installed wheel. This finds those files for the exact gbench
// commit installed here: $GBENCH_SRC (CI checks the repo out), else a sparse
// checkout cached under ~/.cache/gbtui/gbench-docs/<commit>.

import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { locateGbench } from "../../src/gbench/locate.ts"

export const GBENCH_REPO = "https://github.com/google-deepmind/gbench"
const FILES = ["docs/cli-reference.md", "docs/results.md", "docs/scaffold-versioning.md", "docs/environment-variables.md", "gbench/core/scaffold.py"]

/** The installed gbench: version and the git commit it was installed from (uv records it). */
export function installedGbench(): { version: string; commit?: string } | undefined {
  const inst = locateGbench()
  if (!inst) return undefined
  const bin = inst.bin.includes("/") ? inst.bin : execFileSync("sh", ["-c", `command -v ${inst.bin}`], { encoding: "utf8" }).trim()
  const py = join(dirname(realpathSync(bin)), "python")
  const out = execFileSync(py, ["-c", [
    "import json",
    "from importlib import metadata as m",
    "d=m.distribution('gbench')",
    "u=json.loads(d.read_text('direct_url.json') or '{}')",
    "print(json.dumps({'version': d.version, 'commit': u.get('vcs_info', {}).get('commit_id')}))",
  ].join("\n")], { encoding: "utf8" })
  const j = JSON.parse(out) as { version: string; commit?: string | null }
  return { version: j.version, commit: j.commit ?? undefined }
}

/** Directory holding gbench's contract files for `commit`; undefined when it can't be had (offline). */
export function gbenchSource(commit: string | undefined): string | undefined {
  const env = process.env.GBENCH_SRC
  if (env && FILES.every((f) => existsSync(join(env, f)))) return env
  if (!commit) return undefined
  // Its own folder: gbench-src/ holds the full checkouts image builds use.
  const dir = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "gbtui", "gbench-docs", commit.slice(0, 12))
  if (FILES.every((f) => existsSync(join(dir, f)))) return dir
  try {
    mkdirSync(dir, { recursive: true })
    const git = (...a: string[]) => execFileSync("git", ["-C", dir, ...a], { stdio: "ignore", timeout: 120_000 })
    if (!existsSync(join(dir, ".git"))) execFileSync("git", ["clone", "--quiet", "--filter=blob:none", "--no-checkout", GBENCH_REPO, dir], { stdio: "ignore", timeout: 120_000 })
    git("fetch", "--quiet", "origin", commit)
    git("checkout", "--quiet", commit, "--", ...FILES)
    return FILES.every((f) => existsSync(join(dir, f))) ? dir : undefined
  } catch {
    return undefined
  }
}

export function read(dir: string, file: string): string {
  return readFileSync(join(dir, file), "utf8")
}
