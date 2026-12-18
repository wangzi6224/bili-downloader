import { expect, it, vi } from 'vitest'
import type { BiliLookup } from '../bili/lookup'
import { LookupTools } from './lookupTools'

// 固定候选、关闭网络间隔，只测序列化体积与对站点的请求数量，不把本地耗时当作联网速度。
it('7 个关键词 × 15 条：搜索请求、缓存命中与响应体积', async () => {
  const searchVideos = vi.fn(async ({ keyword }) => ({
    total: 30, pages: 2, list: Array.from({ length: 15 }, (_, i) => ({
      bvid: 'BV' + keyword + String(i).padStart(9, '0'), author: 'UP 主', title: '英语对白片段 ' + i, category: '影视剪辑',
      duration: 5002, mid: 888, play: 1000, comments: 30, favorites: 50, like: 70, danmaku: 3, pubdate: 1700000000,
      tags: ['英语', '学习', '台词', '影视', '听力', '口语', '职场', '美剧'], description: '办公室的日常英语对白。'.repeat(10)
    }))
  }))
  const fetchVideoDetail = vi.fn(async ({ bvid }) => ({ bvid, pages: [{ page: 1, cid: 11, duration: 35 }, { page: 2, cid: 22 }] }))
  const fetchBestQuality = vi.fn(async () => ({ max_qn: 80, short_side: 1080, width: 1920, height: 1080 }))
  const api = { searchVideos, fetchVideoDetail, fetchBestQuality } as unknown as BiliLookup
  const tools = new LookupTools(api, async () => ({ loggedIn: false }), { gapMs: 0 })
  const measure = async (args: Record<string, unknown>) => {
    let bytes = 0
    for (let i = 0; i < 7; i++) {
      const r = await tools.call('search_videos', { keyword: String(i), limit: 15, ...args })
      expect(r.videos).toHaveLength(15)
      bytes += Buffer.byteLength(JSON.stringify(r))
    }
    return bytes
  }
  await measure({})
  expect(searchVideos).toHaveBeenCalledTimes(7)
  expect(fetchVideoDetail).not.toHaveBeenCalled()
  expect(fetchBestQuality).not.toHaveBeenCalled()
  const full = await measure({ include_quality: true })
  expect(fetchVideoDetail).toHaveBeenCalledTimes(105)
  expect(fetchBestQuality).toHaveBeenCalledTimes(105)
  const compact = await measure({ include_quality: true, compact: true })
  expect(fetchVideoDetail).toHaveBeenCalledTimes(105)
  expect(fetchBestQuality).toHaveBeenCalledTimes(105)
  console.info({ full, compact, reduction: 1 - compact / full })
  expect(compact).toBeLessThanOrEqual(full * 0.60)
})
