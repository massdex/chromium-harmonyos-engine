// HarmonyOS host, Node 24 and SDK TypeScript on NODE_PATH.
// Drive the exported dialog as a user would using the Chromium element events.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {installHost} from '../../src/shortcuts/install.mjs'
import {installShortcutEditor} from '../../src/shortcuts/edit.mjs'

const ts=createRequire(import.meta.url)('typescript')
const app={name:'Test app',editOnOpen:false,id:'a'.repeat(32),iconUrl:'chrome://app-icon/'+'a'.repeat(32)+'/64'}
const picture={src:'data:image/png;base64,QUJD',automatic:'transparent'}
const style={side:112,colour:0xfedcba,background:1,original:false,selection:0}
const draft={native:'',style,site:picture,picture}
const discarded=[]
let submitted, count=0, active, pinned='', imported='', permitted=true

const requests={kPinned:0,kEdit:1,kChoose:2,kDiscard:3}
const handler={
  getApps:async()=>({appList:listing}),
  cancelInstallShortcut(){cancelled++},
  async getShortcutPreview(id,request,selection) {
    assert.equal(id,app.id)
    if(request===requests.kDiscard) discarded.push(selection)
    return {preview:[pinned,JSON.stringify(draft),imported,''][request]}
  },
  async createStyledShortcut(id,choice) {
    assert.equal(id,app.id)
    submitted=JSON.parse(JSON.stringify(choice))
    return {scheduled:permitted}
  }
}
const elements=new Map()
const dialog={open:true,close(){active.remove()},cancel(){active.remove()}}
class Element {
  shadowRoot={querySelector(selector){assert.equal(selector,'cr-dialog');return dialog}}
  isConnected=false
  requestUpdate(){}
  disconnectedCallback(){}
  addEventListener(){}
  remove(){this.isConnected=false;this.disconnectedCallback()}
}
const mocks={
  './app_home.mojom-webui.js':{browserProxyFactory:{getInstance:()=>({handler})},ShortcutPreview:requests},
  'chrome://resources/lit/v3_0/lit.rollup.js':{CrLitElement:Element,html:(parts,...values)=>({parts,values})},
  './shortcut_dialog.css.js':{getCss:()=>[]},
  '//resources/cr_elements/cr_button/cr_button.js':{},
  '//resources/cr_elements/cr_dialog/cr_dialog.js':{}
}
function component(file,source=readFileSync('src/shortcuts/'+file,'utf8')) {
  const {outputText,diagnostics}=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
  }})
  assert.equal(diagnostics.length,0)
  const exports={}
  runInNewContext(outputText,{
    exports,require(key){assert(Object.hasOwn(mocks,key),key);return mocks[key]},
    customElements:{define:(name,ctor)=>elements.set(name,ctor)},
    document:{
      querySelector:()=>null,removeEventListener:()=>{},
      createElement(name){const ctor=elements.get(name);assert(ctor,name);return new ctor()},
      body:{appendChild(item){active=item;item.isConnected=true;dialog.open=true}}
    }
  })
  return exports
}

mocks['./shortcut_dialog.html.js']=component('shortcut_dialog.html.ts')
const exports=component('shortcut_dialog.ts')

/** Collect buttons from the actual template, excluding the nested palette. */
function actions() {
  const t=active.render()
  assert(t.parts.join('').includes('<cr-dialog'))
  return t.values.filter((v,i)=>typeof v==='function' && t.parts[i].endsWith('@click="'))
}

async function show() {
  exports.showShortcutDialog(app,()=>count++)
  await new Promise(resolve=>setImmediate(resolve))
  assert(active instanceof elements.get('app-shortcut-dialog'))
  const [choose,reset,cancel,create]=actions()
  return {choose,reset,cancel,create}
}

for(const src of ['','file:///private/icon.png','javascript:alert(1)','data:text/html;base64,SGk=']){
  pinned=src
  assert.equal(await exports.pinnedShortcut(app.id),'')
}
pinned=picture.src
assert.equal(await exports.pinnedShortcut(app.id),picture.src)
let controls=await show()
await controls.create.call(active)
assert.deepEqual(submitted,style)
assert.equal(count,1)
controls=await show()
imported=JSON.stringify({selection:7,picture})
await controls.choose.call(active)
controls.cancel.call(active)
assert.deepEqual(discarded,[7])
assert.equal(count,1)
controls=await show()
await controls.choose.call(active)
controls.reset.call(active)
await controls.create.call(active)
assert.deepEqual(submitted,{background:0,colour:0xffffff,side:128,original:true,selection:0})
assert.equal(count,2)
controls=await show()
imported='invalid'
await controls.choose.call(active)
assert.match(JSON.stringify(active.render()),/PNG, JPEG/)
imported=JSON.stringify({selection:19,picture})
await controls.choose.call(active)
permitted=false
await controls.create.call(active)
assert(active.isConnected)
assert.equal(count,2)
permitted=true
await controls.create.call(active)
assert.deepEqual(submitted,{...style,selection:19})
assert.equal(count,3)

/** Locate an event in the same Lit result a browser displays. */
function events(root, event) {
  if (Array.isArray(root)) return root.flatMap(item=>events(item,event))
  if (!root?.parts) return []
  return root.values.flatMap((v,i)=>
      typeof v==='function' && root.parts[i].endsWith('@'+event+'="') ?
          [v] : events(v,event))
}

controls=await show()
events(active.render(),'change')[2].call(active,{target:{value:'2'}})
const [colour,size]=events(active.render(),'input')
const clicks=events(active.render(),'click')
clicks[1].call(active,{currentTarget:{value:'#202124'}})
assert(JSON.stringify(active.render()).includes('"#202124",true'))
colour.call(active,{target:{value:'12345Z'}})
await controls.create.call(active)
assert.equal(count,3)
assert.match(JSON.stringify(active.render()),/six-digit colour/)
colour.call(active,{target:{value:'12345f'}})
size.call(active,{target:{valueAsNumber:84}})
await controls.create.call(active)
assert.deepEqual(submitted,{...style,side:84,colour:0x12345f,background:2})
assert.equal(count,4)
controls=await show()
const delayed=controls.choose.call(active)
controls.cancel.call(active)
await delayed
assert.equal(discarded.at(-1),19)
assert.equal(count,4)
console.log('Apps dialog restores, imports, cancels, resets, rejects stale requests and refreshes the pinned artwork')

// Load the real Apps entry point from the pinned tree. The install window
// must open exactly the same element without activating an ordinary grid.
const file='chrome/browser/resources/app_home/app_list.ts'
let listSource=readFileSync(process.argv[2]+'/'+file,'utf8')
installShortcutEditor((target,hash,changes)=>{
  if(target===file)for(const [from,to] of changes)listSource=listSource.replace(from,()=>to)
})
for (const module of ['./app_item.js','./app_home_empty_page.js','./app_home_utils.js',
    '//resources/cr_elements/cr_action_menu/cr_action_menu.js',
    '//resources/cr_elements/cr_checkbox/cr_checkbox.js','chrome://resources/js/assert.js',
    './app_list.css.js','./app_list.html.js'])mocks[module]={}
mocks['//resources/lit/v3_0/lit.rollup.js']={CrLitElement:Element}
mocks['./shortcut_dialog.js']=exports
const {AppListElement}=component(file,listSource)
let listing=[app],cancelled=0
async function loadApps() {
  active=undefined
  new AppListElement()
  await new Promise(resolve=>setImmediate(resolve))
}
await loadApps()
assert.equal(active,undefined)
listing=[{...app,editOnOpen:true}]
await loadApps()
assert(active instanceof elements.get('app-shortcut-dialog'),'Direct install missed the Chromium editor')
controls=actions()
await controls[0].call(active)
controls[2].call(active)
assert.equal(cancelled,1)
assert.equal(discarded.at(-1),19)
await loadApps()
submitted=undefined
await actions()[3].call(active)
assert.deepEqual(submitted,style)
assert.equal(cancelled,1)
console.log('Direct install uses the Apps editor, submits one choice and releases cancelled selections')

// Inspect the rendered editor on each entry path, including an install
// before any desktop file exists and an install with an older pin on disk.
function editor() {
  const {parts,values}=active.render()
  assert.equal(parts.join('').split('<cr-dialog ').length,2)
  return values[parts.findIndex(piece=>piece.endsWith('?hide-backdrop="'))]
}

await test('Only the page install fills its own window',async()=>{
  await show()
  assert.equal(editor(),false)
  await loadApps()
  assert.equal(editor(),true)
  const css=readFileSync('src/shortcuts/shortcut_dialog.css','utf8')
  assert.match(css,/cr-dialog\[hide-backdrop\]::part\(dialog\)\s*\{[^}]*height:\s*100vh/)
  assert.match(css,/cr-dialog\[hide-backdrop\]\s*\{[^}]*--cr-dialog-width:\s*100vw/)
})

await test('Install host has no second close bar and matches the shared editor width',()=>{
  const css=readFileSync('src/shortcuts/shortcut_dialog.css','utf8')
  const width=Number(css.match(/--cr-dialog-width: min\((\d+)px/)[1])
  const bounds=installHost.match(/set_dialog_size\(gfx::Size\((\d+), (\d+)\)\)/)
  assert.equal(Number(bounds[1]),width)
  assert(Number(bounds[2])<=width)
  // The pictured Apps dialog is 820 by 699 device pixels at this CSS width.
  const measured=Math.ceil(699*width/820)
  const colourRow=20+2*8+16 // cr-dialog line, swatch input padding and fieldset gap
  assert.equal(Number(bounds[2]),measured+colourRow)
  assert.match(css,/cr-dialog\[hide-backdrop\]::part\(wrapper\)\s*\{[^}]*height:\s*100%/)
  assert.doesNotMatch(css,/::part\(body-container\)/,'Preserve Chromium scrolling')
  assert.match(installHost,/set_show_close_button\(false\)/)
  assert.match(installHost,/set_can_close\(true\)/)
})

await test('Automatic preview uses the pending tile before pinning, and the saved tile in Apps',async()=>{
  const pending='data:image/png;base64,UEFHRQ=='
  const saved='data:image/png;base64,U0FWRUQ='
  listing=[{...app,editOnOpen:true,iconUrl:pending}]
  draft.style={...style,side:128,background:0,original:true}
  for (draft.native of ['',saved]) {
    await loadApps()
    assert.equal(active.view().src,pending)
    events(active.render(),'change')[1].call(active,{target:{value:'1'}})
    assert.equal(active.view().src,picture.src)
    assert.equal(active.view().background,'transparent')
    actions()[1].call(active)
    assert.equal(active.view().src,pending)
    actions()[2].call(active)
  }
  await show()
  assert.equal(active.view().src,saved)
})
