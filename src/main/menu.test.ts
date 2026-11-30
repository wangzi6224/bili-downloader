import { describe, expect, it } from 'vitest'
import { t } from '@shared/i18n'
import { platformMenu } from './menu'

describe('platformMenu', () => {
  it('macOS 使用带关闭当前窗口命令的系统文件菜单', () => {
    expect(platformMenu(true).map((item) => item.role)).toEqual(['appMenu', 'fileMenu', 'editMenu', 'viewMenu', 'windowMenu'])
  })

  it('其他平台保留本地化菜单和 Ctrl+Q 退出', () => {
    const [file, edit, view] = platformMenu(false)
    expect([file.label, edit.label, view.label]).toEqual([t('menu.file'), t('menu.edit'), t('menu.view')])
    expect(file.submenu).toEqual([{ label: t('menu.quit'), role: 'quit', accelerator: 'CmdOrCtrl+Q' }])
    expect(edit.submenu).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'copy' }), expect.objectContaining({ role: 'paste' })]))
    expect(view.submenu).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'togglefullscreen' })]))
  })
})
