// POSIX, Node 24.2+ with node:https. Read-only, no shell tools.
import {createReadStream} from 'node:fs'
import https from 'node:https'
import {basename, dirname, join} from 'node:path'
import {Readable} from 'node:stream'

const workflow = new URL('../../.github/workflows/probe.yml', import.meta.url)
const channel = 'chrome/platforms/linux/channels/stable/versions/'
const endpoint = 'https://versionhistory.googleapis.com/v1/' + channel +
    'all/releases?filter=endtime=none,fraction%3E0'
const requestHeaders = {'Cache-Control': 'no-cache, no-store', 'Accept-Encoding': 'identity'}
const probeTimeout = 60_000 // Same deadline as the public access probes in probe.yml.
const maxBytes = 1024 ** 2 // Match vault's execFileSync default for metadata.
const commit = /^[a-f0-9]{40}$/
const keyPattern = /^objects-([a-f0-9]{40})-[a-f0-9]{64}-([1-9]\d*)-([1-9]\d*)$/
const messages = {
  usage: 'Usage: node src/build/freshness.mjs INSTALLED_ENGINE_COMMIT PATH/restore-RUN.json',
  pinLabel: 'Chromium pin ',
  stableLabel: 'Linux Stable ',
  invalidPin: 'Check the Chromium version and both revision pins in probe.yml.',
  unavailable: 'Linux Stable unknown. Check VersionHistory and retry.',
  stale: 'Linux Stable unknown. Check the clock and retry with a fresh response.',
  invalid: 'Linux Stable unknown. Inspect the live release data and retry.',
  behind: 'The pin is behind. Review the newer release and update the port manually.',
  ahead: 'The pin is ahead. Confirm the channel and release before changing it.',
  equal: 'The versions match.',
  receipt: 'Checkpoint unknown. Check the installed commit, restore receipt and manifest.',
  mismatch: 'Checkpoint differs. Locate the checkpoint for the installed engine commit.',
  match: 'Checkpoint key matches the supplied installed engine commit.',
  limit: 'Metadata exceeds the read limit.',
}

// Count bytes as they arrive, including responses without Content-Length.
async function readText(stream) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.byteLength
    if (size > maxBytes) throw new Error(messages.limit)
    chunks.push(chunk)
  }
  return new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks))
}

function versionParts(version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+\.\d+$/.test(version)) return
  const parts = version.split('.').map(Number)
  if (parts.every(Number.isSafeInteger) && parts.join('.') === version) return parts
}

function compare(left, right) {
  for (const [index, value] of left.entries()) {
    if (value !== right[index]) return value - right[index]
  }
  return 0
}

// Accept only the workflow's explicit checkout and port lock assignments.
function chromiumPin(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim())
  const pins = lines.filter(line => line.startsWith("lock['chromium'].update("))
  const revisions = lines.filter(line => line.startsWith('REVISION:'))
  if (pins.length !== 1 || revisions.length !== 1) return
  const pin = /^lock\['chromium'\]\.update\(version='([^']+)',revision='([a-f0-9]{40})'\)$/.exec(pins[0])
  if (!pin || revisions[0] !== 'REVISION: ' + pin[2]) return
  const parts = versionParts(pin[1])
  if (parts) return {parts, revision: pin[2]}
}

function liveVersion({name, version, fraction, serving}, now) {
  const parts = versionParts(version)
  const prefix = channel + version + '/releases/'
  if (!parts || typeof name !== 'string' || !name.startsWith(prefix) ||
      !/^\d+$/.test(name.slice(prefix.length)) || typeof fraction !== 'number' ||
      !(fraction > 0 && fraction <= 1) || !serving || 'endTime' in serving) return
  const start = serving.startTime
  if (typeof start !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(start)) return
  const date = new Date(start)
  // Date.parse can normalize impossible calendar dates.
  if (date <= now && date.toISOString().slice(0, 19) === start.slice(0, 19)) return parts
}

function latestRelease({releases, nextPageToken}, now) {
  if (!Array.isArray(releases) || nextPageToken !== undefined) return
  let highest
  for (const release of releases) {
    const parts = liveVersion(release, now)
    if (!parts) return
    if (!highest || compare(parts, highest) > 0) highest = parts
  }
  return highest
}

// Node's fetch can require WebAssembly under --jitless. Keep the injectable
// response contract without invoking fetch or its Response constructor.
function requestRelease(url, {signal}) {
  return new Promise((resolve, reject) => {
    const options = {signal, headers: requestHeaders, agent: false, joinDuplicateHeaders: true}
    https.get(url, options, response => {
      // Preserve byte-based backpressure when adapting the incoming stream.
      const strategy = new ByteLengthQueuingStrategy({highWaterMark: response.readableHighWaterMark})
      resolve({
        status: response.statusCode,
        headers: {get: name => response.headers[name] ?? null},
        body: Readable.toWeb(response, {strategy}),
      })
    }).on('error', reject)
  })
}

async function linuxStable({request, now, signal}) {
  const sent = now()
  const response = await request(endpoint, {
    signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    return {error: messages.unavailable}
  }
  const body = await readText(response.body)
  const received = now()
  const stamp = response.headers.get('date')
  const date = Date.parse(stamp)
  const age = response.headers.get('age')
  // HTTP Date has whole-second precision. Do not infer staleness from rollout age.
  if (!Number.isFinite(date) || new Date(date).toUTCString() !== stamp ||
      received < sent || date < Math.floor(sent / 1000) * 1000 || date > received ||
      (age !== null && age !== '0')) return {error: messages.stale}
  const parts = latestRelease(JSON.parse(body), received)
  return parts ? {parts} : {error: messages.invalid}
}

async function engineStatus(io) {
  const pin = await readText(io.open(workflow, {signal: io.signal})).then(chromiumPin)
  if (!pin) return {ok: false, message: messages.invalidPin}
  const label = messages.pinLabel + pin.parts.join('.') + ' (' + pin.revision + '). '
  const {parts, error} = await linuxStable(io).catch(() => ({error: messages.unavailable}))
  if (error) return {ok: false, message: label + error}
  const order = compare(pin.parts, parts)
  const action = order < 0 ? messages.behind : order > 0 ? messages.ahead : messages.equal
  return {ok: order === 0, message: label + messages.stableLabel + parts.join('.') + '. ' + action}
}

function receiptLocation(path) {
  const key = basename(dirname(path))
  const build = keyPattern.exec(key)
  const restore = /^restore-([1-9]\d*)\.json$/.exec(basename(path))
  if (build && restore && Number.isSafeInteger(+build[2]) && Number.isSafeInteger(+build[3])) {
    return {key, build: build[1], run: restore[1]}
  }
}

// vault records the restore checkout in head. Only the cache key names the build.
function checkpointStatus(installed, {key, build, run}, receipt, manifest) {
  if (receipt.key !== key || manifest.key !== key || receipt.run !== run ||
      typeof receipt.head !== 'string' || !commit.test(receipt.head) ||
      typeof receipt.digest !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.digest) ||
      receipt.digest !== manifest.digest) return {ok: false, message: messages.receipt}
  const ok = build === installed
  return {ok, message: ok ? messages.match : messages.mismatch}
}

/** Compare the workflow pin with Linux Stable and a local restore receipt with the installed build. */
export async function checkFreshness(installed, path,
    {open = createReadStream, request = requestRelease, now = Date.now, signal} = {}) {
  const deadline = AbortSignal.timeout(probeTimeout)
  const io = {open, request, now, signal: signal ? AbortSignal.any([signal, deadline]) : deadline}
  const engine = engineStatus(io).catch(() => ({ok: false, message: messages.invalidPin}))
  const location = receiptLocation(path)
  let checkpoint = {ok: false, message: messages.receipt}
  if (location && commit.test(installed)) {
    const files = [path, join(dirname(path), 'manifest.json')]
    const records = await Promise.all(files.map(async file =>
      JSON.parse(await readText(open(file, {signal: io.signal}))))).catch(() => null)
    if (records?.every(record => record && typeof record === 'object')) {
      checkpoint = checkpointStatus(installed, location, ...records)
    }
  }
  const status = await engine
  return {ok: status.ok && checkpoint.ok, engine: status.message, checkpoint: checkpoint.message}
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length !== 2 || !commit.test(args[0]) || !args[1]) {
    console.error(messages.usage)
    process.exitCode = 1
  } else {
    const result = await checkFreshness(...args)
    console.log(result.engine)
    console.log(result.checkpoint)
    if (!result.ok) process.exitCode = 1
  }
}
