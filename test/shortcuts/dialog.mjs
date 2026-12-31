// HarmonyOS host, Node 24 and SDK TypeScript on NODE_PATH.
// Drive the exported dialog as a user would using the Chromium element events.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {checkSettings} from './settings.mjs'
import {shortcutHost} from '../../src/shortcuts/install.mjs'
import {installShortcutEditor} from '../../src/shortcuts/edit.mjs'

const ts=createRequire(import.meta.url)('typescript')
const operation={kCreate:0,kSave:1,kReplace:2}
const launch={kGrid:0,kInstall:1,kSettings:2}
const app={name:'Test app',shortcutLaunch:launch.kGrid,id:'a'.repeat(32),iconUrl:'chrome://app-icon/'+'a'.repeat(32)+'/64'}
const picture={src:'data:image/png;base64,QUJD',automatic:'transparent'}
const style={side:112,colour:0xfedcba,background:1,original:false,selection:0}
const draft={native:'',style,site:picture,picture}
const discarded=[]
let request
let submitted, count=0, active, pinned='', imported='', permitted=true

const requests={kPinned:0,kEdit:1,kChoose:2,kDiscard:3}
const handler={
  getApps:async()=>({appList:listing}),
  closeShortcutDialog(){cancelled++},
  async getShortcutPreview(id,request,selection) {
    assert.equal(id,app.id)
    if(request===requests.kDiscard) discarded.push(selection)
    return {preview:[pinned,JSON.stringify(draft),imported,''][request]}
  },
  async createStyledShortcut(id,choice,name,action) {
    request={name,action}
    assert.equal(id,app.id)
    submitted=JSON.parse(JSON.stringify(choice))
    return {scheduled:permitted}
  }
}
const broadcasts=[]
class Channel {
  addEventListener(){}
  removeEventListener(){}
  postMessage(id){broadcasts.push(id)}
}
const elements=new Map()
const dialog={open:true,close(){active.remove()},cancel(){active.remove()}}
class Element {
  shadowRoot={querySelector(selector){
    if (selector==='#back') return {focus(){active.focused='back'}}
    assert.equal(selector,'cr-dialog')
    return dialog
  }}
  isConnected=false
  requestUpdate(){}
  updated(){}
  connectedCallback(){}
  disconnectedCallback(){}
  addEventListener(){}
  remove(){this.isConnected=false;this.disconnectedCallback()}
}
const mocks={
  './app_home.mojom-webui.js':{browserProxyFactory:{getInstance:()=>({handler})},ShortcutPreview:requests,ShortcutLaunch:launch,ShortcutAction:operation},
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
    exports,URL,BroadcastChannel:Channel,require(key){assert(Object.hasOwn(mocks,key),key);return mocks[key]},
    customElements:{define:(name,ctor)=>elements.set(name,ctor)},
    window:{},document:{
      URL:'chrome://app-settings/'+app.id,
      querySelector:()=>null,removeEventListener:()=>{},
      createElement(name){const ctor=elements.get(name);assert(ctor,name);return new ctor()},
      body:{appendChild(item){active=item;item.isConnected=true;dialog.open=true}}
    }
  })
  return exports
}

mocks['./shortcut_appearance.js']=component('shortcut_appearance.ts')
mocks['./shortcut_dialog.html.js']=component('shortcut_dialog.html.ts')
const exports=component('shortcut_dialog.ts')

/** Collect buttons from the actual template, excluding the nested palette. */
function actions() {
  const t=active.render()
  assert(t.parts.join('').includes('<cr-dialog'))
  return t.values.filter((v,i)=>typeof v==='function' && t.parts[i].endsWith('@click="'))
}

async function show(edit=false) {
  exports.showShortcutDialog(app,()=>count++,edit)
  await new Promise(resolve=>setImmediate(resolve))
  assert(active instanceof elements.get('app-shortcut-dialog'))
  const [choose,reset,cancel,create]=actions()
  return {choose,reset,cancel,create}
}

for(const src of ['','file:///private/icon.png','javascript:alert(1)','data:text/html;base64,SGk=']){
  pinned=src
  assert.equal(await exports.pinnedShortcut(app.id),undefined)
}
pinned=JSON.stringify({name:'Inbox',icon:picture.src})
assert.equal((await exports.pinnedShortcut(app.id)).icon,picture.src)
assert.equal((await exports.pinnedShortcut(app.id)).name,'Inbox')
let controls=await show()
await controls.create.call(active)
assert.deepEqual(submitted,style)
assert.deepEqual(request,{name:app.name,action:operation.kCreate})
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
const [,colour,size]=events(active.render(),'input')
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

// Edit keeps the app installed and never replaces a desktop pin by default.
{
  draft.name='Old inbox'
  draft.canReplace=true
  const edit=await show(true)
  assert.equal(active.view().name,'Old inbox')
  const type=events(active.render(),'input')[0]
  const save=value=>{type.call(active,{target:{value}});return edit.create.call(active)}
  const prior=count
  for(const invalid of ['  ','x'.repeat(256),'a\nname','x\u202Eapp']){
    await save(invalid)
    assert.equal(count,prior)
    assert(active.isConnected)
  }
  await save('  收件箱 📬  ')
  assert.equal(active.view().title,'Update desktop shortcut too?')
  assert.equal(active.focused,'back')
  assert.equal(count,prior)
  assert(active.isConnected)
  const choices=()=>events(active.render(),'click').slice(-3)
  const [back,,local]=choices()
  await back.call(active)
  assert(!active.view().confirming)
  assert.equal(active.view().name,'  收件箱 📬  ')
  await active.onReplaceClick()
  assert.equal(prior,count)
  await edit.create.call(active)
  await edit.create.call(active) // Repeated Save cannot select the desktop action.
  assert.equal(prior,count)
  await local.call(active)
  assert.deepEqual(request,{name:'收件箱 📬',action:operation.kSave})
  assert.equal(count,prior+1)
  const next=await show(true)
  assert(!active.view().confirming)
  await next.reset.call(active)
  assert.equal(active.view().name,app.name)
  await next.create.call(active)
  const [,replace]=choices()
  permitted=false
  await replace.call(active)
  assert(active.isConnected)
  assert.equal(count,prior+1)
  assert.match(JSON.stringify(active.render()),/Could not save/)
  permitted=true
  await Promise.all([replace.call(active),replace.call(active)])
  assert.deepEqual(request,{name:app.name,action:operation.kReplace})
  assert.equal(count,prior+2)
  const cancel=await show(true)
  await cancel.choose.call(active)
  await cancel.create.call(active)
  active.onCancelClick()
  assert.equal(discarded.at(-1),19)
  assert.equal(count,prior+2)
  draft.canReplace=false
  const localOnly=await show(true)
  assert.match(JSON.stringify(active.render()),/No desktop shortcut could be verified/)
  await localOnly.create.call(active)
  assert.deepEqual(request,{name:'Old inbox',action:operation.kSave})
  assert.equal(count,prior+3)
  delete draft.name
  delete draft.canReplace
}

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
mocks['./shortcut_dialog.js']=exports
// Execute the installed grid component with the generated Chromium template.
const gridFiles=new Map()
installShortcutEditor((path,hash,changes)=>{
  if (!path.includes('/app_home/app_item.')) return
  let source=readFileSync(process.argv[2]+'/'+path,'utf8')
  for(const [from,to] of changes) source=source.replace(from,()=>to)
  gridFiles.set(path.split('/').pop(),source)
})
Object.assign(mocks['./app_home.mojom-webui.js'],{
  AppType:{kWebApp:0,kDeprecatedChromeApp:2,kIsolatedWebApp:1},
  RunOnOsLoginMode:{kWindowed:1}
})
mocks['./user_display_mode.mojom-webui.js']={}
mocks['//resources/lit/v3_0/lit.rollup.js']=mocks['chrome://resources/lit/v3_0/lit.rollup.js']
mocks['./app_item.css.js']={getCss:()=>[]}
mocks['./app_item.html.js']=component('app_item.html.ts',gridFiles.get('app_item.html.ts'))
mocks['./app_home_utils.js']={recordUserAction(){},AppHomeUserAction:{CREATE_SHORTCUT:1}}
const {AppItemElement}=component('app_item.ts',gridFiles.get('app_item.ts'))
const item=new AppItemElement()
item.$={menu:{open:false}}
item.isConnected=true
item.appInfo={...app,canEditShortcut:true,isLocallyInstalled:true,
  startUrl:'https://mail.example/path?do-not-display',appType:0}
const repaint=async()=>{
  item.updated(new Map([['appInfo',true]]))
  await new Promise(resolve=>setImmediate(resolve))
}
pinned=JSON.stringify({name:'My inbox',icon:picture.src})
await repaint()
assert.equal(item.ariaLabel,'My inbox')
const tile=item.render()
assert.equal(tile.values.filter(v=>v==='My inbox').length,3)
assert(tile.values.includes(picture.src))
const editIndex=tile.parts.findIndex(chunk=>chunk.includes('id="editApp"'))
assert(editIndex>=0)
assert.equal(tile.values[editIndex+1],false)
assert.equal(tile.values[editIndex+2],'Edit')
tile.values[editIndex].call(item)
await new Promise(resolve=>setImmediate(resolve))
assert.equal(active.view().button,'Save')
assert.equal(active.view().origin,'https://mail.example')
assert(!active.view().canReplace)
active.onCancelClick()
item.onCreateShortcutItemClick_()
await new Promise(resolve=>setImmediate(resolve))
assert.equal(active.view().button,'Create')
assert(!active.view().editing)
active.onCancelClick()
item.appInfo={...item.appInfo,canEditShortcut:false}
await repaint()
assert(item.render().values[editIndex+1])
assert(!item.render().values.includes('My inbox'))
assert(!item.render().values.includes(picture.src))
console.log('Apps grid, accessible label, original origin, Edit, Create shortcut and restricted tiles OK')


const {AppListElement}=component(file,listSource)
let listing=[app],cancelled=0
async function loadApps() {
  active=undefined
  new AppListElement()
  await new Promise(resolve=>setImmediate(resolve))
}
await loadApps()
assert.equal(active,undefined)
listing=[{...app,shortcutLaunch:launch.kInstall}]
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

await test('Only a browser-hosted editor fills its own window',async()=>{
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
  const bounds=shortcutHost.match(/set_dialog_size\(gfx::Size\((\d+), (\d+)\)\)/)
  assert.equal(Number(bounds[1]),width)
  assert.doesNotMatch(shortcutHost,/size\.Enlarge/, 'Both hosts need the name and origin rows')
  // The pictured Apps dialog is 820 by 699 device pixels at this CSS width.
  const measured=Math.ceil(699*width/820)
  const colourRow=20+2*8+16 // cr-dialog line, swatch input padding and fieldset gap
  const nameRows=2*(20+6) // Label and site origin plus both gaps.
  assert.equal(Number(bounds[2]),measured+colourRow+nameRows)
  assert.match(css,/cr-dialog\[hide-backdrop\]::part\(wrapper\)\s*\{[^}]*height:\s*100%/)
  assert.doesNotMatch(css,/::part\(body-container\)/,'Preserve Chromium scrolling')
  assert.match(shortcutHost,/set_show_close_button\(false\)/)
  assert.match(shortcutHost,/set_can_close\(true\)/)
})

await test('Automatic preview uses the pending tile before pinning, and the saved tile in Apps',async()=>{
  const pending='data:image/png;base64,UEFHRQ=='
  const saved='data:image/png;base64,U0FWRUQ='
  listing=[{...app,shortcutLaunch:launch.kInstall,iconUrl:pending}]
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

await test('App settings shares the editor, displays saved artwork and closes on cancel or save',async()=>{
  const closed=cancelled
  listing=[{...app,shortcutLaunch:launch.kSettings,iconUrl:'data:image/png;base64,QUJD'}]
  await loadApps()
  assert(editor())
  assert.equal(active.view().title,'Edit')
  assert.equal(active.view().button,'Save')
  assert.equal(active.view().src,draft.native)
  active.onCancelClick()
  assert.equal(cancelled,closed+1)
  draft.canReplace=true
  await loadApps()
  events(active.render(),'input')[0].call(active,{target:{value:'Work'}})
  await actions()[3].call(active)
  assert(active.view().confirming)
  await events(active.render(),'click').at(-2).call(active)
  assert.deepEqual(request,{name:'Work',action:operation.kReplace})
  assert.equal(cancelled,closed+2)
  assert.deepEqual(broadcasts,[app.id])
  const grid=new AppListElement()
  const first={...app,canEditShortcut:true}
  grid.apps_=[first]
  grid.onLocalEdit_({data:'unrelated'})
  assert.equal(grid.apps_[0],first)
  grid.onLocalEdit_({data:app.id})
  assert.notEqual(grid.apps_[0],first)
  assert.equal(grid.apps_[0].id,first.id)
  delete draft.canReplace
})

await test('Apps Create and page installation submit a validated name with the artwork',async()=>{
  const startUrl='https://mail.example/private/path'
  draft.name='My saved title'
  draft.canReplace=true
  for(const mode of [launch.kGrid,launch.kInstall]){
    const info={...app,startUrl,shortcutLaunch:mode}
    if(mode===launch.kGrid){
      exports.showShortcutDialog(info)
      await new Promise(resolve=>setImmediate(resolve))
    }else{
      listing=[info]
      await loadApps()
    }
    assert.equal(active.view().name,'My saved title')
    assert.equal(active.view().origin,'https://mail.example')
    assert(!active.view().canReplace)
    const field=events(active.render(),'input')[0]
    assert.equal(field,active.onNameInput)
    const type=value=>field.call(active,{target:{value}})
    const create=actions()[3]
    request=undefined
    for(const bad of ['   ','e'.repeat(256),'x\u202Etest','two\nlines']){
      type(bad)
      assert(active.view().invalid)
      await create.call(active)
      assert.equal(request,undefined)
    }
    actions()[1].call(active)
    assert.equal(active.view().name,app.name)
    type('  收件箱 📮  ')
    await create.call(active)
    assert.deepEqual(request,{name:'收件箱 📮',action:operation.kCreate})
    assert.equal(submitted.original,true)
    assert(!active.isConnected)
  }
  delete draft.canReplace
  delete draft.name
})

await checkSettings({component,mocks,events,app,picture})
