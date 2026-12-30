// POSIX, Node 24, git, gh, dbxcli, composio. Run in a reviewed engine checkout.
import assert from 'node:assert/strict'
import {execFileSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomBytes} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'

const [action,repo,root,selection]=process.argv.slice(2)
const chunk=64*1024**2 // Match the runtime delivery part size.
const poll=3000 // gh run watch --interval default, milliseconds
const opts={encoding:'utf8',stdio:'pipe'}
const call=(exe,args,input)=>execFileSync(exe,args,{...opts,input}).trim()
const gh=(...args)=>call('gh',args)
const target=['-R',repo]
const keyPattern=/^objects-([a-f0-9]{40})-([a-f0-9]{64})-([0-9]+)-([0-9]+)$/
const digestPattern=/^[a-f0-9]{64}$/
const ticketPattern=/^[a-f0-9]{32}$/
const ticket=()=>randomBytes(16).toString('hex')
const branch=call('git',['branch','--show-current']), head=call('git',['rev-parse','HEAD'])
const errors='Checkpoint operation failed at'
let phase='validation'
function pin() {
  assert.equal(gh('api','repos/'+repo+'/commits/'+branch,'--jq','.sha'),head)
  assert.equal(gh('api','repos/'+repo+'/collaborators','--jq','length'),'1')
}
function caches() {
  // One full page of GitHub's Actions cache API (maximum 100 entries).
  return JSON.parse(gh('cache','list',...target,'--ref','refs/heads/'+branch,
    '--limit','100','--json','key,sizeInBytes,ref')).filter(c=>keyPattern.test(c.key))
}
function list(folder) {
  return JSON.parse(call('dbxcli',['ls','-l','--output','json',folder])).results.map(x=>x.result)
}
function read(path) {return call('dbxcli',['get',path,'-'])}
function save(path,data) {
  const json=JSON.stringify(data)
  call('dbxcli',['put','--if-exists','fail','-',path],json)
  assert.equal(read(path),json)
}
async function link(path,upload) {
  const payload=upload ? {commit_info:{path,mode:'add',autorename:false,strict_conflict:true}} : {path}
  const tool=upload?'DROPBOX_GET_TEMPORARY_UPLOAD_LINK':'DROPBOX_GET_TEMPORARY_LINK'
  const {stdout}=await promisify(execFile)('composio',['execute',tool,'-d',JSON.stringify(payload)],
    {encoding:'utf8'})
  const url=stdout.match(/https:\/\/[^"\s]+/g)?.find(x=>/^https:\/\/([\w.-]+\.)?dropbox(api|usercontent)?\.com\//.test(x))
  assert(url)
  return url
}
async function links(folder,n,upload) {
  phase=upload?'upload links':'download links'
  const urls=[]
  for(let i=0;i<n;i++) urls.push(await link(folder+'/part'+i,upload))
  assert.equal(new Set(urls).size,n)
  assert(Buffer.byteLength(JSON.stringify(urls))<48*1024)
  return JSON.stringify(urls)
}
async function dispatch(transfer,key,urls,digest='') {
  phase='dispatch '+transfer
  pin()
  const id=ticket(), secret='OHOS_PARTS_'+id.toUpperCase()
  call('gh',['secret','set',secret,...target],urls)
  let run
  try {
    const result=gh('workflow','run','probe.yml',...target,'--ref',branch,
      '-f','transfer='+transfer,'-f','checkpoint='+key,'-f','ticket='+id,'-f','digest='+digest)
    run=result.match(/\/runs\/(\d+)/)?.[1]
    assert(run)
    console.log(transfer,run)
    for(;;) {
      phase='poll '+run
      await sleep(poll)
      const state=JSON.parse(gh('run','view',run,...target,'--json','status,conclusion,headSha'))
      assert.equal(state.headSha,head)
      if(state.status!=='completed') continue
      assert.equal(state.conclusion,'success')
      break
    }
  } finally {
    gh('secret','delete',secret,...target)
  }
  return run
}
function pieces(folder,size) {
  const entries=list(folder)
  assert.equal(entries.length,Math.ceil(size/chunk))
  return Array.from({length:entries.length},(_,i)=>{
    const e=entries.find(x=>x.path_display.endsWith('/part'+i))
    assert(e?.type==='file' && e.rev && e.size===Math.min(chunk,size-i*chunk))
    return e.rev
  })
}
async function backup({key,sizeInBytes}) {
  const id=ticket(), folder=root+'/'+key+'/'+id
  const urls=await links(folder,Math.ceil(sizeInBytes/chunk)+1,true)
  const run=await dispatch('backup',key,urls)
  phase='read backup receipt '+run
  const result=gh('run','view',run,...target,'--log').match(/CHECKPOINT_SHA256 ([a-f0-9]{64}) (\d+)/)
  assert(result)
  const [,digest,bytes]=result,size=Number(bytes)
  const revisions=pieces(folder,size)
  const manifest={repo,branch,key,id,run,head,digest,size,revisions}
  save(root+'/'+key+'/manifest.json',manifest)
  return manifest
}
// Only one successful build may replace the last verified checkpoint.
// Never infer an operator's choice from cache order or last access time.
function build(key) {
  const match=keyPattern.exec(key)
  assert(match)
  const [,commit,,run,attempt]=match
  assert(Number.isSafeInteger(Number(run)) && Number.isSafeInteger(Number(attempt)))
  return {commit,run:Number(run),attempt:Number(attempt)}
}
function successfulBuild(key) {
  const {commit,run,attempt}=build(key)
  const state=JSON.parse(gh('run','view',String(run),...target,
    '--json','status,conclusion,headSha,headBranch,attempt'))
  assert(state.status==='completed' && state.conclusion==='success')
  assert(state.headSha===commit && state.headBranch===branch && state.attempt===attempt)
}
function older(previous,current) {
  const a=build(previous), b=build(current)
  return a.run<b.run || (a.run===b.run && a.attempt<b.attempt)
}
function inventory() {
  const folders=new Map()
  for(const item of list(root)){
    const key=item.path_display.split('/').at(-1)
    if(!keyPattern.test(key))continue
    assert(item.type==='folder' && item.id && !folders.has(key))
    folders.set(key,item.id)
  }
  return folders
}
function manifest(key) {
  const m=JSON.parse(read(root+'/'+key+'/manifest.json'))
  assert(m.repo===repo && m.branch===branch && m.key===key && ticketPattern.test(m.id))
  assert(digestPattern.test(m.digest) && Number.isSafeInteger(m.size) && m.size>0)
  const folder=root+'/'+key+'/'+m.id
  assert.deepEqual(pieces(folder,m.size),m.revisions)
  return m
}
// Account for every child. An unknown file, a replaced folder or a stale
// revision prevents retirement. A missing receipt can be resumed by sync.
function inspect(key) {
  const path=root+'/'+key, m=manifest(key), files=list(path)
  const receipts=[]
  let payload=false,index=false
  for(const item of files){
    const name=item.path_display.split('/').at(-1)
    if(name===m.id && item.type==='folder')payload=true
    else if(name==='manifest.json' && item.type==='file')index=true
    else{
      const match=/^restore-(\d+)\.json$/.exec(name)
      assert(match && item.type==='file')
      const r=JSON.parse(read(path+'/'+name))
      assert(r.key===key && r.run===match[1] && r.digest===m.digest)
      receipts.push(name)
    }
  }
  assert(payload && index)
  return {m,receipts:receipts.sort(),ids:files.map(e=>[e.id,e.rev]).sort()}
}
async function restore(key,m=manifest(key)) {
  const folder=root+'/'+key+'/'+m.id
  const run=await dispatch('restore',key,await links(folder,m.revisions.length,false),m.digest)
  phase='confirm cache entry'
  assert(caches().some(c=>c.key===key))
  save(root+'/'+key+'/restore-'+run+'.json',{key,run,head,digest:m.digest})
  console.log('Verified',key,m.size)
}
function retire(previous,before,folders,verified) {
  phase='retire previous verified checkpoint'
  pin()
  assert.deepEqual(inventory(),folders)
  assert.deepEqual(inspect(selection),verified)
  assert.deepEqual(inspect(previous),before)
  // Only this immutable, fully inventoried cache folder is disposable.
  // Dropbox trash, never permanent removal. Reconcile a lost reply by readback.
  try {call('dbxcli',['rm','--recursive',root+'/'+previous])} catch {}
  folders.delete(previous)
  assert.deepEqual(inventory(),folders)
  assert.deepEqual(inspect(selection),verified)
  console.log('Retired',previous)
}
async function sync() {
  phase='select one successful build'
  successfulBuild(selection)
  const item=caches().find(c=>c.key===selection)
  assert(item)
  const folders=inventory(),others=[...folders.keys()].filter(k=>k!==selection)
  assert(others.length<=1)
  const [previous]=others
  if(previous)assert(older(previous,selection))
  const before=previous && inspect(previous)
  if(before)assert(before.receipts.length)
  if(!folders.has(selection)){
    await backup(item)
    const actual=inventory()
    assert(actual.has(selection))
    folders.set(selection,actual.get(selection))
    assert.deepEqual(actual,folders)
  }
  const candidate=inspect(selection)
  // If both folders survived an earlier run, require live restore evidence
  // again before retiring anything. A receipt alone is insufficient.
  if(previous || !candidate.receipts.length)await restore(selection,candidate.m)
  const verified=inspect(selection)
  assert.deepEqual(verified.m,candidate.m)
  assert(verified.receipts.length)
  if(previous)retire(previous,before,folders,verified)
}
async function main() {
  assert(/^[\w.-]+\/[\w.-]+$/.test(repo) && /^\/[^/]/.test(root))
  assert(!root.split('/').slice(1).some(p=>!p || p==='.' || p==='..'))
  assert(keyPattern.test(selection))
  pin()
  if(action==='restore')return restore(selection)
  assert(action==='sync')
  await sync()
}
main().catch(()=>{console.error(errors,phase);process.exitCode=1})
