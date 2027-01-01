// Linux or HarmonyOS, Node 22+. Pass the pristine pinned port root as argv[2].
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'

/** Apply theme contributions with the same pin and uniqueness checks as the build. */
export function prepare(...patches) {
  const harden = readFileSync('src/build/harden.mjs', 'utf8')
  const staging = harden.match(/^const sha = bytes[^]*?^function stage\([^]*?^}/m)
  assert(staging, 'Expected the harden.mjs stage definition')
  const read = path => readFileSync(join(process.argv[2], path), 'utf8')
  const {stage, pending} = runInNewContext(staging[0] + '\n;({stage, pending})',
      {assert, createHash, readFileSync: read})
  for (const patch of patches) patch(stage)
  return pending
}

/** Exercise emitted C++ decisions as static assertions without a host executable. */
export function compile(input) {
  const sdk = process.env.HMOS_CLT_HOME
  const native = sdk && sdk + '/sdk/default/openharmony/native'
  const compiler = native ? native + '/llvm/bin/clang++' : 'clang++'
  const target = native ? ['--target=aarch64-linux-ohos', '--sysroot=' + native + '/sysroot'] : []
  execFileSync(compiler, [...target, '-std=c++20', '-x', 'c++', '-fsyntax-only', '-'], {input})
}
