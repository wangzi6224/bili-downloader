import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { arch, release, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const directory = dirname(fileURLToPath(import.meta.url))
const root = resolve(directory, '../..')
const mode = process.argv[2]
if (mode !== 'test' && mode !== 'perf') throw new Error('用法：node scripts/mac-window/acceptance.mjs test|perf')

// 不放进 coverage/：并行覆盖率测试可能会清空那个目录。
const logDirectory = join(root, 'logs', 'mac-window')
mkdirSync(logDirectory, { recursive: true })
const logFile = join(logDirectory, mode + '.log')
writeFileSync(logFile, '')
const log = (line) => {
  const text = new Date().toISOString() + ' ' + line
  console.log(text)
  appendFileSync(logFile, text + '\n')
}
const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
const exec = promisify(execFile)
const require = createRequire(import.meta.url)

async function withTimeout(promise, ms, description) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(description)), ms) })
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function script(lines) {
  const args = lines.flatMap((line) => ['-e', line])
  return exec('/usr/bin/osascript', args, { timeout: 8_000, encoding: 'utf8' })
}

async function preflight() {
  if (process.platform !== 'darwin') throw new Error('真实快捷键验收只能在 macOS 上运行')
  if (!existsSync(join(root, 'out/main/index.js'))) throw new Error('找不到应用构建产物；先运行 npm run build')
  try {
    const result = await script(['tell application "System Events" to get UI elements enabled'])
    if (result.stdout.trim() !== 'true') throw new Error('系统未启用辅助功能')
  } catch (error) {
    throw new Error('无法访问 macOS 图形自动化；请检查图形登录会话以及运行脚本的终端的自动化和辅助功能权限：' + error.message)
  }
}

// 真实地向前台应用发送系统按键，或按窗口标题栏的原生关闭按钮。
async function nativeInput(pid, kind) {
  assert(Number.isInteger(pid) && pid > 0)
  // System Events 的进程对象可能按列表位置引用；每次都按 PID 重新查找。
  const target = '(first application process whose unix id is ' + pid + ')'
  const lines = [
    'tell application "System Events"',
    '  set frontmost of ' + target + ' to true',
    '  delay 0.05',
    '  if (unix id of first application process whose frontmost is true) is not ' + pid + ' then error "window-test-not-frontmost"'
  ]
  if (kind === 'shortcut') lines.push('  keystroke "w" using command down')
  else if (kind === 'quit') lines.push('  keystroke "q" using command down')
  else if (kind === 'button') lines.push('  perform action "AXPress" of (value of attribute "AXCloseButton" of front window of ' + target + ')')
  else throw new Error('未知输入：' + kind)
  lines.push('end tell')
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await script(lines)
      return attempt
    } catch (error) {
      if (attempt === 2 || !error.message.includes('window-test-not-frontmost')) throw error
      log('测试窗口不是前台应用，重新获取焦点后重试')
      await delay(150)
    }
  }
}

async function activate(pid) {
  assert(Number.isInteger(pid) && pid > 0)
  await script([
    'tell application "System Events"',
    '  set dockName to name of (first application process whose unix id is ' + pid + ')',
    '  set dockItem to first UI element of list 1 of process "Dock" whose name is dockName',
    '  perform action "AXPress" of dockItem',
    'end tell'
  ])
}

class TestApp {
  constructor(closeAction) {
    this.baseDir = mkdtempSync(join(tmpdir(), 'bili-mac-window-'))
    this.dataDir = join(this.baseDir, 'data')
    mkdirSync(this.dataDir)
    // 给本次运行留一份构建快照，避免其他构建同时更新 out/。
    cpSync(join(root, 'out'), join(this.baseDir, 'out'), { recursive: true })
    for (const name of ['node_modules', 'build', 'resources']) symlinkSync(join(root, name), join(this.baseDir, name), 'dir')
    writeFileSync(join(this.dataDir, 'settings.json'), JSON.stringify({
      closeAction,
      language: 'zh-CN',
      uiSite: 'douyin',
      autoCheckUpdate: false,
      clipboardWatch: false,
      notify: false,
      powerMode: 'off',
      mcp: { enabled: false },
      youtube: { autoUpdate: false }
    }))
    const env = {
      ...process.env,
      BILI_WINDOW_TEST_DATA: this.dataDir,
      BILI_WINDOW_TEST_MAIN: join(this.baseDir, 'out', 'main', 'index.js')
    }
    delete env.BILI_AGENT_HOME
    delete env.ELECTRON_RUN_AS_NODE
    delete env.ELECTRON_RENDERER_URL
    this.child = spawn(require('electron'), [join(directory, 'harness.cjs'), '--user-data-dir=' + this.dataDir], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    })
    this.pending = new Map()
    this.nextId = 1
    this.output = ''
    const capture = (chunk) => { this.output = (this.output + chunk.toString()).slice(-16_000) }
    this.child.stdout.on('data', capture)
    this.child.stderr.on('data', capture)
    this.child.on('message', (message) => {
      const request = this.pending.get(message.id)
      if (!request) return
      this.pending.delete(message.id)
      clearTimeout(request.timer)
      if (message.error) request.reject(new Error(message.error))
      else request.resolve(message.result)
    })
    this.exitPromise = new Promise((resolveExit) => {
      this.child.once('error', (error) => resolveExit({ error: error.message }))
      this.child.once('exit', (code, signal) => resolveExit({ code, signal }))
    }).then((result) => {
      this.exited = result
      for (const request of this.pending.values()) {
        clearTimeout(request.timer)
        request.reject(new Error('测试应用已退出：' + JSON.stringify(result)))
      }
      this.pending.clear()
      return result
    })
  }

  request(action, values = {}) {
    if (this.exited) return Promise.reject(new Error('测试应用已经退出：' + JSON.stringify(this.exited)))
    return new Promise((resolveRequest, reject) => {
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('等待测试应用响应超时：' + action))
      }, 5_000)
      this.pending.set(id, { resolve: resolveRequest, reject, timer })
      this.child.send({ id, action, ...values }, (error) => {
        if (!error) return
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      })
    })
  }

  async waitFor(predicate, description, timeout = 12_000) {
    const deadline = performance.now() + timeout
    let last
    while (performance.now() < deadline) {
      last = await this.request('status')
      if (predicate(last)) return last
      await delay(15)
    }
    throw new Error('等待' + description + '超时，最后状态：' + JSON.stringify(last))
  }

  async ready() {
    const status = await this.waitFor((s) => s.created && s.ready && s.visible, '主窗口启动')
    this.pid = status.pid
  }

  async choose(label) {
    // 等弹窗入场动画结束，点击位置与实际按钮一致。
    await delay(180)
    await this.request('click-dialog-button', { label })
  }

  async expectExit() {
    let result
    try {
      result = await withTimeout(this.exitPromise, 12_000, '等待应用退出超时')
    } catch (error) {
      const state = await this.request('status').catch(() => null)
      throw new Error(error.message + '，最后状态：' + JSON.stringify(state))
    }
    assert.deepEqual(result, { code: 0, signal: null })
  }

  async dispose() {
    try {
      if (!this.exited) {
        try { await this.request('stop') } catch {}
        try { await withTimeout(this.exitPromise, 4_000, '等待测试应用清理超时') } catch {}
        if (!this.exited) {
          this.child.kill('SIGKILL')
          await this.exitPromise
        }
      }
      if (this.output) log('测试应用输出：\n' + this.output)
    } finally {
      rmSync(this.baseDir, { recursive: true, force: true })
    }
  }
}

async function withApp(closeAction, fn) {
  const app = new TestApp(closeAction)
  try {
    await app.ready()
    await fn(app)
  } finally {
    await app.dispose()
  }
}

async function runUiTests() {
  await withApp('quit', async (app) => {
    await nativeInput(app.pid, 'shortcut')
    await app.expectExit()
    log('通过：退出设置使 Command + W 正常退出应用')
  })

  await withApp('ask', async (app) => {
    await nativeInput(app.pid, 'shortcut')
    await app.waitFor((s) => s.dialog && s.visible && s.dialogText.includes('关闭窗口'), '关闭询问')
    await app.choose('取消')
    await app.waitFor((s) => !s.dialog && s.visible, '取消关闭')
    log('通过：Command + W 显示询问，取消后窗口仍可见')

    await app.request('settings', { patch: { language: 'en' } })
    await nativeInput(app.pid, 'shortcut')
    await app.waitFor((s) => s.dialog && s.dialogText.includes('Close window'), '切换语言后的关闭询问')
    await app.choose('Cancel')
    await app.waitFor((s) => !s.dialog && s.visible, '取消关闭')
    log('通过：语言切换重建菜单后快捷键仍有效')

    await app.request('open-child')
    await app.waitFor((s) => s.childOpen, '辅助窗口出现')
    await nativeInput(app.pid, 'shortcut')
    await app.waitFor((s) => !s.childOpen && s.visible && !s.dialog, '只关闭辅助窗口')
    log('通过：辅助窗口聚焦时只关闭辅助窗口')

    await nativeInput(app.pid, 'shortcut')
    await app.waitFor((s) => s.dialog, '关闭询问')
    await app.choose('Run in background')
    await app.waitFor((s) => !s.visible && !s.dialog, '转入后台')
    await activate(app.pid)
    await app.waitFor((s) => s.visible, '重新激活后台窗口')
    log('通过：询问中选择后台运行，并重新打开窗口')

    await app.request('settings', { patch: { closeAction: 'background' } })
    await nativeInput(app.pid, 'shortcut')
    await app.waitFor((s) => !s.visible && !s.dialog, '按设置转入后台')
    await activate(app.pid)
    await app.waitFor((s) => s.visible, '重新激活后台窗口')
    log('通过：后台运行设置直接隐藏窗口，应用仍可重新打开')
  })

  await withApp('ask', async (app) => {
    await nativeInput(app.pid, 'shortcut')
    await app.waitFor((s) => s.dialog, '关闭询问')
    await app.choose('完全退出')
    await app.expectExit()
    log('通过：询问中选择完全退出')
  })

  await withApp('background', async (app) => {
    await nativeInput(app.pid, 'quit')
    await app.expectExit()
    log('通过：Command + Q 仍然退出应用')
  })
}

const percentile = (values, fraction) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * fraction) - 1]
}

async function runPerformanceTest() {
  await withApp('ask', async (app) => {
    const samples = { shortcut: [], button: [] }
    const automationSamples = { shortcut: [], button: [] }
    let undeliveredInputs = 0
    const measure = async (kind) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const before = await app.request('status')
        const start = performance.now()
        try {
          // 并行观察页面，避免把 osascript 退出的时间算进界面响应。
          const [input, observation] = await Promise.allSettled([
            nativeInput(app.pid, kind),
            app.waitFor((s) =>
              s.dialog && s.visible && s.closeEvents > before.closeEvents &&
              (kind !== 'shortcut' || s.shortcutEvents > before.shortcutEvents), kind + '触发关闭询问', 2_000)
          ])
          if (input.status === 'rejected') throw input.reason
          undeliveredInputs += input.value
          if (observation.status === 'rejected') throw observation.reason
          const after = observation.value
          const eventAt = kind === 'shortcut' ? after.lastShortcutAt : after.lastCloseAt
          assert(eventAt > 0 && after.observedAt >= eventAt, '缺少有效的系统事件时间')
          return { responseMs: after.observedAt - eventAt, automationMs: performance.now() - start }
        } catch (error) {
          const after = await app.request('status')
          const notDelivered = after.closeEvents === before.closeEvents &&
            (!after.focused || error.message.includes('window-test-not-frontmost') ||
              (kind === 'shortcut' && after.shortcutEvents === before.shortcutEvents))
          if (attempt === 2 || !notDelivered) {
            throw new Error(error.message + '；输入前：' + JSON.stringify(before) + '；输入后：' + JSON.stringify(after))
          }
          undeliveredInputs++
          log('测试窗口未收到输入，重试 ' + kind + '；当前焦点：' + after.focused)
        }
      }
      throw new Error('无法测量关闭响应')
    }
    for (let i = 0; i < 35; i++) {
      const order = i % 2 === 0 ? ['shortcut', 'button'] : ['button', 'shortcut']
      for (const kind of order) {
        const elapsed = await measure(kind)
        if (i >= 5) {
          samples[kind].push(Number(elapsed.responseMs.toFixed(2)))
          automationSamples[kind].push(Number(elapsed.automationMs.toFixed(2)))
        }
        await app.choose('取消')
        await app.waitFor((s) => !s.dialog && s.visible, '关闭询问消失')
      }
      if (i >= 5 && (i - 4) % 10 === 0) log('性能测量进度：' + (i - 4) + '/30')
    }
    const summary = Object.fromEntries(Object.entries(samples).map(([kind, values]) => [kind, {
      samplesMs: values,
      p50Ms: percentile(values, 0.5),
      p95Ms: percentile(values, 0.95)
    }]))
    const limitMs = Math.min(1_000, Math.max(500, 2 * summary.button.p95Ms))
    log('性能结果：' + JSON.stringify({
      warmupPerMethod: 5,
      measuredPerMethod: 30,
      measuredFrom: 'Electron 收到系统事件至检测到关闭询问',
      undeliveredInputs,
      summary,
      automationSamplesMs: automationSamples,
      limitMs
    }))
    assert(summary.shortcut.p95Ms <= limitMs, '快捷键 P95 ' + summary.shortcut.p95Ms + 'ms 超过 ' + limitMs + 'ms')
    log('通过：快捷键响应时间达标')
  })
}

log('开始 ' + mode + '；macOS ' + release() + '；架构 ' + arch() + '；Node ' + process.version)
try {
  await preflight()
  if (mode === 'test') await runUiTests()
  else await runPerformanceTest()
  log('全部通过；日志：' + logFile)
} catch (error) {
  log('失败：' + (error instanceof Error ? error.stack : String(error)))
  log('日志：' + logFile)
  process.exitCode = 1
}
