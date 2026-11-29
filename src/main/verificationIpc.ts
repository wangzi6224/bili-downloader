import { handle } from './ipc'
import type { Verification } from './verification'

type YoutubeSource = { profile: string } | { cookies: string }

interface VerificationIpcDeps {
  verification: Verification
  openExternal: (url: string) => Promise<void>
  importYoutube: (source: YoutubeSource, account: string | null) => Promise<string>
  verifyDouyin: (account: string | null) => Promise<unknown>
}

export function registerVerificationIpc({ verification, openExternal, importYoutube, verifyDouyin }: VerificationIpcDeps): void {
  handle('verification:list', () => verification.list())
  handle('verification:reopen', (id: string) => verification.reopen(id))
  handle('verification:dismiss', (id: string) => verification.dismiss(id))
  handle('verification:cancelParsing', (id: string) => verification.cancelParsing(id))
  handle('verification:openYoutube', (id: string) => openExternal(verification.youtubePage(id)))
  handle('verification:confirmYoutube', (id: string, source: YoutubeSource) =>
    verification.confirm(id, 'youtube', (account) => importYoutube(source, account)))
  handle('verification:verifyDouyin', (id: string) => verification.confirm(id, 'douyin', async (account) => {
    await verifyDouyin(account)
    return account
  }))
}
