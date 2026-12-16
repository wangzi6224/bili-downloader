import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

async function appServer(home, cwd) {
  const proc = spawn(process.env.BILI_TEST_CODEX || 'codex', ['app-server'], {
    cwd, env: { ...process.env, CODEX_HOME: home }, stdio: ['pipe', 'pipe', 'pipe']
  })
  let id = 0
  let stderr = ''
  proc.stderr.on('data', chunk => stderr = (stderr + chunk).slice(-2000))
  const pending = new Map()
  const input = createInterface({ input: proc.stdout })
  input.on('line', line => {
    const msg = JSON.parse(line)
    if (msg.id !== undefined) pending.get(msg.id)?.(msg)
  })
  const exited = once(proc, 'close')
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const key = ++id
    const timer = setTimeout(() => reject(new Error(method + ' timed out: ' + stderr)), 30000)
    pending.set(key, msg => {
      clearTimeout(timer)
      pending.delete(key)
      if (msg.error) reject(new Error(method + ': ' + JSON.stringify(msg.error)))
      else resolve(msg.result)
    })
    proc.stdin.write(JSON.stringify({ id: key, method, params }) + '\n')
  })
  const close = async () => {
    proc.stdin.end()
    await exited
  }
  try {
    await rpc('initialize', { clientInfo: { name: 'bili-integration-test', version: '1' }, capabilities: { experimentalApi: true } })
    proc.stdin.write('{"method":"initialized","params":{}}\n')
    return { rpc, close }
  } catch (e) {
    proc.kill()
    throw e
  }
}

// No model calls. Seed three isolated conversations, close that app-server,
// then resume them in a new instance using the desktop MCP inventory API.
export async function testClients(temp, command, args, desktop) {
  const codexDir = join(temp, 'codex-profile')
  const claudeDir = join(temp, 'claude-profile')
  mkdirSync(codexDir)
  mkdirSync(claudeDir)
  writeFileSync(join(codexDir, 'config.toml'), '[mcp_servers.bili-downloader]\ncommand = ' + JSON.stringify(command) + '\nargs = ' + JSON.stringify(args) + '\n')
  const claudeEnv = { ...process.env, CLAUDE_CONFIG_DIR: claudeDir, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  writeFileSync(join(claudeDir, '.claude.json'), JSON.stringify({
    projects: { [temp]: { hasTrustDialogAccepted: true } },
    mcpServers: { 'bili-downloader': { type: 'stdio', command, args } }
  }))
  let server = await appServer(codexDir, temp)
  const ids = []
  try {
    for (let i=0; i<3; i++) {
      const { thread } = await server.rpc('thread/start', { cwd: temp })
      await server.rpc('thread/inject_items', { threadId: thread.id, items: [{ type: 'message', role: 'user', content: [{type:'input_text', text:'Local MCP test'}] }] })
      ids.push(thread.id)
    }
  } finally {
    await server.close()
  }
  server = await appServer(codexDir, temp)
  try {
    const check = async id => {
      await server.rpc('thread/resume', { threadId: id, cwd: temp })
      let status
      for (let attempt = 0; attempt < 60; attempt++) {
        const result = await server.rpc('mcpServerStatus/list', { threadId: id, serverName: 'bili-downloader', detail: 'full' })
        status = result.data.find(s => s.name === 'bili-downloader')
        if (Object.values(status?.tools ?? {}).some(tool => tool.name === 'get_settings')) return
        await delay(200)
      }
      assert.fail('Codex MCP discovery: ' + JSON.stringify(status))

    }
    await Promise.all([
      ...ids.map(check),
      run('claude', ['mcp', 'get', 'bili-downloader'], { cwd: temp, env: claudeEnv, timeout: 30000 }).then(({stdout}) => {
        assert.match(stdout, /Connected/i, stdout)
      })
    ])
  } finally {
    await server.close()
  }
  if (desktop) await coldDesktop(temp, codexDir, ids)
  console.log('Cold Codex app-server, three restored threads and concurrent Claude Code discovery: passed')
}

// Launch a separate Desktop profile and observe its own descendants. A bridge
// from the developer's active Desktop session must never count as test evidence.
async function coldDesktop(temp, codexDir, ids) {
  const dir = join(temp, 'desktop-profile')
  mkdirSync(dir)
  const desktop = process.env.BILI_TEST_DESKTOP
  assert(desktop, 'Set BILI_TEST_DESKTOP to the Desktop executable for --desktop')
  // Use the supported API-key login mode with an inert local fixture. No
  // account credentials or model requests are needed for MCP discovery.
  writeFileSync(join(codexDir, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'sk-local-mcp-test-only', auth_mode: 'apikey' }), {mode: 0o600})
  const child = spawn(desktop, ['--user-data-dir=' + dir], {
    cwd: temp, env: { ...process.env, CODEX_HOME: codexDir, CODEX_ELECTRON_USER_DATA_PATH: dir, OPENAI_BASE_URL: 'http://127.0.0.1:1/v1' }, stdio: 'ignore'
  })
  const exited = once(child, 'close')
  let sawBridge = false
  try {
    for (let i = 0; i < 50; i++) {
      await delay(1000)
      assert.equal(child.exitCode, null, 'isolated Desktop exited')
      if ([6, 9, 12].includes(i)) {
        await run(join(temp, 'observe'), ['--open-url', String(child.pid), 'codex://threads/' + ids[(i - 6) / 3]])
      }
      const { stdout } = await run('ps', ['-axo', 'pid=,ppid=,command='], { maxBuffer: 8e6 })
      const descendants = new Set([child.pid])
      const rows = stdout.trim().split('\n').map(line => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line)).filter(Boolean)
      let size
      do {
        size = descendants.size
        for (const row of rows) if (descendants.has(Number(row[2]))) descendants.add(Number(row[1]))
      } while (descendants.size !== size)
      sawBridge ||= rows.some(row => descendants.has(Number(row[1])) && row[3].includes('mcp/bridge.cjs') && row[3].includes(temp))
    }
    assert(sawBridge, 'Desktop did not connect to the isolated MCP entry')
    console.log('Cold Codex Desktop: observed its isolated MCP process over a 50 s launch window')
  } finally {
    child.kill('SIGTERM')
    await exited
  }
}
