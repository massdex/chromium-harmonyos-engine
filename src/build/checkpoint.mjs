// GitHub Ubuntu 24.04, Node 22+. Input is an encrypted Actions checkpoint.
import {openSync,closeSync,readSync,writeFileSync,renameSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const file='objects.gpg', scratch='incoming.gpg'
const chunk=64*1024**2, block=4*1024**2 // Dropbox transfer policy and content hash
const sha=()=>createHash('sha256')
const failure='Checkpoint transfer failed'
const receipt='CHECKPOINT_SHA256'
function address(link) {
  const u=new URL(link)
  assert(u.protocol==='https:' && /(^|\.)dropbox(api|usercontent)?\.com$/.test(u.hostname))
  return u
}
function contentHash(bytes) {
  const h=sha()
  for(let i=0;i<bytes.length;i+=block) h.update(sha().update(bytes.subarray(i,i+block)).digest())
  return h.digest('hex')
}
async function backup(links) {
  const size=statSync(file).size, digest=sha(), fd=openSync(file,'r')
  assert(size>0 && links.length>=Math.ceil(size/chunk))
  try {
    for(let pos=0;pos<size;pos+=chunk) {
      const bytes=Buffer.alloc(Math.min(chunk,size-pos))
      assert.equal(readSync(fd,bytes,0,bytes.length,pos),bytes.length)
      digest.update(bytes)
      const reply=await fetch(address(links[pos/chunk]),{method:'POST',redirect:'error',
        headers:{'content-type':'application/octet-stream'},body:bytes})
      assert(reply.ok)
      assert.equal((await reply.json())['content-hash'],contentHash(bytes))
    }
  } finally {closeSync(fd)}
  console.log(receipt,digest.digest('hex'),size)
}
async function restore(links,expected) {
  const digest=sha()
  assert(links.length && /^[0-9a-f]{64}$/.test(expected))
  for(const [index,link] of links.entries()) {
    const reply=await fetch(address(link),{redirect:'error'})
    assert(reply.ok)
    const bytes=Buffer.from(await reply.arrayBuffer())
    assert(bytes.length>0 && bytes.length<=chunk && (index===links.length-1 || bytes.length===chunk))
    digest.update(bytes)
    writeFileSync(scratch,bytes,{flag:index?'a':'wx'})
  }
  assert.equal(digest.digest('hex'),expected)
  renameSync(scratch,file)
}
try {
  const {MODE,LINKS,DIGEST}=process.env
  const links=JSON.parse(LINKS)
  assert(Array.isArray(links))
  if(MODE==='backup') await backup(links)
  else {assert.equal(MODE,'restore'); await restore(links,DIGEST)}
} catch {console.error(failure); process.exitCode=1}
