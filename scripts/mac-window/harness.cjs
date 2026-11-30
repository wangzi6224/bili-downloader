// 测试启动器：加载真正的应用，只替换网络并通过 IPC 观察窗口。
const { app, BrowserWindow, Menu } = require('electron')
const { performance } = require('node:perf_hooks')

const dataDir = process.env.BILI_WINDOW_TEST_DATA
const mainEntry = process.env.BILI_WINDOW_TEST_MAIN
if (!dataDir || !mainEntry || !process.send) throw new Error('窗口测试必须由验收脚本启动，并使用独立数据目录')
app.setPath('userData', dataDir)

// 不访问真实账号、更新或网络；关闭流程使用正常的应用代码。
global.fetch = async (url) => {
  if (String(url).startsWith('https://api.bilibili.com/x/web-interface/nav')) {
    return new Response(JSON.stringify({ code: -101, message: '未登录' }), { headers: { 'content-type': 'application/json' } })
  }
  if (String(url).startsWith('https://api.bilibili.com/x/frontend/finger/spi')) {
    return new Response(JSON.stringify({ code: 0, data: { b_3: 'window-test', b_4: 'window-test' } }), {
      headers: { 'content-type': 'application/json' }
    })
  }
  throw new Error('窗口测试禁止联网: ' + String(url))
}

let main
let child
let closeEvents = 0
let shortcutEvents = 0
let lastCloseAt = 0
let lastShortcutAt = 0
const lifecycle = []
const inputs = []
for (const name of ['before-quit', 'will-quit', 'quit', 'window-all-closed']) {
  app.on(name, () => lifecycle.push(name))
}
app.on('browser-window-created', (_event, win) => {
  if (!main) {
    main = win
    win.on('close', () => {
      closeEvents++
      lastCloseAt = performance.now()
    })
    win.webContents.on('before-input-event', (_inputEvent, input) => {
      if (input.type === 'keyDown' && input.meta && !input.shift && !input.control && !input.alt && input.key.toLowerCase() === 'w') {
        shortcutEvents++
        lastShortcutAt = performance.now()
      }
      if (inputs.length >= 10) inputs.shift()
      inputs.push({ type: input.type, key: input.key, meta: input.meta, shift: input.shift, control: input.control, alt: input.alt })
    })
  }
})

const usable = (win) => win && !win.isDestroyed()
const uiState = `(() => {
  const roots = Array.from(document.querySelectorAll('.fixed.inset-0'));
  const modal = roots.find((root) => {
    const labels = Array.from(root.querySelectorAll('button'), (button) => button.textContent.trim());
    return labels.includes('后台运行') || labels.includes('Run in background');
  });
  return {
    ready: !!document.querySelector('#root')?.firstElementChild && !!window.api,
    dialog: !!modal,
    dialogText: modal?.innerText ?? '',
    bodyText: document.body.innerText.slice(0, 500)
  };
})()`

async function command(message) {
  if (message.action === 'status') {
    let ui = { ready: false, dialog: false, dialogText: '' }
    if (usable(main) && !main.webContents.isLoadingMainFrame()) {
      try {
        ui = await main.webContents.executeJavaScript(uiState)
      } catch {
        // 页面尚在加载时下一次轮询再读。
      }
    }
    const file = Menu.getApplicationMenu()?.items.find((item) => item.role?.toLowerCase() === 'filemenu')
    const close = file?.submenu?.items.find((item) => item.role?.toLowerCase() === 'close')
    return {
      pid: process.pid,
      created: !!main,
      visible: usable(main) ? main.isVisible() : false,
      focused: usable(main) ? main.isFocused() : false,
      childOpen: !!usable(child),
      closeEvents,
      shortcutEvents,
      lastCloseAt,
      lastShortcutAt,
      observedAt: performance.now(),
      lifecycle,
      inputs,
      menu: { file: !!file, close: !!close, accelerator: close?.accelerator, enabled: close?.enabled },
      ...ui
    }
  }
  if (message.action === 'settings') {
    if (!usable(main)) throw new Error('主窗口不存在')
    return main.webContents.executeJavaScript('window.api.settings.set(' + JSON.stringify(message.patch) + ')')
  }
  if (message.action === 'click-dialog-button') {
    if (!usable(main)) throw new Error('主窗口不存在')
    const expression = `(() => {
      const label = ${JSON.stringify(message.label)};
      const roots = Array.from(document.querySelectorAll('.fixed.inset-0'));
      const buttons = roots.flatMap((root) => Array.from(root.querySelectorAll('button')));
      const button = buttons.find((item) => item.textContent.trim() === label);
      if (!button) return { missing: true, labels: buttons.map((item) => item.textContent.trim()) };
      const rect = button.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`
    const point = await main.webContents.executeJavaScript(expression)
    if (point.missing) throw new Error('找不到按钮：' + message.label + '；当前弹窗按钮：' + JSON.stringify(point.labels))
    main.webContents.sendInputEvent({ type: 'mouseMove', ...point })
    main.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point })
    main.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point })
    return true
  }
  if (message.action === 'open-child') {
    if (!usable(main)) throw new Error('主窗口不存在')
    child = new BrowserWindow({ width: 400, height: 300, parent: main, show: false })
    await child.loadURL('data:text/html,<title>Window test child</title><p>Window test child</p>')
    child.show()
    app.focus({ steal: true })
    child.focus()
    return true
  }
  if (message.action === 'stop') {
    setImmediate(() => app.exit(0))
    return true
  }
  throw new Error('未知窗口测试操作：' + message.action)
}

process.on('message', async (message) => {
  try {
    process.send?.({ id: message.id, result: await command(message) })
  } catch (error) {
    process.send?.({ id: message.id, error: error instanceof Error ? error.stack : String(error) })
  }
})

require(mainEntry)
