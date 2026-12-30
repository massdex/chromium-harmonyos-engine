// HarmonyOS host, Node 24 and SDK TypeScript on NODE_PATH.
// Drive the exported dialog as a user would using the Chromium element events.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'

const ts=createRequire(import.meta.url)('typescript')
const app={name:'Test app',id:'a'.repeat(32),iconUrl:'chrome://app-icon/'+'a'.repeat(32)+'/64'}
const picture={src:'data:image/png;base64,QUJD',automatic:'transparent'}
const style={side:112,colour:0xfedcba,background:1,original:false,selection:0}
const draft={native:'',style,site:picture,picture}
const discarded=[]
let submitted, count=0, active, pinned='', imported='', permitted=true

const requests={kPinned:0,kEdit:1,kChoose:2,kDiscard:3}
const handler={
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
  remove(){this.isConnected=false;this.disconnectedCallback()}
}
const mocks={
  './app_home.mojom-webui.js':{browserProxyFactory:{getInstance:()=>({handler})},ShortcutPreview:requests},
  'chrome://resources/lit/v3_0/lit.rollup.js':{CrLitElement:Element,html:(parts,...values)=>({parts,values})},
  './shortcut_dialog.css.js':{getCss:()=>[]},
  '//resources/cr_elements/cr_button/cr_button.js':{},
  '//resources/cr_elements/cr_dialog/cr_dialog.js':{}
}
function component(file) {
  const source=readFileSync('src/shortcuts/'+file,'utf8')
  const {outputText,diagnostics}=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
  }})
  assert.equal(diagnostics.length,0)
  const exports={}
  runInNewContext(outputText,{
    exports,require(key){assert(Object.hasOwn(mocks,key),key);return mocks[key]},
    customElements:{define:(name,ctor)=>elements.set(name,ctor)},
    document:{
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
