// Exercise the same icon state and events used by the Appearance page.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'

const ts = createRequire(import.meta.url)('typescript')
const source = readFileSync('src/launcher/choices.ts','utf8')
const exports = {}
const output = ts.transpileModule(source, {
  compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022},
  reportDiagnostics:true,
})
assert.deepEqual(output.diagnostics,[])
runInNewContext(output.outputText,{exports})
let current = 'blue', calls = [], paused, failure = false, updates = 0
const icons = ['blue','gold','classic'].map(name=>({
  name, label:name, src:'data:image/svg+xml;base64,PHN2Zy8+',
}))
async function request(name) {
  calls.push(name)
  if (failure) return ''
  if (paused) await paused
  if (name !== 'query') current = name
  return JSON.stringify({current,icons})
}
const picker = new exports.LauncherIcons(request,()=>updates++)
await picker.refresh()
assert.equal(picker.selected,'blue')
assert.equal(picker.icons.length,3)
await picker.choose('blue')
await picker.choose('arbitrary')
assert.deepEqual(calls,['query'])
await picker.choose('gold')
assert.equal(picker.selected,'gold')
let finish
paused = new Promise(resolve=>finish=resolve)
const pending = picker.choose('classic')
assert(picker.busy)
await picker.choose('blue')
assert.equal(picker.selected,'gold')
finish()
await pending
assert.equal(picker.selected,'classic')
assert.deepEqual(calls,['query','gold','classic'])
failure = true
await picker.choose('gold')
assert(picker.error)
assert.equal(picker.selected,'classic')
assert(!picker.busy)
failure = false
current = 'blue'
await picker.refresh()
assert.equal(picker.selected,'blue')
assert(!picker.error)
const broken = new exports.LauncherIcons(async()=>'{',()=>{})
await broken.refresh()
assert(broken.error)
assert.equal(broken.icons.length,0)
assert(updates>0)
console.log('Settings readback, same selection, invalid input, in-flight clicks, errors and profile refresh OK')
