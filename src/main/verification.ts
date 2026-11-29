import { randomUUID } from 'node:crypto'
import { t } from '@shared/i18n'
import { siteItemUrl, siteOf } from '@shared/site'
import type { TaskInfo, VerificationRequest, VerificationSite } from '@shared/types'
import { parseYtInput, ytTargetUrl } from '@shared/ytUrl'
import { needsVerification, VerificationCanceledError } from './download/errors'

type Account = string | null
export type VerificationRunner = <T>(url: string | undefined, operation: (account: Account) => Promise<T>) => Promise<T>

export interface VerificationOperation {
  run: VerificationRunner
  account: () => Account
}

interface Waiter {
  resolve: (account: Account) => void
  reject: (error: Error) => void
}

interface Entry {
  request: VerificationRequest
  url?: string
  waiters: Set<Waiter>
  confirming?: Promise<void>
}

interface VerificationDeps {
  tasks: () => readonly TaskInfo[]
  changed: (requests: VerificationRequest[]) => void
  prompt: (request: VerificationRequest) => void
  resume: (site: VerificationSite, account: Account, nextAccount: Account) => void
}

const scope = (site: VerificationSite, account: Account): string => JSON.stringify([site, account])

export class Verification {
  private entries = new Map<string, Entry>()
  private seenTasks = new Set<string>()
  private removedScopes = new Set<string>()
  private youtubeGuestSession?: { account: string }
  private lastSnapshot = '[]'
  private parsingGeneration = 0

  constructor(private readonly deps: VerificationDeps) {}

  list(): VerificationRequest[] {
    return [...this.entries.values()]
      .filter(({ request, waiters }) => request.downloads || waiters.size)
      .map(({ request, waiters }) => ({ ...request, parsing: waiters.size }))
  }

  private changed(): void {
    const requests = this.list()
    const snapshot = JSON.stringify(requests)
    if (snapshot === this.lastSnapshot) return
    this.lastSnapshot = snapshot
    this.deps.changed(requests)
  }

  private entry(site: VerificationSite, account: Account, url: string | undefined, open: boolean, repeated: boolean): Entry {
    const key = scope(site, account)
    const existing = this.entries.get(key)
    if (existing) {
      existing.url ??= url
      return existing
    }
    const request = { id: randomUUID(), site, account, parsing: 0, downloads: 0, open, repeated }
    const created = { request, url, waiters: new Set<Waiter>() }
    this.entries.set(key, created)
    if (open) this.deps.prompt(request)
    return created
  }

  syncTasks(announce = true): void {
    for (const { request } of this.entries.values()) request.downloads = 0
    const live = new Set<string>()
    for (const task of this.deps.tasks()) {
      const site = siteOf(task)
      if (site === 'bili') continue
      if (task.status !== 'done' && task.status !== 'unsupported' && task.status !== 'paused') live.add(task.id)
      if (task.status !== 'waitingAuth' || task.waitReason !== 'verify') continue
      const account = (site === 'youtube' ? task.ytAccount : task.dyAccount) ?? null
      const repeated = this.seenTasks.has(task.id)
      const entry = this.entry(site, account, siteItemUrl(task.item), announce && !repeated, repeated)
      entry.request.downloads++
    }
    for (const id of this.seenTasks) if (!live.has(id)) this.seenTasks.delete(id)
    this.prune()
  }

  private prune(): void {
    for (const [key, entry] of this.entries) {
      if (!entry.request.downloads && !entry.waiters.size && !entry.confirming) this.entries.delete(key)
    }
    this.changed()
  }

  /** 批量解析保留进度，每次只重跑当前链接。访客导入账号后，后续链接用同一个账号。 */
  async operation<T>(site: VerificationSite, initial: Account, operation: (run: VerificationRunner, account: () => Account) => Promise<T>): Promise<T> {
    let account = initial
    const generation = this.parsingGeneration
    const check = (): void => {
      if (generation !== this.parsingGeneration || this.removedScopes.has(scope(site, account))) throw new VerificationCanceledError()
    }
    const run: VerificationRunner = async (url, attempt) => {
      let repeated = false
      for (;;) {
        check()
        const guestSession = this.youtubeGuestSession
        try {
          const result = await attempt(account)
          check()
          return result
        } catch (error) {
          if (!needsVerification(error)) throw error
          check()
          const verified = this.youtubeGuestSession
          if (site === 'youtube' && account === null && verified && guestSession !== verified) {
            account = verified.account
            repeated = true
            continue
          }
          const entry = this.entry(site, account, url, !repeated, repeated)
          account = await new Promise<Account>((resolve, reject) => {
            entry.waiters.add({ resolve, reject })
            this.changed()
          })
          repeated = true
        }
      }
    }
    check()
    return operation(run, () => {
      check()
      return account
    })
  }

  run<T>(site: VerificationSite, account: Account, url: string | undefined, operation: (account: Account) => Promise<T>): Promise<T> {
    return this.operation(site, account, (run) => run(url, operation))
  }

  private find(id: string): Entry | undefined {
    return [...this.entries.values()].find((entry) => entry.request.id === id)
  }

  reopen(id: string): void {
    const entry = this.find(id)
    if (!entry) return
    // 手动打开的请求优先，其他待验证的请求仍留在列表里
    for (const other of this.entries.values()) other.request.open = other === entry
    this.changed()
  }

  dismiss(id: string): void {
    const entry = this.find(id)
    if (!entry || entry.confirming) return
    entry.request.open = false
    this.changed()
  }

  cancelParsing(id: string): void {
    const entry = this.find(id)
    if (!entry) return
    for (const waiter of entry.waiters) waiter.reject(new VerificationCanceledError())
    entry.waiters.clear()
    this.prune()
  }

  cancelAllParsing(): void {
    this.parsingGeneration++
    for (const { request } of this.entries.values()) this.cancelParsing(request.id)
  }

  cancelScope(site: VerificationSite, account: string): void {
    const key = scope(site, account)
    this.removedScopes.add(key)
    if (site === 'youtube' && this.youtubeGuestSession?.account === account) this.youtubeGuestSession = undefined
    const entry = this.entries.get(key)
    if (entry) {
      this.cancelParsing(entry.request.id)
      this.entries.delete(key)
    }
    this.syncTasks()
  }

  private request(id: string, site: VerificationSite): Entry {
    const entry = this.find(id)
    if (!entry || entry.request.site !== site) throw new Error(t('download.verificationFinished'))
    return entry
  }

  youtubePage(id: string): string {
    const { url } = this.request(id, 'youtube')
    const target = parseYtInput(url ?? '')
    return target ? ytTargetUrl(target) : 'https://www.youtube.com/'
  }

  async confirm(id: string, site: VerificationSite, verify: (account: Account) => Promise<Account>): Promise<void> {
    this.syncTasks()
    const entry = this.request(id, site)
    if (entry.confirming) return entry.confirming
    const { account } = entry.request
    const pending = verify(account).then((nextAccount) => {
      if (this.find(id)) this.complete(site, account, nextAccount)
    }).finally(() => {
      entry.confirming = undefined
      this.prune()
    })
    entry.confirming = pending
    return pending
  }

  complete(site: VerificationSite, account: Account, nextAccount: Account = account): void {
    const key = scope(site, account)
    if (this.removedScopes.has(key) || this.removedScopes.has(scope(site, nextAccount))) return
    if (site === 'youtube' && account === null && nextAccount !== null) this.youtubeGuestSession = { account: nextAccount }
    const entry = this.entries.get(key)
    this.entries.delete(key)
    for (const task of this.deps.tasks()) {
      if (task.status !== 'waitingAuth' || task.waitReason !== 'verify' || siteOf(task) !== site) continue
      if (((site === 'youtube' ? task.ytAccount : task.dyAccount) ?? null) === account) this.seenTasks.add(task.id)
    }
    this.deps.resume(site, account, nextAccount)
    for (const waiter of entry?.waiters ?? []) waiter.resolve(nextAccount)
    this.syncTasks()
  }
}
