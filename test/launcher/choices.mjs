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
  'null',
  ...['absent','mix_00000','mix_10002x','mix_20000','mix_ 1111'].map(
      current => JSON.stringify({current, ...metadata})),
  ...[
    {template:'https://example.invalid/bad.svg'},
    {template:'data:image/svg+xml;base64,' + btoa('<svg/>')},
    {template:null},
    {current:null},
    {icons:null},
    {icons:{...icons, length:icons.length}},
    {icons:[]},
    {icons:[...icons, null]},
    {icons:icons.slice(0, 2)},
    {icons:[...icons, {...icons[0], name:'duplicate'}]},
    {icons:[...icons, {...icons[0], code:'01111'}]},
    ...['query','mix_01111',''].map(name => ({icons:[{...icons[0], name}, ...icons.slice(1)], current:'gold'})),
    ...['', '   ', null].map(label => ({icons:[{...icons[0], label}, ...icons.slice(1)]})),
    ...['0000','000000','0000x','20000','00003',0,null].map(code =>
      ({icons:[...icons, {name:'extra', label:'Extra', code}]})),
    // All codes are distinct and in range, but the second ring colour has no label.
    {icons:[icons[0], {...icons[1], code:'01111'}, icons[2]]},
    {colours:null},
    {colours:{...colours, length:colours.length}},
    {colours:colours.slice(1)},
    ...[null, [], ['FFFFFF','FFFFFF'], ['FFFFFF',111111],
      Array.from({length:11}, (_, i) => String(100000 + i))].map(row =>
      ({colours:[row, ...colours.slice(1)]})),
    {colours:[['FFFFFF','ZZZZZZ'], ...colours.slice(1)]},
  ].map(change => JSON.stringify({current:'blue', ...metadata, ...change})),
]) {
  const invalid = new exports.LauncherIcons(async () => response, () => {})
  await invalid.refresh()
  assert(invalid.error)
  assert.equal(invalid.icons.length, 0)
  assert.equal(invalid.parts.length, 0)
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

// Every original combination must still round-trip under its canonical name.
const names = new Set()
const codes = colours.reduce((prefixes, row) =>
  prefixes.flatMap(prefix => row.map((_, digit) => prefix + digit)), [''])
for (const code of codes) {
  for (const [part, digit] of [...code].entries()) picker.mix(part, Number(digit))
  await picker.apply()
  const name = icons.find(icon => icon.code === code)?.name ?? 'mix_' + code
  assert.equal(picker.selected, name)
  assert.equal(picker.draft, code)
  assert(!picker.error)
  names.add(picker.selected)
}
assert.equal(names.size, 162)

// The ring can use every decimal digit and other parts can share colours.
const ring = Array.from({length:10}, (_, i) => String(100000 + i))
const presets = Array.from('abcdefghij', (name, i) => ({
  name, label:name.toUpperCase(), code:i + '0' + (i % 2) + '00',
}))
let palette = {
  icons:presets, template,
  colours:[ring, ['AAAAAA'], ['BBBBBB','CCCCCC'], ['DDDDDD'], ['EEEEEE']],
}
let selected = 'j'
const alternate = new exports.LauncherIcons(async name => {
  if (name !== 'query') selected = name
  return JSON.stringify({...palette, current:selected})
}, () => {})
await alternate.refresh()
assert(!alternate.error)
assert.equal(alternate.draft, '90100')
assert.equal(alternate.parts[0].options[9].label, 'J #100009')
assert.equal(alternate.parts[2].options[0].label, 'A / C / E / G / I #BBBBBB')
alternate.mix(0, 10)
assert.equal(alternate.draft, '90100')
alternate.mix(2, 0)
await alternate.apply()
assert.equal(alternate.selected, 'mix_90000')
alternate.mix(0, 0)
await alternate.apply()
assert.equal(alternate.selected, 'a')
alternate.mix(0, 9)
palette = {...palette, icons:presets.slice(0, 2),
  colours:[ring.slice(0, 2), ...palette.colours.slice(1)]}
await alternate.refresh()
assert(!alternate.error)
assert.equal(alternate.draft, '00000')
assert.equal(alternate.preview, alternate.icons[0].src)
console.log('Settings readback, validation, cancellation, click suppression and window focus lifecycle OK')
