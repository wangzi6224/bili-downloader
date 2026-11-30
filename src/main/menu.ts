import { t } from '@shared/i18n'

/** macOS 使用系统原生菜单；其他平台的菜单文字跟随应用语言。 */
export function platformMenu(isMac: boolean): Electron.MenuItemConstructorOptions[] {
  if (isMac) return [{ role: 'appMenu' }, { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]

  return [
    // Electron 在 Windows 上不给 quit 绑快捷键，设置页里写着 Ctrl+Q。
    { label: t('menu.file'), submenu: [{ label: t('menu.quit'), role: 'quit', accelerator: 'CmdOrCtrl+Q' }] },
    {
      label: t('menu.edit'),
      submenu: [
        { label: t('menu.undo'), role: 'undo' },
        { label: t('menu.redo'), role: 'redo' },
        { type: 'separator' },
        { label: t('menu.cut'), role: 'cut' },
        { label: t('menu.copy'), role: 'copy' },
        { label: t('menu.paste'), role: 'paste' },
        { label: t('menu.selectAll'), role: 'selectAll' }
      ]
    },
    {
      label: t('menu.view'),
      submenu: [
        { label: t('menu.reload'), role: 'reload' },
        { label: t('menu.forceReload'), role: 'forceReload' },
        { label: t('menu.devTools'), role: 'toggleDevTools' },
        { type: 'separator' },
        { label: t('menu.actualSize'), role: 'resetZoom' },
        { label: t('menu.zoomIn'), role: 'zoomIn' },
        { label: t('menu.zoomOut'), role: 'zoomOut' },
        { type: 'separator' },
        { label: t('menu.fullscreen'), role: 'togglefullscreen' }
      ]
    }
  ]
}
