import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi } from 'vitest'
import { DEFAULT_OPTIONS } from '@shared/options'
import type { BiliLookup } from '../main/bili/lookup'
import { McpTools } from '../main/mcp/tools'
import { FakeQueue, fakeWatermark } from './fakeQueue'

/** 真实 MCP + 批次管理，隔离网络、下载目录、历史和任务。每个关键词仅一条符合筛选条件。 */
export function selectionFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-selection-'))
  const queue = new FakeQueue()
  const parseAll = vi.fn()
  const probeQuality = vi.fn()
  const downloadedKeys = vi.fn(() => ['ugc:BV0000000000:22'])
  const searchVideos = vi.fn(async ({ keyword }: { keyword: string }) => ({
    total: 15, pages: 1,
    list: Array.from({ length: 15 }, (_, i) => ({
      bvid: i === 0 ? 'BV0000000000' : 'BV' + keyword + String(i).padStart(9, '0'),
      title: i < 2 ? '办公室 ' + keyword : '办公室 中配', duration: 5002, tags: ['对白'], description: '简介'
    }))
  }))
  const fetchVideoDetail = vi.fn(async ({ bvid }: { bvid: string }) => ({
    bvid, title: bvid, pages: [{ page: 1, cid: 11, duration: 35 }, { page: 2, cid: 22, duration: 4967 }]
  }))
  const fetchBestQuality = vi.fn(async () => ({ max_qn: 80, width: 1920, height: 1080, short_side: 1080 }))
  let clock = Date.now()
  const tools = new McpTools({
    parseAll, queue, downloadedKeys, probeQuality,
    expandLazy: async (items) => items.flatMap((item) => [2, 1].map((page) => ({
      ...item, page, key: `${item.key}:${page * 11}`, cid: page * 11, title: `${item.bvid} P${page}`, lazy: false
    }))),
    batchFile: join(dir, 'batches.json'),
    downloadRecords: () => [], parseRecords: () => [],
    settings: () => ({ downloadDir: dir, defaultQn: 80, defaults: { ...DEFAULT_OPTIONS, codecOrder: ['hevc', 'avc', 'av1'] } }) as never,
    updateSettings: (p) => p as never,
    authState: async () => ({ loggedIn: true }) as never,
    lookup: { searchVideos, fetchVideoDetail, fetchBestQuality } as unknown as BiliLookup,
    login: {} as never, watermark: fakeWatermark()
  }, () => (clock += 1100))
  return {
    queue, tools, parseAll, probeQuality, searchVideos, fetchBestQuality, fetchVideoDetail,
    dispose() {
      tools.batches.flush()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}
