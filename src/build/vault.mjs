// POSIX, Node 24, git, gh, dbxcli, composio. Run in a reviewed engine checkout.
import assert from 'node:assert/strict'
import {execFileSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomBytes} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'

const [action,repo,root,selection]=process.argv.slice(2)
// Match the runtime delivery part size, four build slots and upload link lifetime.
const chunk=64*1024**2, parallel=4, ttl=3600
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
  const payload=upload ? {duration:ttl,commit_info:{path,mode:'add',autorename:false,strict_conflict:true}} : {path}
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
  for(let i=0;i<n;i+=parallel) {
    const batch=Array.from({length:Math.min(n-i,parallel)},(_,j)=>folder+'/part'+(i+j))
    urls.push(...await Promise.all(batch.map(path=>link(path,upload))))
  }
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
    assert(e?.rev && e.size===Math.min(chunk,size-i*chunk))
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
async function restore(key) {
  phase='read manifest'
  const m=JSON.parse(read(root+'/'+key+'/manifest.json'))
  assert(m.repo===repo && m.branch===branch && m.key===key && ticketPattern.test(m.id))
  assert(digestPattern.test(m.digest) && Number.isSafeInteger(m.size) && m.size>0)
  const folder=root+'/'+key+'/'+m.id
  assert.deepEqual(pieces(folder,m.size),m.revisions)
  const run=await dispatch('restore',key,await links(folder,m.revisions.length,false),m.digest)
  phase='confirm cache entry'
  assert(caches().some(c=>c.key===key))
  save(root+'/'+key+'/restore-'+run+'.json',{key,run,head,digest:m.digest})
  console.log('Verified',key,m.size)
}
async function main() {
  assert(/^[\w.-]+\/[\w.-]+$/.test(repo) && root.startsWith('/') && !root.includes('..'))
  pin()
  if(action==='restore') {assert(keyPattern.test(selection));return restore(selection)}
  assert(action==='sync' && (!selection || keyPattern.test(selection)))
  const inventory=list(root)
  const jobs=caches().filter(c=>!selection || c.key===selection)
  if(selection) assert.equal(jobs.length,1)
  for(const item of jobs) {
    const key=item.key
    console.log('Checking',key)
    const files=inventory.some(e=>e.path_display.endsWith('/'+key))?list(root+'/'+key):[]
    if(!files.some(e=>e.path_display.endsWith('/manifest.json'))) await backup(item)
    if(!files.some(e=>/\/restore-\d+\.json$/.test(e.path_display))) await restore(key)
  }
}
main().catch(()=>{console.error(errors,phase);process.exitCode=1})
