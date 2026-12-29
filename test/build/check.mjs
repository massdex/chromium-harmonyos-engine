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
  '31b78d44b414e470399b8ea8bd24016b151a8dafd036c367a713d1f1e1c0f8a4 sandbox/policy/linux/bpf_renderer_policy_linux.cc',
  '411c971a0f70f77e911e85216f220fdb4b9bb3c8bb6f71e756b3c794839be8ee base/process/process_iterator.h',
  '26283907af5046a3f4396073bd9187f5d531618f461200a785d75e3cbfc64464 base/memory/available_memory_monitor.h',
  '47209fb6c3d64173fc84d83b9d48adf8ff028cefc0367b8948e564e8b3f65408 net/cert/internal/trust_store_ohos.cc',
  '472cff60b6fdf2adc91adcd9dafde53adffc33111001343b1d27fb8f9f0b8668 services/preferences/tracked/pref_hash_filter.cc',
  'de4029af9949f0ba2aaff03cdc0a964c078dd998c974a4892bd4ae8a91995dc5 components/variations/proto/study.proto',
  '6d80d210385af593700d8ae02cbc2af8c0a83d899ad471f6c32061184b99e841 chrome/browser/resources/webui_toolbar/location_bar.ts',
  '159bdb160556ad9b5306d2962045a32ec6eba680cbb60b2cfd791915a36cae12 chrome/browser/ui/views/location_bar/webui_location_bar.cc'
])
