// Run against a signed .app. Every service uses an isolated profile, including
// the concurrent cold starts. Only stop the process that logged our profile.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

import { testClients } from './clients.mjs'

const run = promisify(execFile)
const bundle = resolve(process.argv[2])
const contents = join(bundle, 'Contents')
const exe = join(contents, 'MacOS', execFileSync('plutil', ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', join(contents, 'Info.plist')], { encoding: 'utf8' }).trim())
const helper = join(contents, 'Resources/mcp/bili-downloader-mcp')
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'bili-agent-acceptance-')))
const data = join(temp, 'data')
const home = join(temp, 'agents')
mkdirSync(data)
mkdirSync(home)
const env = { ...process.env, BILI_AGENT_HOME: home }
delete env.ELECTRON_RUN_AS_NODE
const args = ['--user-data', data, '--app', exe, '--app-arg', '--user-data-dir=' + data]
const log = join(data, 'logs/main.log')
const readLog = () => existsSync(log) ? readFileSync(log, 'utf8') : ''
const starts = () => [...readLog().matchAll(/action=start .*?pid=(\d+)/g)].map(m => Number(m[1]))
const json = (name, value) => writeFileSync(join(data, name), JSON.stringify(value))
const reserve = createServer()
reserve.listen(0, '127.0.0.1')
await once(reserve, 'listening')
const port = reserve.address().port
await new Promise(done => reserve.close(done))
json('settings.json', { mcp: { enabled: true, port, token: 'isolated-test' }, language: 'zh-CN', uiSite: 'douyin', autoCheckUpdate: false, clipboardWatch: false, notify: false, powerMode: 'off', closeAction: 'background' })
json('mcp-manifest.json', { protocols: ['2025-03-26'], tools: [{ name: 'get_settings', description: 'Read settings', inputSchema: { type: 'object', properties: {} } }], serverInfo: { name: 'test', version: '1' }, instructions: '' })
const msg = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params })
const handshake = [msg(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } }), msg(2, 'tools/list'), msg(3, 'ping')]
async function exchange(command, argv, messages) {
  const child = execFile(command, argv, { env, timeout: 30000, maxBuffer: 4e6 })
  const exited = once(child, 'close')
  let out = '', err = ''
  child.stdout.on('data', chunk => out += chunk)
  child.stderr.on('data', chunk => err += chunk)
  child.stdin.on('error', () => {})
  child.stdin.end(messages.map(m => JSON.stringify(m) + '\n').join(''))
  const [code] = await exited
  assert.equal(code, 0, err || 'MCP process exited unexpectedly')
  const replies = out.trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  for (const m of messages) assert(replies.some(r => r.id === m.id && r.result && !r.result.isError), 'failed ' + m.method + ': ' + out.slice(-700))
}
async function stop(pid) {
  if (!pid) return
  let command
  try { command = execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' }) } catch { return }
  assert(command.includes(exe) && command.includes(data), 'unexpected process: ' + command)
  process.kill(pid, 'SIGTERM')
  for (let n = 0; n < 150; n++) {
    try { process.kill(pid, 0) } catch { return }
    await delay(20)
  }
  throw new Error('isolated app did not exit')
}
const observer = join(temp, 'observe')
execFileSync('xcrun', ['swiftc', fileURLToPath(new URL('observe.swift', import.meta.url)), '-o', observer])
const watch = spawn(observer, [exe], { stdio: ['ignore', 'pipe', 'inherit'] })
let events = ''
watch.stdout.on('data', chunk => events += chunk)
const warm = [], cold = []
const p95 = times => times.toSorted((a, b) => a-b)[Math.ceil(times.length * .95)-1]
console.log('profile:', temp)
try {
  for (let n=0; !events.includes('ready') && n<100; n++) await delay(50)
  assert(events.includes('ready'))
  assert.match((await run(helper, ['--version'])).stdout, /^\d+\.\d+\.\d+/)
  for (const invalid of [[], ['--unknown'], [...args, '--app-arg']]) {
    await assert.rejects(run(helper, invalid), e => e.code === 2)
  }
  await exchange(helper, args, [])
  await exchange(exe, [join(data, 'mcp-bridge.js'), ...args], handshake)
  if (process.argv.includes('--clients')) await testClients(temp, helper, args, process.argv.includes('--desktop'))
  assert.equal(starts().length, 0)
  for (let i=0; i<20; i++) {
    const before = starts().length
    let t = performance.now()
    await Promise.all(Array.from({ length: 3 }, () => exchange(helper, args, handshake)))
    warm.push(performance.now()-t)
    assert.equal(starts().length, before)
    t = performance.now()
    await Promise.all(Array.from({ length: 3 }, () => exchange(helper, args, [handshake[0], msg(4, 'tools/call', { name: 'get_settings', arguments: {} })])))
    cold.push(performance.now()-t)
    assert.equal(starts().length, before + 1, 'expected one new service')
    await delay(100)
    assert.doesNotMatch(readLog(), /action=(show|request) /)
    assert.doesNotMatch(events, /focus|window/)
    if (i !== 19) await stop(starts().at(-1))
  }
  console.log(JSON.stringify({ rounds: warm.length, handshakeP95Ms: p95(warm), serviceP95Ms: p95(cold), observation: events.trim() }))
  assert(p95(warm) < 30000 && p95(cold) < 30000)
  if (process.argv.includes('--search')) {
    await exchange(helper, args, [handshake[0], msg(5, 'tools/call', { name: 'search_videos', arguments: {keyword: '哔哩哔哩', limit: 1} })])
    assert.doesNotMatch(events, /focus|window/)
    console.log('Bilibili search: passed')
  }
  // Finder's reopen of the same running bundle must restore a real window.
  await run('/usr/bin/open', ['--env', 'BILI_AGENT_HOME=' + home, bundle, '--args', '--user-data-dir=' + data])
  for (let i=0; i<100 && (!events.includes('focus') || !events.includes('window')); i++) await delay(50)
  assert.match(readLog(), /reason=user-reopen/)
  assert.match(events, /focus/)
  assert.match(events, /window/)
  console.log('Finder reopen: passed')
  const pid = starts().at(-1)
  const systemEvents = async body => (await run('osascript', ['-e', 'tell application "System Events"\n' +
    'set proc to first application process whose unix id is ' + pid + '\n' + body + '\nend tell'])).stdout.trim()
  // Minimize through Accessibility, leave another application in front, then
  // exercise both the new and legacy commands while the window already exists.
  for (let i = 0; i < 40 && await systemEvents('return count of windows of proc') === '0'; i++) await delay(120)
  await systemEvents('set value of attribute "AXMinimized" of front window of proc to true')
  await delay(200)
  let offset = events.length
  await exchange(helper, args, handshake)
  await exchange(exe, [join(data, 'mcp-bridge.js'), ...args], handshake)
  await delay(150)
  assert.equal(await systemEvents('return value of attribute "AXMinimized" of front window of proc'), 'true')
  assert.doesNotMatch(events.slice(offset), /focus|window/)
  await systemEvents('set value of attribute "AXMinimized" of front window of proc to false')
  await systemEvents('perform action "AXPress" of (value of attribute "AXCloseButton" of front window of proc)')
  await delay(250)
  const before = readLog().match(/action=request /g)?.length
  offset = events.length
  await exchange(helper, args, handshake)
  await exchange(exe, [join(data, 'mcp-bridge.js'), ...args], handshake)
  assert.equal(readLog().match(/action=request /g)?.length, before)
  assert.doesNotMatch(events.slice(offset), /focus|window/)
  await systemEvents('tell proc\nset itemRef to first menu bar item of menu bar 2\nclick itemRef\ndelay 0.2\nclick menu item "显示窗口" of menu 1 of itemRef\nend tell')
  for (let i = 0; i < 160; i++) {
    if (readLog().includes('action=request reason=tray') && events.slice(offset).includes('window')) break
    await delay(50)
  }
  assert.match(readLog(), /action=request reason=tray/)
  assert.match(events.slice(offset), /window/)
  console.log('Minimized and hidden windows, legacy and new connections, tray restore: passed')
} finally {
  watch.kill()
  for (const pid of new Set(starts().reverse())) await stop(pid)
}
