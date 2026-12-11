import { test } from "node:test"
import assert from "node:assert/strict"
import { parseMeminfo, parseVmStat } from "../../src/core/mem/sysmem.ts"

const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                5000.
Pages active:                            300000.
Pages inactive:                          290000.
Pages speculative:                        10000.
Pages throttled:                              0.
Pages wired down:                        150000.
Pages purgeable:                          40000.
Pages occupied by compressor:             50000.
`

test("macOS: used = active + wired + compressed, not total − free", () => {
  const total = 32 * 1024 ** 3
  const used = parseVmStat(VM_STAT, total)
  assert.equal(used, (300000 + 150000 + 50000) * 16384)
  // total − free would claim ~99.8% used; the Activity Monitor way says ~24%.
  assert.ok((used as number) / total < 0.3)
})

test("Linux: used = MemTotal − MemAvailable", () => {
  const m = parseMeminfo("MemTotal:       16384000 kB\nMemFree:          200000 kB\nMemAvailable:   12000000 kB\n")
  assert.deepEqual(m, { total: 16384000 * 1024, used: (16384000 - 12000000) * 1024 })
})
