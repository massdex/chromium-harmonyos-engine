// POSIX, Node 24. No network or real account required.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'

const key='objects-'+'a'.repeat(40)+'-'+'b'.repeat(64)+'-123-1'
const mock=`
import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import {promisify} from 'node:util'
const {SCENARIO:s,KEY:key}=process.env
const digest='a'.repeat(64),folder='/vault/'+key
const store=new Map()
const json=JSON.stringify
const list=items=>json({results:items.map(result=>({result}))})
const original={repo:'org/repo',branch:'branch',key,id:'a'.repeat(32),size:5,digest,revisions:['first']}
cp.execFile=()=>{}
cp.execFile[promisify.custom]=async()=>({stdout:'https://content.dropboxapi.com/'+Math.random()})
cp.execFileSync=(exe,args,options)=>{
  const [cmd,a,b]=args,path=args.at(-1)
  if(exe==='git') return cmd==='branch'?'branch':'head'
  if(exe==='dbxcli'){
    if(cmd==='get')return store.get(a)??json({...original,...(s==='wrong'?{branch:'other'}:{})})
    if(cmd==='put'){store.set(path,options.input);console.log(path.split('/').pop());return ''}
    if(path==='/vault')return list(s==='done'?[{path_display:folder}]:[])
    if(path===folder)return list(['manifest.json','restore-123.json'].map(n=>({path_display:folder+'/'+n})))
    return list([{path_display:path+'/part0',size:5,rev:s==='changed'?'second':'first'}])
  }
  if(exe!=='gh')throw Error()
  if(cmd==='api')return path==='length'?'1':'head'
  if(cmd==='cache')return json([{key,sizeInBytes:5}])
  if(cmd==='secret'){console.log(a);return ''}
  if(cmd==='workflow')return s==='lost'?'unknown':'https://github.com/org/repo/actions/runs/456'
  if(cmd==='run'&&path==='--log')return 'CHECKPOINT_SHA256 '+digest+' 5'
  if(cmd==='run'&&a==='view')return json({status:'completed',conclusion:s==='failed'?'failure':'success',headSha:'head'})
  throw Error()
}
syncBuiltinESMExports()
`
function run(s,mode='restore') {
  return spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(mock),
    resolve('src/build/vault.mjs'),mode,'org/repo','/vault',key],
    {encoding:'utf8',env:{NODE_OPTIONS:process.env.NODE_OPTIONS,KEY:key,SCENARIO:s}})
}
test('sync creates a manifest then a separate verified receipt',()=>{
  const r=run('new','sync')
  assert.equal(r.status,0,r.stderr)
  assert.match(r.stdout,/backup 456\ndelete\nmanifest.json\nset\nrestore 456\ndelete\nrestore-456.json/)
})
test('sync skips an existing verified backup',()=>{
  const r=run('done','sync')
  assert.equal(r.status,0)
  assert.doesNotMatch(r.stdout,/set/)
})
test('wrong branch or changed revision blocks dispatch',()=>{
  for(const s of ['changed','wrong']){
    const r=run(s)
    assert.equal(r.status,1)
    assert.doesNotMatch(r.stdout,/set/)
  }
})
test('failed or unknown dispatch removes temporary secret without verification',()=>{
  for(const s of ['failed','lost']){
    const r=run(s)
    assert.equal(r.status,1)
    assert.match(r.stdout,/delete/)
    assert.doesNotMatch(r.stdout,/Verified/)
  }
})
