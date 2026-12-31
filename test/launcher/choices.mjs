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
runInNewContext(output.outputText, {exports, atob, btoa})
const icons = [
  {name:'blue', label:'Blue', code:'00000'},
  {name:'gold', label:'Gold', code:'11111'},
  {name:'classic', label:'Classic', code:'02222'},
]
const colours = [
  ['FFFFFF','111111'], ['000001','000002','000003'], ['000004','000005','000006'],
  ['000007','000008','000009'], ['00000A','00000B','00000C'],
]
const template = 'data:image/svg+xml;base64,' +
    btoa('<svg>' + '<path fill="#FFFFFF"/>'.repeat(5) + '</svg>')
const metadata = {icons, colours, template}
const calls = []
let current = 'blue', paused, failure = false, cancel = false, updates = 0
async function request(name) {
  calls.push(name)
  if (failure) return ''
  if (paused) await paused
  if (name !== 'query' && !cancel) current = name
  return JSON.stringify({current, ...metadata})
}
const picker = new exports.LauncherIcons(request, () => updates++)
await picker.refresh()
assert.equal(picker.selected, 'blue')
assert.equal(picker.icons.length, 3)
assert.deepEqual(Array.from(picker.parts, p => p.options.length), [2,3,3,3,3])
assert.equal(picker.parts[0].options[0].label, 'Blue / Classic #FFFFFF')
assert.equal(picker.preview, picker.icons[0].src)
picker.choose('blue')
picker.choose('arbitrary')
picker.mix(0, 2)
picker.mix(5, 1)
await picker.apply()
assert.deepEqual(calls, ['query'])
picker.choose('gold')
assert(picker.pending)
assert.equal(picker.selected, 'blue')
assert.equal(picker.preview, picker.icons[1].src)
assert.deepEqual(calls, ['query'])
await picker.apply()
assert.equal(picker.selected, 'gold')
assert(!picker.pending)
const decision = Promise.withResolvers()
paused = decision.promise
picker.choose('classic')
const pending = picker.apply()
assert(picker.busy)
picker.choose('blue')
picker.mix(0, 1)
await picker.apply()
assert.equal(picker.draft, '02222')
assert.equal(picker.selected, 'gold')
decision.resolve()
await pending
paused = undefined
assert.equal(picker.selected, 'classic')
assert.deepEqual(calls, ['query','gold','classic'])

// Edit each part without crossing the bridge, then apply the preview once.
for (const [part, digit] of [1,0,1,2,0].entries()) picker.mix(part, digit)
assert.equal(picker.draft, '10120')
const svg = atob(picker.preview.split(',')[1])
assert.deepEqual(svg.match(/#[A-F0-9]{6}/g),
    ['#111111','#000001','#000005','#000009','#00000A'])
assert.equal(calls.length, 3)
await picker.refresh()
assert.equal(picker.draft, '10120')
await picker.apply()
assert.equal(calls.at(-1), 'mix_10120')
assert.equal(picker.selected, 'mix_10120')
assert(!picker.pending)
const reopened = new exports.LauncherIcons(request, () => {})
await reopened.refresh()
assert.equal(reopened.preview, picker.preview)
for (const part of picker.parts) picker.mix(part.index, 0)
await picker.apply()
assert.equal(calls.at(-1), 'blue')
assert.equal(picker.selected, 'blue')

failure = true
picker.choose('gold')
await picker.apply()
assert(picker.error)
assert.equal(picker.selected, 'blue')
assert(!picker.busy)
const failedCalls = calls.length
await picker.apply()
assert.equal(calls.length, failedCalls)
failure = false
await picker.refresh()
assert(!picker.error)
assert(!picker.pending)
assert(updates > 0)
for (const response of [
  '{',
  ...['absent','mix_00000','mix_10002x','mix_20000','mix_ 1111'].map(
      current => JSON.stringify({current, ...metadata})),
  ...[
    {template:'https://example.invalid/bad.svg'},
    {template:'data:image/svg+xml;base64,' + btoa('<svg/>')},
    {icons:icons.slice(0, 2)},
    {colours:colours.slice(1)},
    {colours:[['FFFFFF','ZZZZZZ'], ...colours.slice(1)]},
  ].map(change => JSON.stringify({current:'blue', ...metadata, ...change})),
]) {
  const invalid = new exports.LauncherIcons(async () => response, () => {})
  await invalid.refresh()
  assert(invalid.error)
  assert.equal(invalid.icons.length, 0)
}
cancel = true
picker.mix(1, 2)
await picker.apply()
assert.equal(picker.selected, 'blue')
assert.equal(picker.preview, picker.icons[0].src)
assert(!picker.error)
assert(picker.unchanged)
assert(!picker.pending)
cancel = false
picker.choose('classic')
await picker.apply()
assert(!picker.unchanged)
assert.equal(picker.selected, 'classic')
const surface = new EventTarget()
await picker.connect(surface)
picker.mix(0, 1)
current = 'gold'
const before = calls.length
surface.dispatchEvent(new Event('blur'))
surface.dispatchEvent(new Event('visibilitychange'))
assert.equal(calls.length,before)
surface.dispatchEvent(new Event('focus'))
await new Promise(resolve=>setImmediate(resolve))
assert.equal(picker.selected,'gold')
assert.equal(picker.draft,'11111')
assert.equal(calls.length,before+1)
picker.disconnect(surface)
surface.dispatchEvent(new Event('focus'))
assert.equal(calls.length,before+1)
console.log('Settings readback, validation, cancellation, click suppression and window focus lifecycle OK')
