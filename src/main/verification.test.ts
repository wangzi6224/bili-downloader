import { describe, expect, it, vi } from 'vitest'
import type { ParseResult, TaskInfo } from '@shared/types'
import { resolveBatch } from './bili/resolve'
import { NeedsUserError } from './download/errors'
import { Verification } from './verification'

const challenge = () => new NeedsUserError('verify me', 'verify')
const video = 'https://youtu.be/dQw4w9WgXcQ'
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const waiting = (id: string, ytAccount?: string) => ({
  id, ytAccount, status: 'waitingAuth', waitReason: 'verify', item: { kind: 'youtube', ytId: 'dQw4w9WgXcQ' }
}) as TaskInfo

function make() {
  const tasks: TaskInfo[] = []
  const changed = vi.fn()
  const prompt = vi.fn()
  const resume = vi.fn((site, account, next) => {
    for (const task of tasks) {
      if (site !== 'youtube' || (task.ytAccount ?? null) !== account || task.waitReason !== 'verify') continue
      if (task.status === 'waitingAuth') task.status = 'queued'
      task.waitReason = undefined
      task.ytAccount = next ?? undefined
    }
  })
  const verification = new Verification({ tasks: () => tasks, changed, prompt, resume })
  return { verification, tasks, changed, prompt, resume }
}

describe('Verification', () => {
  it('合并同一访客会话的下载和解析，验证后用导入的账号继续', async () => {
    const { verification, tasks, prompt, resume } = make()
    const parse = vi.fn<(account: string | null) => Promise<string>>()
      .mockRejectedValueOnce(challenge()).mockResolvedValueOnce('parsed')
    const result = verification.run('youtube', null, video, parse)
    tasks.push(waiting('guest'), waiting('another', 'other'))
    verification.syncTasks()
    await vi.waitFor(() => expect(verification.list()[0]).toMatchObject({ parsing: 1, downloads: 1, open: true }))
    const request = verification.list()[0]
    expect(prompt).toHaveBeenCalledTimes(2)
    expect(verification.youtubePage(request.id)).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    await verification.confirm(request.id, 'youtube', async () => 'imported')
    expect(await result).toBe('parsed')
    expect(parse.mock.calls).toEqual([[null], ['imported']])
    expect(resume).toHaveBeenCalledExactlyOnceWith('youtube', null, 'imported')
    expect(verification.list()).toEqual([expect.objectContaining({ account: 'other', downloads: 1 })])
  })

  it('批量保留前面已解析的条目，到验证后重试当前链接', async () => {
    const { verification } = make()
    const result: ParseResult = { kind: 'youtube', title: 'video', cover: '', groups: [], defaultSelected: [] }
    const parse = vi.fn().mockResolvedValueOnce(result).mockRejectedValueOnce(challenge()).mockResolvedValue(result)
    const batch = verification.operation('youtube', 'same', (run) =>
      resolveBatch(['a', video, 'c'], undefined, (input) => run(input, (account) => parse(input, account))))
    await vi.waitFor(() => expect(verification.list()).toHaveLength(1), { timeout: 1500 })
    const request = verification.list()[0]
    verification.dismiss(request.id)
    expect(verification.list()[0].open).toBe(false)
    verification.reopen(request.id)
    expect(verification.list()[0].open).toBe(true)
    await verification.confirm(request.id, 'youtube', async () => 'same')
    expect((await batch).groups).toHaveLength(3)
    expect(parse.mock.calls).toEqual([['a', 'same'], [video, 'same'], [video, 'same'], ['c', 'same']])
  })

  it('重复要求验证时保留入口，等用户再次操作，取消后结束解析', async () => {
    const { verification, prompt } = make()
    const parse = vi.fn(async () => { throw challenge() })
    const result = verification.run('youtube', 'same', video, parse)
    const canceled = expect(result).rejects.toMatchObject({ name: 'VerificationCanceledError' })
    await vi.waitFor(() => expect(verification.list()).toHaveLength(1))
    await verification.confirm(verification.list()[0].id, 'youtube', async () => 'same')
    await vi.waitFor(() => expect(verification.list()[0]).toMatchObject({ open: false, repeated: true }))
    expect(parse).toHaveBeenCalledTimes(2)
    expect(prompt).toHaveBeenCalledTimes(1)
    verification.cancelParsing(verification.list()[0].id)
    await canceled
    expect(verification.list()).toEqual([])
  })

  it('重启恢复和下载再次被拦只显示等待入口', async () => {
    const { verification, tasks, prompt } = make()
    const task = waiting('saved')
    tasks.push(task)
    verification.syncTasks(false)
    const request = verification.list()[0]
    expect(request.open).toBe(false)
    await verification.confirm(request.id, 'youtube', async () => 'imported')
    task.status = 'waitingAuth'
    task.waitReason = 'verify'
    verification.syncTasks()
    expect(verification.list()[0]).toMatchObject({ open: false, repeated: true, account: 'imported' })
    tasks.pop()
    verification.syncTasks()
    expect(verification.list()).toEqual([])
    expect(prompt).not.toHaveBeenCalled()
  })

  it('验证失败保留等待，验证成功前不启动原请求', async () => {
    const { verification, tasks, resume } = make()
    tasks.push(waiting('bound', 'bound'))
    verification.syncTasks()
    const request = verification.list()[0]
    await expect(verification.confirm(request.id, 'youtube', async () => { throw new Error('mismatch') })).rejects.toThrow('mismatch')
    expect(verification.list()).toEqual([request])
    expect(resume).not.toHaveBeenCalled()
    await expect(verification.confirm(request.id, 'douyin', async () => null)).rejects.toThrow()
  })

  it('导入进行中不会启动第二次导入或关闭提示', async () => {
    const { verification, tasks, resume } = make()
    tasks.push(waiting('task', 'account'))
    verification.syncTasks()
    const { id } = verification.list()[0]
    let resolve!: (id: string) => void
    const verify = vi.fn(() => new Promise<string>((done) => { resolve = done }))
    const first = verification.confirm(id, 'youtube', verify)
    const second = verification.confirm(id, 'youtube', verify)
    verification.dismiss(id)
    expect(verification.list()[0].open).toBe(true)
    expect(verify).toHaveBeenCalledTimes(1)
    resolve('account')
    await Promise.all([first, second])
    expect(resume).toHaveBeenCalledTimes(1)
  })

  it('移除账号时结束该账号的待验证解析', async () => {
    const { verification } = make()
    const result = verification.run('douyin', 'removed', undefined, async () => { throw challenge() })
    const canceled = expect(result).rejects.toMatchObject({ name: 'VerificationCanceledError' })
    await vi.waitFor(() => expect(verification.list()).toHaveLength(1))
    verification.cancelScope('douyin', 'removed')
    await canceled
    expect(verification.list()).toEqual([])
  })

  it('移除账号后迟到的验证错误不会重新创建请求', async () => {
    const { verification, prompt } = make()
    const pending = deferred<string>()
    const result = verification.run('youtube', 'removed', video, () => pending.promise)
    const canceled = expect(result).rejects.toMatchObject({ name: 'VerificationCanceledError' })
    verification.cancelScope('youtube', 'removed')
    pending.reject(challenge())
    await Promise.resolve()
    expect(prompt).not.toHaveBeenCalled()
    await canceled
    expect(verification.list()).toEqual([])
  })

  it('导入时暂停全部任务，成功后保留暂停并记住验证账号', async () => {
    const { verification, tasks, resume } = make()
    const task = waiting('guest')
    tasks.push(task)
    verification.syncTasks()
    const importResult = deferred<string>()
    const confirmation = verification.confirm(verification.list()[0].id, 'youtube', () => importResult.promise)
    task.status = 'paused'
    verification.syncTasks()
    importResult.resolve('imported')
    await confirmation
    expect(resume).toHaveBeenCalledExactlyOnceWith('youtube', null, 'imported')
    expect(task).toMatchObject({ status: 'paused', waitReason: undefined, ytAccount: 'imported' })
    expect(verification.list()).toEqual([])
  })

  it('已在途的访客解析使用刚完成验证的会话，后来的独立解析仍从访客开始', async () => {
    const { verification, prompt } = make()
    const slower = deferred<string>()
    const parse = vi.fn<(account: string | null) => Promise<string>>()
      .mockReturnValueOnce(slower.promise).mockResolvedValueOnce('resumed')
    const second = verification.run('youtube', null, video, parse)
    const first = verification.run('youtube', null, video, async (account) => {
      if (!account) throw challenge()
      return 'first'
    })
    await vi.waitFor(() => expect(verification.list()).toHaveLength(1))
    await verification.confirm(verification.list()[0].id, 'youtube', async () => 'imported')
    await first
    slower.reject(challenge())
    await vi.waitFor(() => expect(parse.mock.calls).toEqual([[null], ['imported']]))
    expect(await second).toBe('resumed')
    expect(prompt).toHaveBeenCalledTimes(1)
    await expect(verification.run('youtube', null, video, async (account) => account)).resolves.toBeNull()
  })
})
