// @vitest-environment jsdom
import { act, createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { VerificationRequest } from '@shared/types'
import { click, getButton, mount, type Mounted } from './testDom'

const api = {
  verification: {
    reopen: vi.fn(async () => {}), dismiss: vi.fn(async () => {}), cancelParsing: vi.fn(async () => {}),
    openYoutube: vi.fn(async () => {}), confirmYoutube: vi.fn(async () => {}), verifyDouyin: vi.fn(async () => {})
  },
  yt: { listBrowsers: vi.fn(async () => [{ id: 'chrome::Default', profile: 'Default', browser: 'Chrome', hasBiliLogin: true }]) }
}
Object.defineProperty(window, 'api', { value: api, configurable: true })
const { useStore } = await import('../store')
const { VerificationBanners, VerificationPrompt } = await import('./VerificationDialog')
const request: VerificationRequest = {
  id: 'pending', site: 'youtube', account: null, parsing: 1, downloads: 1, open: true, repeated: false
}

let ui: Mounted
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  useStore.setState({ verification: [request], lang: 'zh-CN' })
  ui = mount()
})

afterEach(() => {
  ui.unmount()
  vi.unstubAllGlobals()
})

it('确认后才打开 YouTube 官网，返回时选择浏览器继续', async () => {
  await ui.render(createElement(VerificationPrompt))
  expect(ui.container.textContent).toContain('YouTube 要求完成验证')
  expect(api.verification.openYoutube).not.toHaveBeenCalled()
  await click(getButton(ui.container, '去验证'))
  expect(api.verification.openYoutube).toHaveBeenCalledExactlyOnceWith('pending')
  await click(getButton(ui.container, '我已验证，继续'))
  expect(ui.container.textContent).toContain('Chrome')
  await click(getButton(ui.container, '导入'))
  expect(api.verification.confirmYoutube).toHaveBeenCalledExactlyOnceWith('pending', { profile: 'chrome::Default' })
})

it('稍后处理保留入口，重复挑战可以重新打开或取消解析', async () => {
  await ui.render(createElement(VerificationPrompt))
  await click(getButton(ui.container, '稍后处理'))
  expect(api.verification.dismiss).toHaveBeenCalledWith('pending')
  await act(async () => useStore.setState({ verification: [{ ...request, open: false, repeated: true }] }))
  await ui.render(createElement(VerificationBanners, { site: 'youtube' }))
  expect(ui.container.textContent).toContain('平台仍要求验证')
  await click(getButton(ui.container, '去验证'))
  expect(api.verification.reopen).toHaveBeenCalledWith('pending')
  await act(async () => useStore.setState({ verification: [request] }))
  await ui.render(createElement(VerificationPrompt))
  await click(getButton(ui.container, '取消解析'))
  expect(api.verification.cancelParsing).toHaveBeenCalledWith('pending')
})

it('抖音继续使用内置验证窗口', async () => {
  useStore.setState({ verification: [{ ...request, site: 'douyin' }] })
  await ui.render(createElement(VerificationPrompt))
  await click(getButton(ui.container, '去验证'))
  expect(api.verification.verifyDouyin).toHaveBeenCalledExactlyOnceWith('pending')
  expect(api.verification.openYoutube).not.toHaveBeenCalled()
})
