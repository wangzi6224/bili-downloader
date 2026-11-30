import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeDecision, handleCloseRequest, quitWhenAllClosed, restoreBounds } from './windowState'

const builtIn = { x: 0, y: 0, width: 1440, height: 875 }
const external = { x: 1440, y: 0, width: 1920, height: 1055 }

describe('restoreBounds', () => {
  it('没有保存过就用默认位置和大小', () => {
    expect(restoreBounds(undefined, [builtIn])).toEqual({})
  })

  it('还在某块屏幕里（哪怕只露出一部分）就原样恢复', () => {
    const partly = { x: 1300, y: 100, width: 800, height: 600 }
    expect(restoreBounds(partly, [builtIn])).toBe(partly)
    const onExternal = { x: 2000, y: 50, width: 800, height: 600 }
    expect(restoreBounds(onExternal, [builtIn, external])).toBe(onExternal)
  })

  it('所在的显示器不在了就只沿用大小', () => {
    expect(restoreBounds({ x: 2000, y: 50, width: 800, height: 600 }, [builtIn])).toEqual({ width: 800, height: 600 })
  })

  it('只是贴着屏幕边缘不算在屏幕里', () => {
    expect(restoreBounds({ x: 1440, y: 0, width: 800, height: 600 }, [builtIn])).toEqual({ width: 800, height: 600 })
    expect(restoreBounds({ x: 0, y: -600, width: 800, height: 600 }, [builtIn])).toEqual({ width: 800, height: 600 })
  })
})

describe('closeDecision', () => {
  it.each([
    [{ quitting: true, crashed: false, action: 'ask' }, 'allow'],
    [{ quitting: false, crashed: true, action: 'background' }, 'allow'],
    [{ quitting: false, crashed: false, action: 'quit' }, 'quit'],
    [{ quitting: false, crashed: false, action: 'background' }, 'hide'],
    [{ quitting: false, crashed: false, action: 'ask' }, 'ask']
  ] as const)('%o → %s', (o, want) => {
    expect(closeDecision(o)).toBe(want)
  })
})

describe('handleCloseRequest', () => {
  afterEach(() => vi.useRealTimers())

  function actions(action: 'ask' | 'background' | 'quit', overrides: { quitting?: boolean; crashed?: boolean } = {}) {
    return {
      quitting: false,
      crashed: false,
      ...overrides,
      action,
      preventDefault: vi.fn(),
      quit: vi.fn(),
      hide: vi.fn(),
      ask: vi.fn()
    }
  }

  it('退出时先取消当前关闭事件，等事件处理完再退出', () => {
    vi.useFakeTimers()
    const o = actions('quit')
    handleCloseRequest(o)
    expect(o.preventDefault).toHaveBeenCalledOnce()
    expect(o.quit).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(o.quit).toHaveBeenCalledOnce()
    expect(o.hide).not.toHaveBeenCalled()
    expect(o.ask).not.toHaveBeenCalled()
  })

  it.each([
    ['background', 'hide'],
    ['ask', 'ask']
  ] as const)('%s 时取消关闭并执行 %s', (action, expected) => {
    const o = actions(action)
    handleCloseRequest(o)
    expect(o.preventDefault).toHaveBeenCalledOnce()
    expect(o[expected]).toHaveBeenCalledOnce()
    expect(o.quit).not.toHaveBeenCalled()
  })

  it.each([{ quitting: true }, { crashed: true }])('正在退出或页面崩溃时不拦截关闭：%o', (overrides) => {
    const o = actions('ask', overrides)
    handleCloseRequest(o)
    expect(o.preventDefault).not.toHaveBeenCalled()
    expect(o.ask).not.toHaveBeenCalled()
    expect(o.quit).not.toHaveBeenCalled()
    expect(o.hide).not.toHaveBeenCalled()
  })
})

describe('quitWhenAllClosed', () => {
  it.each([
    [{ isMac: false, mainClosed: true }, true],
    // 隐藏网页、登录窗口自己关掉时，后台运行的应用不能跟着退出
    [{ isMac: false, mainClosed: false }, false],
    [{ isMac: true, mainClosed: true }, false],
    [{ isMac: true, mainClosed: false }, false]
  ])('%o → %s', (o, want) => {
    expect(quitWhenAllClosed(o)).toBe(want)
  })
})
