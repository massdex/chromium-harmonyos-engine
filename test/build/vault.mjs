// POSIX, Node 24. The child sees only in-memory Dropbox and Actions fixtures.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'

const key='objects-'+'a'.repeat(40)+'-'+'b'.repeat(64)+'-123-1'
const mock=`
import cp from 'node:child_process'
import timers from 'node:timers/promises'
import {syncBuiltinESMExports} from 'node:module'
import {promisify} from 'node:util'
const {SCENARIO:s,KEY:key}=process.env
const digest='a'.repeat(64),folder='/vault/'+key
const other=key.replace('123-1',s==='newer'?'124-1':'122-1'),previous='/vault/'+other
const store=new Map(), json=JSON.stringify
const list=items=>json({results:items.map(result=>({result}))})
const manifest=k=>({repo:'org/repo',branch:'branch',key:k,id:'a'.repeat(32),run:'333',head:'head',
  size:5,digest,revisions:['first']})
function seed(k){
  const p='/vault/'+k,m=manifest(k)
  if(s==='wrong'||(s==='foreign'&&k===other))m.branch='other'
  store.set(p+'/manifest.json',json(m))
  store.set(p+'/'+m.id+'/part0','bytes')
  if(!['unverified','race'].includes(s)||k===other)store.set(p+'/restore-333.json',
    json({key:k,run:'333',head:'head',digest:s==='bad-receipt'&&k===key?'0'.repeat(64):digest}))
}
if(!['new','rotate','failed-backup','failed-restore'].includes(s))seed(key)
if(!['new','done','wrong','changed','failed','lost'].includes(s))seed(other)
if(s==='foreign-file')store.set(previous+'/notes.txt','keep')
function listing(path){
  const children=new Map()
  for(const name of store.keys()){
    if(!name.startsWith(path+'/'))continue
    const child=path+'/'+name.slice(path.length+1).split('/')[0]
    const file=child===name
    const changed=(s==='changed'&&child.endsWith('part0'))||
      (s==='race'&&child.startsWith(previous)&&moved)
    children.set(child,{path_display:child,id:'id:'+child,type:file?'file':'folder',
      size:file?5:undefined,rev:file?(changed?'second':'first'):undefined})
  }
  return list([...children.values()])
}
let transfer,moved=false
timers.setTimeout=async()=>{}
cp.execFile=()=>{}
cp.execFile[promisify.custom]=async(exe,args)=>{
  const {commit_info}=JSON.parse(args.at(-1))
  if(commit_info?.path.endsWith('/part0'))store.set(commit_info.path,'bytes')
  return {stdout:'https://content.dropboxapi.com/'+Math.random()}
}
cp.execFileSync=(exe,args,options)=>{
  const [cmd,a]=args,path=args.at(-1)
  if(exe==='git')return cmd==='branch'?'branch':'head'
  if(exe==='dbxcli'){
    if(cmd==='get')return store.get(a)??''
    if(cmd==='put'){
      if(store.has(path))throw Error()
      store.set(path,options.input);console.log(path.split('/').pop())
      if(path.includes('/restore-'))moved=true
      return ''
    }
    if(cmd==='rm'){
      console.log('remove',path)
      if(path!==previous||!args.includes('--recursive')||args.includes('--permanent'))throw Error()
      if(s!=='stale')for(const name of store.keys())if(name.startsWith(path+'/'))store.delete(name)
      if(s==='interrupted')throw Error()
      return ''
    }
    if(cmd==='ls')return listing(path)
    throw Error()
  }
  if(exe!=='gh')throw Error()
  if(cmd==='api')return path==='length'?'1':'head'
  if(cmd==='cache')return json([other,key].map(k=>({key:k,sizeInBytes:5})))
  if(cmd==='secret'){console.log(a);return ''}
  if(cmd==='workflow'){
    transfer=args.find(x=>x.startsWith('transfer=')).slice(9)
    return s==='lost'?'unknown':'https://github.com/org/repo/actions/runs/456'
  }
  if(cmd==='run'&&path==='--log')return 'CHECKPOINT_SHA256 '+digest+' 5'
  if(cmd==='run'&&a==='view'){
    const compile=args[2]==='123'
    const failed=compile?s==='failed-build':s==='failed'||s==='failed-'+transfer||s==='untrusted'
    return json({status:'completed',conclusion:failed?'failure':'success',
      headSha:compile?'a'.repeat(40):'head',attempt:1,headBranch:'branch'})
  }
  throw Error()
}
syncBuiltinESMExports()
`
function run(s,mode='sync') {
  return spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(mock),
    resolve('src/build/vault.mjs'),mode,'org/repo','/vault',...(s==='no-key'?[]:[key])],
    {encoding:'utf8',env:{NODE_OPTIONS:process.env.NODE_OPTIONS,KEY:key,SCENARIO:s}})
}
test('sync creates a manifest then a separate verified receipt',()=>{
  const r=run('new')
  assert.equal(r.status,0,r.stderr)
  assert.match(r.stdout,/backup 456\ndelete\nmanifest.json\nset\nrestore 456\ndelete\nrestore-456.json/)
  assert.doesNotMatch(r.stdout,/remove/)
})
test('sync skips an existing verified backup',()=>{
  const r=run('done')
  assert.equal(r.status,0,r.stderr)
  assert.doesNotMatch(r.stdout,/set|remove/)
})
test('only a verified newer replacement retires one older folder',()=>{
  for(const scenario of ['rotate','unverified','interrupted']){
    const r=run(scenario)
    assert.equal(r.status,0,scenario+' '+r.stderr)
    assert.match(r.stdout,/remove \/vault\/objects-\w+-\w+-122-1/)
    assert.equal(r.stdout.match(/remove /g).length,1)
    assert.match(r.stdout,/restore-456.json[\s\S]*remove /)
  }
})
test('no bulk sync, rollback, unverified removal or unrelated loss',()=>{
  for(const s of ['no-key','wrong','changed','failed-build','failed-backup','failed-restore',
      'foreign','foreign-file','newer','bad-receipt','race','untrusted']){
    const r=run(s)
    assert.equal(r.status,1,s)
    assert.doesNotMatch(r.stdout,/remove /,s)
    if(['no-key','wrong','changed','failed-build','newer'].includes(s))assert.doesNotMatch(r.stdout,/set/,s)
  }
})
test('the previous folder must be absent after a successful retirement',()=>{
  const r=run('stale')
  assert.equal(r.status,1)
  assert.match(r.stdout,/remove /)
})
test('wrong branch or changed revision blocks restore',()=>{
  for(const s of ['changed','wrong']){
    const r=run(s,'restore')
    assert.equal(r.status,1)
    assert.doesNotMatch(r.stdout,/set|remove/)
  }
})
test('failed or unknown dispatch removes temporary secret without verification',()=>{
  for(const s of ['failed','lost']){
    const r=run(s,'restore')
    assert.equal(r.status,1)
    assert.match(r.stdout,/delete/)
    assert.doesNotMatch(r.stdout,/Verified|remove/)
  }
})
