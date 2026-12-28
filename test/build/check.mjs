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
