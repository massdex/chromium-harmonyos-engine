// Node 24 with --experimental-vm-modules, from the repository root.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { SourceTextModule } from 'node:vm'

const source = readFileSync('src/build/harden.mjs', 'utf8')
const mod = new SourceTextModule(source)
await mod.link(specifier => import(specifier).then(() => new SourceTextModule({
  'node:assert/strict': 'export default null',
  'node:fs': 'export let readFileSync, writeFileSync',
  'node:crypto': 'export let createHash',
  'node:child_process': 'export let execFileSync'
}[specifier])))
assert.deepEqual(Object.keys(mod.namespace), [])
const workflow = readFileSync('.github/workflows/probe.yml','utf8')
assert(workflow.includes(createHash('sha256').update(source).digest('hex') + '  harden.mjs'))
assert(workflow.indexOf('node ../harden.mjs') > workflow.indexOf('touch -d @'))
console.log('# Native build entry\n\nRun harden.mjs once in a clean patched source tree. No public JavaScript exports.')

// Run the actual native edits in memory against a pristine, port-patched tree.
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
assert(process.argv[2], 'Supply the pinned Chromium source directory after applying the port')
const check = execFileSync(process.execPath,[resolve('src/build/harden.mjs'),'--check-native'],
  {cwd:process.argv[2],encoding:'utf8'})
assert.deepEqual(check.trim().split('\n'),[
  'c03f019c8d07ee650abb8e4a8ed9a1909149fc1aa5ec38138c5c9bb356801b67 content/renderer/renderer_main.cc',
  'b3467d1d3a08332665658b169b96173b2504dfb2f07ac4a8aaa29ab22d3b84ad build/config/ohos/config.gni',
  '62baad3bf8f8f1c6621fc181a92a618b3b892251cc730e38322230d82cb36b1f ohos/adapter/multiprocess/child_process_manager.cc',
  '31b78d44b414e470399b8ea8bd24016b151a8dafd036c367a713d1f1e1c0f8a4 sandbox/policy/linux/bpf_renderer_policy_linux.cc'
])
