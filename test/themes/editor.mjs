// Node 24, SDK TypeScript on NODE_PATH, pinned port root as argv[2].
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {prepare} from './stage.mjs'
import {patchThemeEditor} from '../../src/themes/editor.mjs'

const ts = createRequire(import.meta.url)('typescript')
const read = path => readFileSync(join(process.argv[2], path), 'utf8')
const panel = 'chrome/browser/resources/side_panel/customize_chrome/appearance'

const styles = readFileSync('src/themes/editor.css', 'utf8')
const pending = prepare(stage => patchThemeEditor(stage, styles))
const directory = 'ui/webui/resources/cr_components/theme_color_picker/'
assert.deepEqual([...pending.keys()].sort(), [panel, directory + 'theme_color_picker',
  directory + 'theme_hue_slider_dialog'].flatMap(name =>
  ['.css', '.html.ts', '.ts'].map(ext => name + ext)))

class Input {
  constructor(value) { this.value = value }
}
class Element {
  open = true
  $ = {chromeColors: {$: {hueSlider: {hide: () => {
    this.open = false
    bindings(this.render(), '@palette-closed')[0].call(this)
  }}}}}
  connectedCallback() {}
  requestUpdate() {}
  willUpdate() {}
  i18n(key) { return key }
}

function load(source, modules = {}) {
  const result = ts.transpileModule(source, {
    compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
    reportDiagnostics: true,
  })
  assert.deepEqual(result.diagnostics, [])
  const exports = {}
  runInNewContext(result.outputText, {
    exports, require: name => modules[name] ?? {}, customElements: {define() {}},
    HTMLInputElement: Input,
  })
  return exports
}

const utils = read('ui/webui/resources/js/color_utils.ts')
assert.equal(createHash('sha256').update(utils).digest('hex'),
    'c771f1cc500b5fe546f58e5c09061cba15b4ac50902d37ca401acbe1c6801dd2')
const lit = {CrLitElement: Element, html: (parts, ...values) => ({parts, values})}
const modules = {
  '//resources/lit/v3_0/lit.rollup.js': lit,
  'chrome://resources/lit/v3_0/lit.rollup.js': lit,
  'chrome://resources/js/color_utils.js': load(utils),
  'chrome://resources/js/load_time_data.js': {loadTimeData: {getBoolean: () => false}},
  'chrome://resources/cr_elements/i18n_mixin_lit.js': {I18nMixinLit: base => base},
}
modules['./appearance.html.js'] = load(pending.get(panel + '.html.ts'), modules)

// Collect live Lit bindings, including callbacks inside repeated row templates.
function bindings(view, attribute) {
  const found = []
  function visit(node) {
    if (Array.isArray(node)) {
      node.forEach(visit)
    } else if (node?.parts) {
      node.values.forEach((value, index) => {
        if (node.parts[index].endsWith(attribute + '="')) found.push(value)
        visit(value)
      })
    }
  }
  visit(view)
  return found
}

const installed = {
  appearanceKey: 'installed', savedPalettes: [],
  thirdPartyThemeInfo: {id: 'extension', name: 'Example'},
  windowPaletteEditable: true, hasWindowPalette: false, followBrowserTheme: true,
  windowPalette: {
    pageSelection: false,
    frame: {value: 0xff010203}, toolbar: {value: 0xfffefdfc}, accent: {value: 0xff000000},
  },
}

function fixture() {
  const writes = []
  const listeners = {}
  const callbackRouter = {}
  for (const name of ['setTheme', 'setThemeEditable', 'attachedTabStateUpdated',
                      'ntpManagedByNameUpdated']) {
    callbackRouter[name] = {addListener(fn) { listeners[name] = fn }}
  }
  const state = {reply: () => ({accepted: true}), refreshes: 0}
  const handler = {
    updateTheme() { state.refreshes++ },
    updateAttachedTabState() {}, updateNtpManagedByName() {},
    setWindowPalette(key, palette) {
      writes.push([key, structuredClone(palette)])
      return state.reply()
    },
    removeWindowPalette(key, palette) {
      writes.push(['remove', key, structuredClone(palette)])
      return state.reply()
    },
    setFollowBrowserTheme(enabled) {
      writes.push([enabled])
      return state.reply()
    },
  }
  const {AppearanceElement} = load(pending.get(panel + '.ts'), {
    ...modules,
    './customize_chrome.mojom-webui.js': {
      NewTabPageType: {kFirstPartyWebUI: 0},
      browserProxyFactory: {getInstance: () => ({callbackRouter, handler})},
    },
  })
  const element = new AppearanceElement()
  element.connectedCallback()
  const send = changes => {
    listeners.setTheme({...installed, ...changes})
    element.willUpdate(new Map([['theme_', null]]))
  }
  send({})
  return {element, send, state, writes, listeners}
}

function editor(element) {
  element.willUpdate(new Map())
  const view = element.render()
  const section = view.values.find(value => value?.parts?.[0].includes('id="windowPalette"'))
  assert(section)
  const [reset, apply] = bindings(section, '@click')
  const toggle = view.values.find(value => value?.parts?.[0].includes('id="appColours"'))
  const [follow] = bindings(toggle, '@change')
  const [choice] = bindings(view, '@palette-choice')
  const click = (handler, action) =>
    handler.call(element, {currentTarget: {dataset: {action}}, preventDefault() {}})
  const parts = bindings(section, 'data-part')
  const fields = bindings(section, 'data-field')
  assert.deepEqual(parts, ['frame', 'toolbar', 'accent'].flatMap(part=>Array(5).fill(part)))
  assert.deepEqual(fields, Array(3).fill(['red', 'green', 'blue']).flat())
  return {
    values: bindings(section, '.value'),
    checked: bindings(toggle, '.checked')[0],
    swatches: bindings(view, '.palette')[0].items,
    choose: (item, remove) => choice.call(element, {detail: {item, remove}}),
    selection: bindings(section, '.checked')[0],
    select(checked) {
      const input = new Input()
      input.checked = checked
      bindings(section, '@change')[0].call(element, {currentTarget: input})
    },
    error: !bindings(section, '?hidden').at(-1),
    disabled: [...bindings(section, '?disabled').slice(-2).reverse(),
      bindings(toggle, '?disabled')[0]],
    input(index, value) {
      const input = new Input(value)
      const part = parts[index]
      const field = ['swatch', 'hex', ...fields.slice(0, 3)][index % 5]
      input.dataset = {part, field}
      bindings(section, '@input')[index].call(element, {currentTarget: input})
    },
    apply: () => click(apply, 'apply'), reset: () => click(reset, 'reset'),
    close: () => element.$.chromeColors.$.hueSlider.hide(),
    follow: () => follow.call(element, {currentTarget: {checked: false}}),
  }
}

test('each new cr-element dependency is imported by its WebUI class', () => {
  const tags = ['cr-button', 'cr-toggle', 'cr-icon-button', 'cr-grid', 'cr-slider']
  for (const [path, html] of pending) {
    if (!path.endsWith('.html.ts')) continue
    const definition = pending.get(path.replace('.html.ts', '.ts'))
    for (const tag of tags) {
      if (!html.includes('<' + tag)) continue
      const file = tag.replaceAll('-', '_')
      const module = '/cr_elements/' + file + '/' + file + '.js'
      assert.ok(definition.split('\n').some(line => line.startsWith("import '") &&
          line.endsWith(module + "';")), path + ' requires ' + tag)
    }
  }
})

test('the existing hue dialog owns precise fields and the native grid owns saved colours', () => {
  const base = 'ui/webui/resources/cr_components/theme_color_picker/'
  const dialog = pending.get(base + 'theme_hue_slider_dialog.html.ts')
  const grid = pending.get(base + 'theme_color_picker.html.ts')
  const view = pending.get(panel + '.html.ts')
  assert.match(view, /<cr-theme-color-picker [^]*?id="windowPalette" slot="palette"[^]*?<\/cr-theme-color-picker>/)
  assert.doesNotMatch(view, /<details|<dialog|<cr-dialog/)
  assert.match(grid, /<cr-grid [^]*?saved-colour[^]*?<cr-theme-color [^]*?remove-swatch[^]*?id="customColor"[^]*?<\/cr-grid>/)
  assert.match(grid, /<cr-theme-hue-slider-dialog[^]*?<slot name="palette"><\/slot>/)
  assert.match(dialog, /<dialog [^]*?<cr-slider [^]*?<slot><\/slot>[^]*?<\/dialog>/)
  assert.match(pending.get(base + 'theme_hue_slider_dialog.css'), /max-block-size: calc\(100dvh/)
})

test('native picker routes the saved swatch, its separate ×, the eyedropper and Escape', () => {
  const item = {frame: {value: 0xff000000}, toolbar: {value: 0xff123456},
    accent: {value: 0xffffffff}, name: 'Colours', remove: 'Delete', active: true}
  const fired = []
  const dialogEvents = []
  class Events {
    add() { dialogEvents.push('listen') }
    removeAll() { dialogEvents.push('clear') }
  }
  const base = {
    ...modules,
    '//resources/cr_elements/i18n_mixin_lit.js': {I18nMixinLit: base => base},
    '//resources/js/event_tracker.js': {EventTracker: Events},
    './theme_color_picker.mojom-webui.js': {browserProxyFactory: {getInstance: () => ({})}},
    './color_utils.js': {EMPTY_COLOR: {}, ColorType: {NONE: 0, CUSTOM: 1, DEFAULT: 2, GREY: 3, CHROME: 4}},
    './theme_color_picker.html.js': load(pending.get(directory + 'theme_color_picker.html.ts'), modules),
    './theme_hue_slider_dialog.html.js': load(pending.get(directory + 'theme_hue_slider_dialog.html.ts'), modules),
  }
  const {ThemeColorPickerElement} = load(pending.get(directory + 'theme_color_picker.ts'), base)
  const {ThemeHueSliderDialogElement} = load(pending.get(directory + 'theme_hue_slider_dialog.ts'), base)
  const picker = new ThemeColorPickerElement()
  const dialog = new ThemeHueSliderDialogElement()
  picker.palette = {items: [item], overridden: true}
  picker.willUpdate(new Map([['palette', null]]))
  picker.$.hueSlider = dialog
  picker.fire = dialog.fire = (name, detail) => fired.push([name, detail?.remove, detail?.item])
  dialog.hasAttribute = name => name === 'expanded'
  dialog.$.dialog = {
    showModal() { dialogEvents.push('show') },
    style: {removeProperty: key => dialogEvents.push(key)},
  }
  const grid = picker.render()
  assert.equal(bindings(grid, '.foregroundColor').at(-2), item.frame)
  assert.equal(bindings(grid, '.backgroundColor').at(-2), item.toolbar)
  assert.equal(bindings(grid, '.baseColor').at(-1), item.accent)
  assert.deepEqual(bindings(grid, '?checked'), [false, false, true, false])
  const [choose, remove, open] = bindings(grid, '@click').slice(-3)
  for (const [click, deleting] of [[choose, false], [remove, true]]) {
    click.call(picker, {currentTarget: {dataset: {index: '0'},
      hasAttribute: key => deleting && key === 'data-remove'}})
  }
  open.call(picker)
  bindings(dialog.render(), '@close')[0].call(dialog)
  assert.deepEqual(dialogEvents, ['show', 'listen', 'left', 'top', 'clear'])
  assert.deepEqual(fired, [['palette-choice', false, item], ['palette-choice', true, item],
    ['palette-closed', undefined, undefined]])
  const violet = {name: 'Violet', seed: {value: 9}, variant: 3}
  const middle = {name: 'Green', seed: {value: 4}, variant: 3}
  picker.colors_ = [middle, violet]
  function checkTick(theme, overridden, items, selected) {
    picker.theme_ = theme
    picker.palette = {items, overridden}
    picker.willUpdate(new Map([['palette', null], ['selectedColor_', null]]))
    const checked = bindings(picker.render(), '?checked')
    assert.deepEqual(checked, checked.map((_, i) => i === selected))
    assert.deepEqual(bindings(picker.render(), 'aria-checked'), checked)
  }
  const saved = [{...item, active: false}]
  const purple = {foregroundColor: {}, seedColor: violet.seed, browserColorVariant: 3}
  checkTick({}, true, [item], 4)
  checkTick({}, false, saved, 0)
  checkTick({...purple, seedColor: middle.seed}, false, saved, 2)
  checkTick(purple, true, [item], 4)
  checkTick(purple, false, [], 3)
  // Upgrade from .23 with an orphaned override, then reselect Violet.
  checkTick(purple, true, [], 4)
  checkTick(purple, false, [], 3)
  checkTick({}, false, [], 0)
  checkTick({isGreyBaseline: true}, false, [], 1)
  picker.colors_ = []
  picker.palette = null
  assert.equal(bindings(picker.render(), '@click').length, 3)
})

test('app theme row and delete button share the native card and corner insets', () => {
  const panelCss = pending.get(panel + '.css')
  const pickerCss = pending.get(directory + 'theme_color_picker.css')
  const row = panelCss.match(/#appColours\s*\{([^}]+)\}/)?.[1] ?? ''
  assert.match(row, /padding-inline: var\(--sp-card-inline-padding\);/)
  assert.match(row, /overflow-wrap: anywhere;/)
  assert.match(panelCss, /\.paletteFollow cr-toggle\s*\{[^}]*flex-shrink: 0;/)
  const button = pickerCss.match(/\.remove-swatch\s*\{([^}]+)\}/)?.[1] ?? ''
  assert.match(button, /margin: 0;/)
  assert.match(button, /inset-inline-start: 0;/)
  assert.match(button, /inset-block-start: 0;/)
})

test('window colours use class handlers, reactive state and a declarative template', () => {
  const template = pending.get(panel + '.html.ts')
  const source = pending.get(panel + '.ts')
  assert.doesNotMatch(template, /@[-\w]+="\$\{[^}]*=>|^\s*(?:const|let|if)\b/m)
  const controls = template.slice(template.indexOf('id="windowPalette"'),
      template.indexOf('</cr-theme-color-picker>'))
  const listeners = [...controls.matchAll(/@(\w+)="\$\{this\.(\w+)\}"/g)]
  assert(listeners.length > 0)
  for (const [, event, name] of listeners) {
    const suffix = event[0].toUpperCase() + event.slice(1) + '_'
    assert(name.startsWith('on') && name.endsWith(suffix), name + ' must match @' + event)
  }
  for (const property of ['paletteSaving_', 'paletteError_', 'paletteState_']) {
    assert(source.includes(property + ': {type:'))
    assert(source.includes('protected accessor ' + property + ':'))
  }
  for (const action of ['apply', 'reset']) assert(template.includes('data-action="' + action + '"'))
  assert.match(template, /id="appColours"[^]*<cr-toggle[^]*@change="\${this.onFollowAppsChange_}"/)
  for (const field of ['hex', 'swatch']) assert(template.includes('data-field="' + field + '"'))
})

test('installed theme keeps presets and supports three independent precise colours', async () => {
  const {element, send, writes} = fixture()
  const view = element.render()
  const swatches = view.parts.findIndex(part => part.includes('id="chromeColors"'))
  assert.equal(view.values[swatches], false)
  const ui = editor(element)
  assert.deepEqual(ui.values.slice(0, 5), ['#010203', '#010203', '1', '2', '3'])
  assert.deepEqual(ui.disabled, [true, true, false])
  await ui.apply()
  await ui.reset()
  ui.input(0, '#002aff')
  ui.input(6, 'ABCdEf')
  ui.input(12, '255')
  ui.input(13, '007')
  ui.input(14, '8')
  send({followBrowserTheme: false})
  assert.deepEqual(editor(element).values, [
    '#002aff', '#002aff', '0', '42', '255',
    '#abcdef', 'ABCdEf', '171', '205', '239',
    '#ff0708', '#ff0708', '255', '007', '8',
  ])
  assert.deepEqual(writes, [])
  const saving = ui.apply()
  assert.deepEqual(editor(element).disabled, [true, true, true])
  await ui.apply()
  await saving
  assert.deepEqual(writes, [['installed', {
    pageSelection: false,
    frame: {value: 0xff002aff}, toolbar: {value: 0xffabcdef}, accent: {value: 0xffff0708},
  }]])
  send({windowPalette: writes[0][1], hasWindowPalette: true})
  assert.equal(editor(element).values[10], '#ff0708')
  await editor(element).reset()
  assert.deepEqual(writes[1], ['installed', null])
  send({})
  assert.equal(editor(element).values[10], '#000000')
})

test('page selection requires an explicit Apply and follows the active theme', async () => {
  const {element, send, writes} = fixture()
  const ui = editor(element)
  assert.equal(ui.selection, false)
  ui.select(true)
  assert.equal(editor(element).selection, true)
  ui.close()
  assert.equal(editor(element).selection, false)
  ui.select(true)
  send({appearanceKey: 'other'})
  assert.equal(editor(element).selection, false)
  assert.deepEqual(writes, [])
  send({})
  ui.select(true)
  await ui.apply()
  assert.deepEqual(writes, [['installed', {...installed.windowPalette, pageSelection: true}]])
  send({windowPalette: writes[0][1], hasWindowPalette: true})
  assert.equal(editor(element).selection, true)
  ui.select(false)
  await ui.apply()
  assert.equal(writes[1][1].pageSelection, false)
  send({})
  assert.equal(editor(element).selection, false)
})

test('black and white apply, deletion, and recovery of a legacy detached override', async () => {
  const {element, send, writes} = fixture()
  const black = {value: 0xff000000}
  const dark = {frame: black, toolbar: black, accent: {value: 0xffffffff}, pageSelection: false}
  const highlighted = {...dark, pageSelection: true}
  send({savedPalettes: [dark], windowPalette: {...installed.windowPalette, pageSelection: true}})
  const ui = editor(element)
  assert.equal(ui.swatches.length, 1)
  assert.equal(ui.swatches[0].active, false)
  assert.match(ui.swatches[0].name, /#000000, #000000, #ffffff/)
  await ui.choose(ui.swatches[0], false)
  send({savedPalettes: [dark], hasWindowPalette: true, windowPalette: highlighted})
  const after = editor(element)
  assert.equal(after.swatches[0].active, true)
  assert.equal(after.disabled[0], true)
  await after.choose(after.swatches[0], true)
  assert.deepEqual(writes, [['installed', highlighted], ['remove', 'installed', highlighted]])
  send({savedPalettes: [], hasWindowPalette: false})
  assert.equal(editor(element).disabled[0], true)
  assert.equal(editor(element).values[0], '#010203')
  send({savedPalettes: [], hasWindowPalette: true, windowPalette: highlighted})
  assert.equal(editor(element).disabled[0], false)
  assert.equal(editor(element).swatches.length, 0)
  assert.equal(editor(element).values[0], '#000000')
})

test('invalid input blocks Apply, preserves preview and cancels without writes', async () => {
  const {element, writes} = fixture()
  const ui = editor(element)
  ui.input(0, '#ffffff')
  for (const bad of ['', '256', '-1', '1.5', '1e2', '0x1', ' 1']) {
    ui.input(2, bad)
    assert.equal(editor(element).values[0], '#ffffff')
    assert.equal(editor(element).disabled[0], true)
    await ui.apply()
  }
  ui.input(2, '0')
  assert.equal(editor(element).values[0], '#00ffff')
  for (const bad of ['#fff', '#ff00ff00', 'gg0000', '#12345', '']) {
    ui.input(1, bad)
    assert.equal(editor(element).disabled[0], true)
    await ui.apply()
  }
  ui.close()
  assert.equal(element.open, false)
  assert.equal(editor(element).values[0], '#010203')
  assert.deepEqual(writes, [])
})

test('web app preference is independent and follows authoritative updates', async () => {
  const {element, send, state, writes, listeners} = fixture()
  const ui = editor(element)
  ui.input(1, '#123456')
  listeners.setThemeEditable(true)
  state.reply = () => Promise.reject(new Error('disconnected'))
  await ui.follow()
  assert.equal(editor(element).error, true)
  assert.equal(editor(element).checked, true)
  state.reply = () => ({accepted: true})
  await ui.follow()
  send({followBrowserTheme: false})
  assert.equal(editor(element).error, false)
  assert.equal(editor(element).checked, false)
  assert.equal(editor(element).values[1], '#123456')
  assert.deepEqual(writes, [[false], [false]])
})

test('theme switch during Apply rejects stale edits and revocation blocks writes', async () => {
  const {element, send, state, writes} = fixture()
  const ui = editor(element)
  ui.input(11, 'aa0000')
  let respond
  state.reply = () => new Promise(resolve => { respond = resolve })
  const saving = ui.apply()
  send({appearanceKey: 'another', thirdPartyThemeInfo: null})
  respond({accepted: false})
  await saving
  assert.equal(editor(element).error, true)
  assert.equal(state.refreshes, 2)
  assert.equal(editor(element).values[11], '#000000')
  assert.equal(editor(element).disabled[0], true)
  send({windowPaletteEditable: false})
  assert.deepEqual(bindings(element.render(), '@input'), [])
  ui.input(1, '#abcdef')
  await ui.apply()
  await ui.reset()
  await ui.follow()
  assert.equal(writes.length, 1)
})

test('a stale palette cannot obscure the refreshed colours of the same theme', async () => {
  const {element, send, state, writes} = fixture()
  const ui = editor(element)
  ui.input(1, '#456789')
  state.reply = () => ({accepted: false})
  await ui.apply()
  send({windowPalette: {...installed.windowPalette, frame: {value: 0xff3399ee}}})
  assert.equal(editor(element).values[1], '#3399ee')
  assert.equal(editor(element).error, true)
  assert.equal(editor(element).disabled[0], true)
  assert.equal(writes.length, 1)
})
