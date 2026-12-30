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
  if (name !== 'query' && !cancel) current = name
  return JSON.stringify({current,icons})
}
let cancel = false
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
for (const response of [
  {current:'absent',icons},
  {current:'blue',icons:[{...icons[0],src:'https://example.invalid/bad.svg'}]},
]) {
  const invalid=new exports.LauncherIcons(async()=>JSON.stringify(response),()=>{})
  await invalid.refresh()
  assert(invalid.error)
  assert.equal(invalid.icons.length,0)
}
cancel=true
await picker.choose('classic')
assert.equal(picker.selected,'blue')
assert(!picker.error)
assert(picker.unchanged)
cancel=false
await picker.choose('classic')
assert(!picker.unchanged)
assert.equal(picker.selected,'classic')
const surface = new EventTarget()
await picker.connect(surface)
current = 'gold'
const before = calls.length
surface.dispatchEvent(new Event('blur'))
surface.dispatchEvent(new Event('visibilitychange'))
assert.equal(calls.length,before)
surface.dispatchEvent(new Event('focus'))
await new Promise(resolve=>setImmediate(resolve))
assert.equal(picker.selected,'gold')
assert.equal(calls.length,before+1)
picker.disconnect(surface)
surface.dispatchEvent(new Event('focus'))
assert.equal(calls.length,before+1)
console.log('Settings readback, validation, cancellation, click suppression and window focus lifecycle OK')
