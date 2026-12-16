const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { app, BrowserWindow, ipcMain, nativeTheme, screen } = require('electron')
const { fixtures, link, titles } = require('./ui-fixture.cjs')
const { version: appVersion } = require('../package.json')

const perf = process.argv.includes('--perf')
const option = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined
const renderer = resolve(option('--renderer') ?? join(__dirname, '../out/renderer'))
const preload = resolve(option('--preload') ?? join(__dirname, '../out/preload/index.js'))
const screenshots = resolve(option('--screenshots') ?? join(__dirname, '../out/ui-review'))
const userData = mkdtempSync(join(tmpdir(), 'bili-ui-check-'))
app.setPath('userData', userData)

let win
const run = (fn, ...args) => win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`)
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

async function until(fn, ...args) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const result = await run(fn, ...args)
    if (result) return result
    await wait(50)
  }
  throw new Error(`等待界面超时 ${fn} ${JSON.stringify(args)}`)
}

async function click(selector, label) {
  const point = await until((query, name) => {
    const target = [...document.querySelectorAll(query)].find((el) => el.getClientRects().length && (
      name === null || [el.getAttribute('aria-label'), el.textContent.trim(), el.querySelector('span')?.textContent.trim()].includes(name)
    ))
    if (!target) return false
    target.scrollIntoView({ block: 'nearest' })
    const { x, y, width, height } = target.getBoundingClientRect()
    return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
  }, selector, label)
  const mouse = { ...point, button: 'left', clickCount: 1 }
  win.webContents.sendInputEvent({ type: 'mouseMove', ...point })
  win.webContents.sendInputEvent({ type: 'mouseDown', ...mouse })
  win.webContents.sendInputEvent({ type: 'mouseUp', ...mouse })
}

function key(keyCode, modifiers = []) {
  for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode, modifiers })
}

async function screenshot(name) {
  await wait(260)
  const image = await win.capturePage()
  assert.equal(image.isEmpty(), false, `截图 ${name} 为空`)
  mkdirSync(screenshots, { recursive: true })
  writeFileSync(join(screenshots, `${name}.png`), image.toPNG())
}

async function checkLayout(width, height) {
  win.setContentSize(width, height)
  const layout = await until((targetWidth, targetHeight) => {
    if (innerWidth !== targetWidth || innerHeight !== targetHeight) return false
    const main = document.querySelector('main')
    return { window: document.documentElement.scrollWidth, main: main.scrollWidth - main.clientWidth }
  }, width, height)
  assert.ok(layout.window <= width + 1 && layout.main <= 1, `${width} × ${height} 内容横向溢出 ${JSON.stringify(layout)}`)
}

async function checkQueueActions(name) {
  const point = await until(() => {
    const row = document.querySelector('.queue-actions button[aria-label="转换格式"]')?.closest('.media-row')
    if (!row) return false
    row.scrollIntoView({ block: 'nearest' })
    const rect = row.querySelector('.queue-status').getBoundingClientRect()
    return { x: Math.round(rect.left + 8), y: Math.round(rect.top + rect.height / 2) }
  })
  win.focus()
  for (let dx = 0; dx < 4; dx++) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x + dx, y: point.y })
    await wait(80)
  }
  await until(() => {
    const button = document.querySelector('.queue-actions button[aria-label="转换格式"]')
    return button.closest('.media-row').matches(':hover') && getComputedStyle(button.parentElement).opacity === '1'
  })
  const bounds = await run(() => {
    const actions = document.querySelector('.queue-actions button[aria-label="转换格式"]').closest('.queue-actions')
    const row = actions.closest('.media-row')
    const buttons = [...actions.querySelectorAll('button')].map(b => b.getBoundingClientRect())
    const status = row.querySelector('.queue-status').getBoundingClientRect()
    return {
      labelFits: [...actions.querySelectorAll('button span')].some(el =>
        el.textContent === '转换格式' && el.scrollWidth <= el.clientWidth),
      count: buttons.length, gap: buttons[0].left - status.right,
      fits: buttons[0].left >= actions.getBoundingClientRect().left && buttons.at(-1).right <= row.getBoundingClientRect().right,
      separated: buttons.every((b, i) => b.width >= 28 && (!i || b.left >= buttons[i - 1].right + 2)),
      aligned: [...document.querySelectorAll('.queue-status')].every(el => Math.abs(el.getBoundingClientRect().right - status.right) < 1)
    }
  })
  console.log(name, bounds)
  assert.equal(bounds.count, 5)
  assert.ok(bounds.labelFits && bounds.gap >= 12 && bounds.fits && bounds.separated && bounds.aligned, '操作按钮必须在操作栏内，不能挤入状态列')
  await screenshot(name)
  win.webContents.sendInputEvent({ type: 'mouseMove', x: 100, y: 100 })
}

async function smoke(calls) {
  const browser = win.webContents
  const input = 'input.link-field'
  const search = 'input[placeholder="搜索标题、合集、BV 号"]'
  const button = 'button'
  const nav = 'aside button'
  const brand = (value) => until((site) => document.documentElement.dataset.brand === site, value)
  const contents = (selector, text) => until((query, value) => document.querySelector(query)?.textContent.includes(value), selector, text)

  await checkLayout(1100, 760)
  assert.equal(await run(() => getComputedStyle(document.querySelector('.media-cover')).width), '128px')
  assert.equal(await run(() => getComputedStyle(document.querySelector('.media-title')).webkitLineClamp), '2')
  await click(input)
  await until(selector => document.activeElement?.matches(selector), input)
  await run(() => document.activeElement.select())
  await browser.insertText(link)
  await run(() => document.activeElement.blur())
  await screenshot('queue-light')
  await checkQueueActions('queue-actions-light')
  await checkLayout(900, 600)
  const youtubeLabelFits = () => run(() => {
    const radio = [...document.querySelectorAll('[role="radio"]')].find((element) => element.textContent === 'YouTube')
    const label = radio.firstElementChild.getBoundingClientRect()
    const button = radio.getBoundingClientRect()
    return label.left >= button.left + 4 && label.right <= button.right - 4
  })
  assert.ok(await youtubeLabelFits(), 'YouTube 未选中时应能显示完整名称')
  assert.equal(await run(() => getComputedStyle(document.querySelector('.media-cover')).width), '112px')
  const titleHeight = await run((title) => [...document.querySelectorAll('.media-title')]
    .find((el) => el.textContent === title).getBoundingClientRect().height, titles[3])
  assert.equal(titleHeight, 40, '窄窗口下长片名应显示两行')

  await click('button[aria-expanded="false"]', '展开')
  await until(() => Boolean(document.querySelector('.media-cover--compact')))
  await click(search)
  await until(selector => document.activeElement?.matches(selector), search)
  await run(() => document.activeElement.select())
  await browser.insertText(titles[0])
  await until(() => document.querySelectorAll('.media-row').length === 1)
  await click('.media-row button', '暂停')
  await contents('.media-row', '已暂停')
  assert.deepEqual(calls.find(({ channel }) => channel === 'dl:pause')?.args, ['bili-0'])
  await click(search)
  await run((selector) => document.querySelector(selector).select(), search)
  key('Backspace')
  await until(() => document.querySelectorAll('.media-row').length > 1)

  for (const [label, site, accent] of [['YouTube', 'youtube', '#bd1833'], ['抖音', 'douyin', '#076b67'], ['B站', 'bili', '#b92d5a']]) {
    await click('button[role="radio"]', label)
    await brand(site)
    if (site === 'youtube') assert.ok(await youtubeLabelFits(), 'YouTube 选中加粗时应能显示完整名称')
    assert.equal(await run(() => getComputedStyle(document.documentElement).getPropertyValue('--accent-fill').trim()), accent)
    await checkLayout(900, 600)
  }
  assert.equal(await run((selector) => [...document.querySelectorAll(selector)].find((el) => el.getClientRects().length).value, input), link)
  await click(button, '解析')
  await contents('[role="dialog"]', '十大产业纪录片')
  await until(() => {
    const dialog = document.querySelector('[role="dialog"]')
    return [...dialog.querySelectorAll('button')].some((el) => {
      if (!/^下载\s*6\s*项$/.test(el.textContent.trim())) return false
      const rect = el.getBoundingClientRect()
      return rect.bottom <= innerHeight && rect.right <= innerWidth && !el.disabled
    })
  })
  await screenshot('selection-light-900')
  key('Escape')
  await until(() => !document.querySelector('[role="dialog"]'))
  assert.deepEqual(calls.find(({ channel }) => channel === 'parse')?.args, [link])

  await click(nav, '订阅与收藏')
  await contents('main', '十大产业纪录片')
  await checkLayout(900, 600)
  await screenshot('subscriptions-light-900')
  await click(nav, '解析记录')
  await contents('main', titles[0])
  await screenshot('history-light-900')
  await click(nav, '设置')
  await click(button, '深色')
  await until(() => matchMedia('(prefers-color-scheme: dark)').matches)
  await checkLayout(900, 600)
  await screenshot('settings-dark-900')
  await click(nav, '下载')
  await contents('main', titles[0])
  await checkLayout(1100, 760)
  await checkLayout(900, 600)
  await run(() => document.activeElement.blur())
  await screenshot('queue-dark-900')
  await checkQueueActions('queue-actions-dark-900')

  win.focus()
  await click(input)
  await until((selector) => document.activeElement?.matches(selector), input)
  browser.debugger.attach('1.3')
  const tab = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: process.platform === 'darwin' ? 48 : 9 }
  await browser.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...tab })
  await browser.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...tab })
  const focus = await run(() => {
    const element = document.activeElement
    const style = getComputedStyle(element)
    return {
      tag: element.tagName, title: element.getAttribute('title'), link: element.matches('input.link-field'),
      visible: element.matches(':focus-visible'), outline: style.outlineWidth, shadow: style.boxShadow
    }
  })
  assert.ok(!focus.link && focus.visible && (focus.outline === '2px' || focus.tag === 'INPUT' && focus.shadow !== 'none'), `Tab 焦点样式 ${JSON.stringify(focus)}`)
  await browser.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-reduced-transparency', value: 'reduce' }
  ] })
  await until(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  if (process.platform === 'darwin') {
    await until(() => getComputedStyle(document.body).backgroundColor === getComputedStyle(document.querySelector('.app-sidebar')).backgroundColor)
  }
  await click('button[role="radio"]', 'YouTube')
  await brand('youtube')
  assert.equal(await run(() => document.querySelector('main').getAnimations().length), 0, '减少动态效果下平台切换应即时完成')
  browser.debugger.detach()
  // 在 macOS 上也验证非 macOS 使用的 CSS 分支，原生窗口仍由各平台分别验收。
  await run(async () => {
    const root = document.documentElement
    const saved = root.dataset.platform
    for (const platform of ['win32', 'linux']) {
      root.dataset.platform = platform
      const sidebar = document.querySelector('.app-sidebar')
      await Promise.all([document.body, sidebar].flatMap(el => el.getAnimations())
        .filter(animation => animation.transitionProperty === 'background-color')
        .map(animation => animation.finished.catch(() => {})))
      const background = getComputedStyle(document.querySelector('.app-sidebar')).backgroundColor
      if (background !== getComputedStyle(document.body).backgroundColor || background === 'rgba(0, 0, 0, 0)') {
        throw new Error(`${platform} 侧栏应使用实色背景`)
      }
    }
    root.dataset.platform = saved
  })
  console.log(`桌面交互通过（${process.platform}，${process.versions.electron}），截图 ${screenshots}`)
}

async function performance(tasks) {
  const display = screen.getDisplayMatching(win.getBounds()).displayFrequency
  const expectedRefresh = option('--refresh')
  if (expectedRefresh !== undefined) {
    assert.ok(Math.abs(display - Number(expectedRefresh)) < 0.2, `当前显示器为 ${display} Hz，预期 ${expectedRefresh} Hz`)
  }
  const frames = []
  const bounds = await until(() => {
    const node = [...document.querySelectorAll('main div')].find((el) =>
      getComputedStyle(el).overflowY === 'auto' && el.scrollHeight > el.clientHeight && el.clientHeight > 0)
    const rect = node?.getBoundingClientRect()
    return rect && { x: Math.round(rect.x + rect.width * 0.75), y: Math.round(rect.y + rect.height * 0.5) }
  })
  let revision = 0
  const onProgress = () => {
    revision++
    win.webContents.send('dl:update', tasks.map((task) => task.status === 'downloading'
      ? { ...task, downloaded: 290_000 + (revision % 16) * 21_000 }
      : task))
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    await run(() => {
      const el = [...document.querySelectorAll('main div')].find((node) =>
        getComputedStyle(node).overflowY === 'auto' && node.scrollHeight > node.clientHeight && node.clientHeight > 0)
      el.scrollTop = 0
    })
    await wait(300)
    const start = revision
    const progress = setInterval(onProgress, 1000)
    const scrolling = setInterval(() => win.webContents.sendInputEvent({ type: 'mouseWheel', ...bounds, deltaY: -145, canScroll: true }), 32)
    try {
      const result = await run((pos) => new Promise((done) => {
        const node = document.elementsFromPoint(pos.x, pos.y).find((el) =>
          getComputedStyle(el).overflowY === 'auto' && el.scrollHeight > el.clientHeight)
        const intervals = []
        let first
        let previous
        function sample(time) {
          first ??= time
          if (previous !== undefined) intervals.push(time - previous)
          previous = time
          if (time - first < 5200) requestAnimationFrame(sample)
          else done({ intervals, distance: node?.scrollTop ?? 0 })
        }
        requestAnimationFrame(sample)
      }), bounds)
      assert.ok(result.distance > 500, `队列实际滚动距离 ${result.distance}`)
      assert.ok(revision - start >= 5, '每轮至少收到 5 次进度更新')
      const sorted = result.intervals.sort((a, b) => a - b)
      frames.push({ p95: sorted[Math.ceil(sorted.length * 0.95) - 1], median: median(sorted), samples: sorted.length, scroll: result.distance })
    } finally {
      clearInterval(progress)
      clearInterval(scrolling)
    }
  }
  const p95Median = median(frames.map(({ p95 }) => p95))
  console.log(JSON.stringify({ renderer, platform: process.platform, electron: process.versions.electron, display, p95Median, frames }, null, 2))
  assert.ok(p95Median <= 33.4, `P95 中位数 ${p95Median} ms 超过 33.4 ms`)
  const baseline = option('--baseline-p95')
  if (baseline !== undefined) assert.ok(p95Median <= Number(baseline) * 1.1, `P95 中位数 ${p95Median} ms 比基线 ${baseline} ms 增加超过 10%`)
}

async function main() {
  const { settings, tasks, parsed, records, subscriptions } = fixtures(perf ? 300 : 6)
  const calls = []
  const handlers = {
    'settings:get': () => settings,
    'settings:set': (patch) => {
      Object.assign(settings, patch)
      nativeTheme.themeSource = settings.theme
      return settings
    },
    'i18n:get': () => 'zh-CN',
    'verification:list': () => [],
    'dl:list': () => tasks,
    'dl:pause': (id) => {
      tasks.find((task) => task.id === id).status = 'paused'
      win.webContents.send('dl:update', tasks)
    },
    'auth:check': () => ({ loggedIn: false }),
    'auth:accounts': () => ({ accounts: [], legacyCount: 0 }),
    'update:state': () => ({ state: 'idle', current: appVersion }),
    'yt:accounts': () => ({ accounts: [] }),
    'yt:engine:status': () => ({ state: 'ready' }),
    'dy:accounts': () => ({ accounts: [] }),
    'dy:status': () => [],
    'wm:ai:status': () => ({ state: 'ready' }),
    'clipboard:read': () => '',
    parse: () => parsed,
    streamInfo: () => ({
      qualities: [[80, '1080P 高清'], [64, '720P 高清'], [32, '480P 清晰']].map(([qn, label]) => (
        { qn, label, needVip: false, needLogin: false, codecs: ['avc', 'hevc'] }
      )),
      audios: [{ id: '192k', label: '192K AAC', available: true }],
      hasAudio: true
    }),
    'history:downloadedKeys': () => [],
    'history:parses': () => records,
    'subs:list': () => subscriptions,
    'shell:showInFolder': () => undefined
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (_event, ...args) => {
      calls.push({ channel, args })
      return { ok: true, data: handler(...args) }
    })
  }
  const mac = process.platform === 'darwin'
  nativeTheme.themeSource = 'light'
  win = new BrowserWindow({
    width: 1100, height: 760, minWidth: 900, minHeight: 600, useContentSize: true, show: false,
    ...(mac && { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 }, vibrancy: 'sidebar', visualEffectState: 'followWindow', backgroundColor: '#00000000' }),
    webPreferences: { preload, sandbox: true, contextIsolation: true, backgroundThrottling: false }
  })
  // 样张文本由 insertText 写入，隔离验收窗口获得焦点时外部键盘的可打印字符。
  win.webContents.on('before-input-event', (event, input) => {
    if (input.key.length === 1) event.preventDefault()
  })
  const errors = []
  win.webContents.on('console-message', (e) => {
    if (e.level !== 'error') return
    errors.push(e.message)
    console.error(e.message)
  })
  win.webContents.on('preload-error', (_event, path, error) => console.error(path, error))
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  await win.loadFile(join(renderer, 'index.html'))
  win.show()
  win.focus()
  await until((title) => document.querySelector('main')?.textContent.includes(title), titles[0])
  if (perf) await performance(tasks)
  else await smoke(calls)
  assert.deepEqual(errors, [], '渲染器错误')
}

const timeout = setTimeout(() => {
  console.error('桌面验收超过 2 分钟')
  app.exit(1)
}, 120_000)
app.whenReady().then(main).then(
  () => { clearTimeout(timeout); app.quit() },
  (error) => { clearTimeout(timeout); console.error(error); app.exit(1) }
)
app.on('will-quit', () => rmSync(userData, { recursive: true, force: true }))
