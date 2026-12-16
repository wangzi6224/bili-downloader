import { t, type Key } from '@shared/i18n'
import type { EnqueueRequest, MediaItem, TaskInfo, TaskStatus } from '@shared/types'
import { siteOf } from '@shared/site'
import { expandLazy } from './bili/lists'
import { youtube } from './youtube/service'
import { activeRevision, activeScope, authScope } from './auth/scope'
import type { DownloadManager } from './download/manager'
import type { VerificationOperation, VerificationRunner } from './verification'
import { send, showDialog } from './windows'

export async function prepareEnqueueItems(items: MediaItem[], ytAccount?: string, verifyRequest?: VerificationRunner): Promise<{ items: MediaItem[]; failed: MediaItem[]; note?: string }> {
  const revision = activeRevision()
  const scope = authScope()
  // YouTube 频道里的播放列表先展开成视频；剩下要展开的都是 B站的
  const ytExpanded = items.some((i) => i.lazy && siteOf(i) === 'youtube')
    ? await youtube().expand(items, verifyRequest ? { account: ytAccount ?? null, verifyRequest } : { account: ytAccount ?? null })
    : items
  const expanded = await expandLazy(ytExpanded, (done, total) => {
    if (!scope.background && revision === activeRevision() && scope.partition === activeScope().partition) {
      send('parse:progress', { done, total, title: t('misc.fetchingParts') })
    }
  })
  const failed = expanded.filter((i) => i.unavailable)
  return {
    items: expanded.filter((i) => !i.unavailable),
    failed,
    note: failed.length ? t('misc.partsUnavailable', { count: failed.length, reason: failed[0].unavailable! }) : undefined
  }
}

/**
 * 加入下载队列的统一入口（界面、订阅、MCP 共用）：
 * 列表里的视频先查出分P，失效的跳过并返回提示。
 */
export function makeEnqueue(manager: DownloadManager) {
  // 抖音条目不需要展开（列表里拿到的就是完整信息），expandLazy 只处理标了 lazy 的 B站条目
  return async (req: EnqueueRequest, beforeQueue?: () => void, verification?: VerificationOperation): Promise<string | undefined> => {
    const { items, note } = await prepareEnqueueItems(req.items, req.ytAccount, verification?.run)
    const ytAccount = verification ? verification.account() ?? undefined : req.ytAccount
    beforeQueue?.()
    const { skipped } = manager.enqueue({ ...req, items, ...(verification && { ytAccount }) })
    if (skipped.length) await showExisting(manager, new Set(skipped.map(s => s.taskId)), beforeQueue)
    return note
  }
}

const statusLabels: Record<TaskStatus, Key> = {
  queued: 'tasks.statusQueued', fetching: 'tasks.statusFetching', downloading: 'tasks.statusDownloading',
  merging: 'tasks.statusMerging', extras: 'tasks.statusExtras', processing: 'tasks.statusProcessing',
  paused: 'tasks.statusPaused', waitingAuth: 'tasks.statusWaitingAuth', error: 'tasks.statusError',
  unsupported: 'tasks.statusUnsupported', done: 'tasks.statusDone'
}
const resumable = (task: TaskInfo): boolean =>
  (task.status === 'paused' || task.status === 'error') && task.waitReason !== 'verify' && !task.processing?.manual

/** 只在手动提交时展示。批量操作不删除分片，重新下载仅允许明确选中的单个任务。 */
async function showExisting(manager: DownloadManager, ids: Set<string>, beforeQueue?: () => void): Promise<void> {
  const tasks = manager.list().filter(task => ids.has(task.id))
  if (!tasks.length) return
  const ready = new Set(tasks.filter(resumable).map(task => task.id))
  const buttons = ready.size ? [t('tasks.resume')] : []
  if (ready.size && tasks.length === 1) buttons.push(t('tasks.redownload'))
  buttons.push(t('tasks.cancel'))
  const detail = tasks.slice(0, 8).map(task =>
    t(task.retryAt ? 'tasks.statusRetrying' : statusLabels[task.status]) + ' · ' + task.title
  ).join('\n')
  const { response } = await showDialog({
    message: t('selection.existingTasks', { count: tasks.length }),
    detail: tasks.length > 8 ? detail + '\n…' : detail,
    buttons, cancelId: buttons.length - 1, defaultId: buttons.length - 1
  })
  if (response < 0 || response >= buttons.length - 1) return
  beforeQueue?.()
  // 弹窗期间可能已重试、完成或被删除，不能重启这些任务。
  const current = manager.list().filter(task => ready.has(task.id) && resumable(task))
  if (!current.length) return
  if (response === 0) manager.resumeMany(current.map(task => task.id))
  else if (tasks.length === 1) manager.redownload(current[0].id)
}
