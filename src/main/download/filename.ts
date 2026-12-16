import { existsSync } from 'node:fs'

export { sanitize } from '@shared/filename'

/** 目标已存在（或被 taken 判为已占用）时追加 (1)、(2)… */
export function uniquePath(base: string, ext: string, taken: (path: string) => boolean = () => false): string {
  let p = `${base}${ext}`
  for (let i = 1; existsSync(p) || taken(p); i++) p = `${base} (${i})${ext}`
  return p
}

// 下载合并和本地转换共用占位。目标尚未落盘时也不能被另一个任务选中。
const pending = new Set<string>()
const pathKey = (path: string): string => process.platform === 'linux' ? path : path.normalize('NFC').toLowerCase()

export function reserveOutput(base: string, ext: string): string {
  const path = uniquePath(base, ext, p => pending.has(pathKey(p)))
  pending.add(pathKey(path))
  return path
}

export function releaseOutput(path: string): void {
  pending.delete(pathKey(path))
}
