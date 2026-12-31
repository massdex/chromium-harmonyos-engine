// POSIX, Node 24.2+, node --test. All service and checkpoint data are local fixtures.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {checkFreshness} from '../../src/build/freshness.mjs'

const installed = 'a'.repeat(40)
const upstream = 'b'.repeat(40)
const key = 'objects-' + installed + '-' + 'c'.repeat(64) + '-123-1'
const receipt = {key, head: 'd'.repeat(40), run: '456', digest: 'e'.repeat(64)}
const manifest = {key, digest: receipt.digest}
const path = key + '/restore-456.json'
const pin = '99.0.456.9'
const workflow = '  REVISION: ' + upstream + '\n' +
    "  lock['chromium'].update(version='" + pin + "',revision='" + upstream + "')\n"
const date = 'Wed, 01 May 2024 12:00:00 GMT'
const serving = {startTime: '2024-04-15T10:00:00.123456Z'}

function release(version) {
  return {version, serving, fraction: 1,
    name: 'chrome/platforms/linux/channels/stable/versions/' + version + '/releases/123'}
}

function check(options = {}) {
  const files = new Map([
    [path, JSON.stringify({...receipt, ...options.receipt})],
    [key + '/manifest.json', JSON.stringify({...manifest, ...options.manifest})],
  ])
  const open = file => {
    if (file instanceof URL && file.pathname.endsWith('/.github/workflows/probe.yml')) {
      return [Buffer.from(options.workflow ?? workflow)]
    }
    return [Buffer.from(files.get(file))]
  }
  const data = options.data ?? {releases: [release(pin)]}
  const request = options.request ?? (async () =>
    Response.json(data, {headers: options.headers ?? {date}}))
  return checkFreshness(options.installed ?? installed, options.path ?? path,
      {open, request, now: () => Date.parse(date) + 500})
}

test('one anonymous read of live Linux Stable, independent of the vault restore checkout', async () => {
  const calls = []
  const result = await check({request: async (url, options) => {
    calls.push({url: new URL(url), options})
    return Response.json({releases: [release(pin)]}, {headers: {date}})
  }})
  assert.equal(calls.length, 1)
  const [{url, options}] = calls
  assert.equal(url.origin, 'https://versionhistory.googleapis.com')
  assert.equal(url.pathname, '/v1/chrome/platforms/linux/channels/stable/versions/all/releases')
  assert.equal(url.searchParams.get('filter'), 'endtime=none,fraction>0')
  assert.equal(options.method ?? 'GET', 'GET')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.equal(options.cache, 'no-store')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(result.ok, true)
  assert.ok(result.engine.includes(pin) && result.engine.includes(upstream))
  assert.match(result.engine, /versions match/)
  assert.match(result.checkpoint, /key matches/)
})

test('reads the actual checkout and rejects ambiguous or conflicting workflow pins', async () => {
  const real = readFileSync(new URL('../../.github/workflows/probe.yml', import.meta.url), 'utf8')
  assert.match((await check({workflow: real})).engine, /^Chromium pin /)
  for (const text of ['', workflow + workflow, workflow.replace(upstream, installed),
    workflow.replace(pin, '99.0.456')]) {
    const result = await check({workflow: text})
    assert.equal(result.ok, false)
    assert.match(result.engine, /probe\.yml/)
    assert.match(result.checkpoint, /key matches/)
  }
})

for (const [version, action] of [
  ['99.0.456.10', /behind.*update/], ['100.0.1.0', /behind.*update/],
  ['99.0.455.999', /ahead.*Confirm/], ['99.1.0.0', /behind.*update/],
]) {
  test('compares all components numerically against ' + version, async () => {
    const result = await check({data: {releases: [release(version)]}})
    assert.equal(result.ok, false)
    assert.match(result.engine, action)
  })
}

test('uses the highest live version even in a partial rollout', async () => {
  const releases = [release(pin), {...release('99.0.456.10'), fraction: 0.1}, release('98.0.1.0')]
  const result = await check({data: {releases}})
  assert.match(result.engine, /Linux Stable 99\.0\.456\.10.*behind/)
})

for (const [reason, change] of Object.entries({
  replaced: {serving: {...serving, endTime: '2024-05-01T11:59:59Z'}},
  future: {serving: {startTime: '2024-05-01T12:00:01Z'}},
  impossible: {serving: {startTime: '2024-02-31T12:00:00Z'}},
  paused: {fraction: 0}, channel: {name: release(pin).name.replace('stable', 'beta')},
  inconsistent: {version: '99.0.456.10'},
})) {
  test('rejects a ' + reason + ' release even beside a matching row', async () => {
    const result = await check({data: {releases: [release(pin), {...release(pin), ...change}]}})
    assert.equal(result.ok, false)
    assert.match(result.engine, /unknown.*retry/)
  })
}

test('stale, undated and future HTTP responses cannot confirm freshness', async () => {
  for (const headers of [{}, {date, age: '1'}, {date: 'Wed, 01 May 2024 11:59:59 GMT'},
    {date: 'Wed, 01 May 2024 12:00:01 GMT'}]) {
    const result = await check({headers})
    assert.equal(result.ok, false)
    assert.match(result.engine, /clock.*retry/)
  }
})

test('unavailable or incomplete release data leaves the local checkpoint result intact', async () => {
  for (const options of [
    {request: async () => { throw new Error('private detail') }},
    {request: async () => new Response(null, {status: 503})},
    {request: async () => new Response('{', {headers: {date}})},
    {data: {releases: []}}, {data: {releases: [release(pin)], nextPageToken: 'more'}},
    {data: {releases: [release('99.0.456')]}},
  ]) {
    const result = await check(options)
    assert.equal(result.ok, false)
    assert.match(result.engine, /unknown.*retry/)
    assert.doesNotMatch(result.engine, /private detail/)
    assert.match(result.checkpoint, /key matches/)
  }
})

test('a matching restore head cannot stand in for the installed build', async () => {
  const result = await check({installed: receipt.head})
  assert.equal(result.ok, false)
  assert.match(result.checkpoint, /differs.*Locate/)
  assert.match(result.engine, /versions match/)
})

test('missing, replaced or inconsistent vault records cannot establish a match', async () => {
  for (const options of [
    {path: key + '/restore-999.json'}, {receipt: {run: '999'}}, {receipt: {head: null}},
    {receipt: {key: key.replace('123-1', '123-2')}}, {manifest: {key: 'other'}},
    {manifest: {digest: 'f'.repeat(64)}}, {receipt: {digest: ''}, manifest: {digest: ''}},
  ]) {
    const result = await check(options)
    assert.equal(result.ok, false)
    assert.match(result.checkpoint, /unknown.*Check/)
    assert.match(result.engine, /versions match/)
  }
})
