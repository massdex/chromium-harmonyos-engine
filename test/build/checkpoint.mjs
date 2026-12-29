// Node 24, POSIX, repository root. Synthetic data only.
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import test from 'node:test'
const entry=resolve('src/build/checkpoint.mjs')
const code=readFileSync(entry)
const workflow=readFileSync('.github/workflows/probe.yml','utf8')
const hash=b=>createHash('sha256').update(b).digest('hex')
const sample=Buffer.from('checkpoint')
const url='https://content.dropboxapi.com/test'
mkdirSync('dist',{recursive:true})
const cwd=mkdtempSync('dist/checkpoint-')
const fake=`globalThis.fetch=async (u,o)=>{if(o?.body){
 if(u.pathname==='/bad')return Response.json({'content-hash':'incorrect'})
 if(u.pathname==='/busy')return Response.json({'content-hash':'unused'},{status:503})
 const crypto=await import('node:crypto')
 const sha=b=>crypto.createHash('sha256').update(b).digest()
 return Response.json({'content-hash':sha(sha(o.body)).toString('hex')})
}return new Response('checkpoint')}`
function run(mode,links=[url],digest=hash(sample)) {
  return spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(fake),entry],
    {cwd,encoding:'utf8',env:{NODE_OPTIONS:process.env.NODE_OPTIONS,MODE:mode,LINKS:JSON.stringify(links),DIGEST:digest}})
}
test('pins the transfer implementation',()=>assert(workflow.includes(hash(code)+'  checkpoint.mjs')))
test('uploads bytes and reports digest',()=>{
  writeFileSync(cwd+'/objects.gpg',sample)
  const r=run('backup')
  assert.equal(r.status,0)
  assert(r.stdout.includes(hash(sample)))
})
test('rejects an unrelated upload host without printing its URL',()=>{
  const r=run('backup',['https://example.com/private'])
  assert.notEqual(r.status,0)
  assert(!r.stderr.includes('private'))
})
test('requires Dropbox to acknowledge the correct bytes',()=>{
  for(const path of ['bad','busy']) assert.equal(run('backup',[url.replace('test',path)]).status,1)
})
test('restores only matching bytes',()=>{
  const r=run('restore')
  assert.equal(r.status,0)
  assert.deepEqual(readFileSync(cwd+'/objects.gpg'),sample)
  assert.notEqual(run('restore',[url],hash('other')).status,0)
  assert.notEqual(run('restore',[url,url]).status,0)
})
