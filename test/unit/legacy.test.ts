import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { findLegacy, gbtOnPath, removeLegacy } from "../../src/core/legacy.ts"

function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), "gbtui-legacy-"))
  const bin = join(home, ".local", "bin")
  mkdirSync(bin, { recursive: true })
  const script = "#!/home/u/.local/share/uv/tools/gbench-tui/bin/python\nimport sys\nfrom gbtui.cli import main\nsys.exit(main())\n"
  for (const n of ["gbt", "gbench-tui"]) {
    writeFileSync(join(bin, n), script)
    chmodSync(join(bin, n), 0o755)
  }
  for (const d of [join(home, ".claude", "skills", "gbench-tui"), join(home, ".agents", "skills", "gbench-tui")]) {
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, "SKILL.md"), "---\nname: gbench-tui\n---\n")
  }
  writeFileSync(join(home, ".claude.json"), JSON.stringify({
    numStartups: 3,
    mcpServers: { "gbench-tui": { command: "gbt", args: ["mcp"] }, other: { command: "x" } },
    projects: { "/w": { mcpServers: { "gbench-tui": { command: "gbt", args: ["mcp"] } } } },
  }))
  mkdirSync(join(home, ".cursor"), { recursive: true })
  writeFileSync(join(home, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { "gbench-tui": { command: "gbt", args: ["mcp"] } } }))
  return { home, env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` } }
}

test("the old Python gbench-tui is found everywhere it left traces", async () => {
  const { env, home } = fakeHome()
  const f = await findLegacy(env, home)
  const kinds = f.map((x) => x.kind).sort()
  assert.deepEqual(kinds, ["command", "command", "mcp", "mcp", "skill", "skill"])
  assert.equal(gbtOnPath(env).legacy, true)
})

test("removal keeps every other setting and backs up each config", async () => {
  const { env, home } = fakeHome()
  const r = await removeLegacy(await findLegacy(env, home), env)
  assert.deepEqual(r.failed, [])
  const claude = JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"))
  assert.deepEqual(claude.mcpServers, { other: { command: "x" } }, "other MCP servers untouched")
  assert.equal(claude.numStartups, 3, "other settings untouched")
  assert.deepEqual(claude.projects["/w"].mcpServers, {})
  assert.ok(readdirSync(home).some((n) => n.startsWith(".claude.json.bak-")), "backup written")
  assert.equal(existsSync(join(home, ".claude", "skills", "gbench-tui")), false)
  assert.equal(existsSync(join(home, ".local", "bin", "gbt")), false)
  assert.deepEqual(await findLegacy(env, home), [], "nothing left")
})

test("a gbt that is not the Python one is never reported", async () => {
  const home = mkdtempSync(join(tmpdir(), "gbtui-legacy2-"))
  writeFileSync(join(home, "gbt"), "#!/usr/bin/env node\nimport('./dist/main.js')\n")
  assert.equal(gbtOnPath({ PATH: home }).legacy, false)
  assert.deepEqual(await findLegacy({ HOME: home, PATH: home }, home), [])
})
