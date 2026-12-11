import { test } from "node:test"
import assert from "node:assert/strict"
import { buildScript, parseChecks } from "../../src/core/provision.ts"

// Reasons as gbench 0.6.0's preflight words them.
const checks = [
  { name: "docker daemon", ok: true, kind: "global" },
  { name: "gsm8k", ok: true, kind: "suite" },
  { name: "aime", ok: false, kind: "suite", reason: "image 'gbench-matharena:b89f2f0a' not found. Build the grader image LOCALLY (gbench never pulls it):   docker build -t gbench-matharena:b89f2f0a -f docker/matharena.Dockerfile docker " },
  { name: "hmmt", ok: false, kind: "suite", reason: "image 'gbench-matharena:b89f2f0a' not found. Build the grader image LOCALLY (gbench never pulls it):   docker build -t gbench-matharena:b89f2f0a -f docker/matharena.Dockerfile docker " },
  { name: "bfcl", ok: false, kind: "suite", reason: "the BFCL harness image 'gbench-bfcl:2026.3.23' is not built. Build it LOCALLY from the gbench repository root (gbench never pulls it): `docker build -t gbench-bfcl:2026.3.23 -f gbench/docker/bfcl.Dockerfile gbench/docker`." },
  { name: "multipl_e", ok: false, kind: "suite", reason: "image 'gbench-multipl-e:3025a531' not found. Build the evaluator LOCALLY:   docker build -t gbench-multipl-e-src:3025a531 -f docker/multipl_e.Dockerfile docker   docker run --rm gbench-multipl-e-src:3025a531 | docker build -t gbench-multipl-e:3025a531 - See docs/evals/multipl_e.md" },
  { name: "livebench", ok: false, kind: "suite", reason: "[INFRA REQUIRED] image 'gbench-livebench:0baa4aa7' not found. Build it with a LiveBench checkout as the context:   git -C /path/to/LiveBench checkout 0baa4aa7   docker build -t gbench-livebench:0baa4aa7 -f docker/livebench.Dockerfile /path/to/LiveBench" },
  { name: "codeforces", ok: false, kind: "suite", reason: "[INFRA REQUIRED] the generated_tests mirror is required. hf download open-r1/codeforces --repo-type dataset" },
]

test("parseChecks: images to build, shared images once, manual steps apart", () => {
  const p = parseChecks(checks)
  assert.deepEqual(p.builds.map((b) => b.tag), ["gbench-matharena:b89f2f0a", "gbench-bfcl:2026.3.23", "gbench-multipl-e-src:3025a531", "gbench-multipl-e:3025a531"])
  assert.deepEqual(p.builds[0]?.suites, ["aime", "hmmt"])
  assert.equal(p.builds[1]?.context, "gbench/docker")
  assert.equal(p.builds[3]?.pipeFrom, "gbench-multipl-e-src:3025a531")
  assert.deepEqual(p.buildable, ["aime", "hmmt", "bfcl", "multipl_e"])
  // A context outside the gbench repo, or a dataset: shown, never run.
  assert.deepEqual(p.manual.map((m) => m.suites[0]), ["livebench", "codeforces"])
})

test("buildScript checks out the installed gbench commit and builds from its root", () => {
  const p = parseChecks(checks)
  const s = buildScript({ runtime: "sbx", where: "sbx", commit: "4af37e665f07", checked: [], ...p }, "~/.cache/gbtui/gbench-src/4af37e665f07")
  assert.match(s, /SRC="\$HOME\/\.cache\/gbtui\/gbench-src\/4af37e665f07"/)
  assert.match(s, /git -C "\$SRC" -c advice.detachedHead=false checkout --quiet --force '4af37e665f07'/)
  assert.match(s, /git -C "\$SRC" reset --quiet --hard '4af37e665f07'/)
  assert.match(s, /docker build -t 'gbench-bfcl:2026.3.23' -f 'gbench\/docker\/bfcl.Dockerfile' 'gbench\/docker'/)
  assert.match(s, /docker run --rm 'gbench-multipl-e-src:3025a531' \| docker build -t 'gbench-multipl-e:3025a531' -/)
  assert.ok(s.indexOf("multipl-e-src") < s.indexOf("| docker build"))
})
