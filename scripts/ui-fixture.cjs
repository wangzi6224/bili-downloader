const { join } = require('node:path')
const { nativeImage } = require('electron')

const link = 'https://www.bilibili.com/video/BV1tDZJYXEJH'
const titles = [
  '石油炼化产业的下一步',
  '中国石化产业的能源网络',
  '中国装备制造业的技术变迁',
  '中国纺织业如何转向高附加值生产，形成现代纺织供应链',
  '中国造船业如何走过寒冬',
  '钢铁产业的发展与挑战'
]

function fixtures(count) {
  const reference = nativeImage.createFromPath(join(__dirname, '../docs/screenshots/queue.png'))
  const selection = nativeImage.createFromPath(join(__dirname, '../docs/screenshots/select.png'))
  const covers = [194, 302, 410, 517, 625].map((y) =>
    reference.crop({ x: 351, y, width: 140, height: 79 }).toDataURL()
  )
  covers.push(selection.crop({ x: 65, y: 98, width: 164, height: 92 }).toDataURL())
  const naming = { single: '{title}', pgc: '{series}/<{index:02} - >{title}', multi: '{series}/<{index:02} - >{title}' }
  const defaults = { codecOrder: ['avc', 'hevc', 'av1'], output: 'full', audio: 'best', container: 'mp4', embedCover: true, subtitle: true, danmakuFormat: 'ass', chapters: true, watermark: 'off' }
  const settings = {
    uiSite: 'bili', theme: 'light', language: 'zh-CN', downloadDir: '/Downloads/Bilibili', concurrency: 2,
    defaultQn: 80, defaults, naming, speedLimit: 0, rememberLast: false, duplicateAction: 'ask', powerMode: 'off',
    danmaku: { fontSize: 25, opacity: 0.8, duration: 8 }, clipboardWatch: false, threads: 4, autoRetry: 5,
    notify: true, closeAction: 'ask', proxy: { mode: 'direct', url: '' }, cdn: '', mcp: { enabled: false, port: 39231 },
    autoCheckUpdate: false,
    youtube: { downloadDir: '/Downloads/YouTube', defaultQn: 0, concurrency: 2, defaults, autoUpdate: false },
    douyin: { downloadDir: '/Downloads/Douyin', defaultQn: 0, concurrency: 1, defaults }
  }
  const item = (index, site = 'bili') => ({
    key: `${site}:${index}`, kind: site === 'bili' ? 'ugc' : site, title: titles[index % titles.length],
    index: index + 1, cid: index + 1, bvid: 'BV1tDZJYXEJH', ytId: 'abcdefghijk', dyId: '1234567890123456789',
    cover: covers[index % covers.length], duration: 1730 + index * 60
  })
  const task = (index, site = 'bili') => {
    const media = item(index, site)
    const status = ['downloading', 'done', 'queued', 'paused', 'downloading', 'error'][index % 6]
    return {
      id: `${site}-${index}`, title: count > 20 ? `${media.title} ${index + 1}` : media.title,
      groupTitle: count > 20 ? `${media.title} ${index + 1}` : [4, 5].includes(index) && site === 'bili' ? '十大产业纪录片' : media.title,
      groupId: count <= 20 && [4, 5].includes(index) && site === 'bili' ? 'industries' : undefined,
      seriesCover: count <= 20 && index === 4 ? media.cover : undefined,
      item: media, status, options: { ...defaults, qn: 80 }, relBase: media.title, total: 1_000_000,
      downloaded: status === 'done' ? 1_000_000 : 360_000, speed: status === 'downloading' ? 7_400_000 : 0,
      createdAt: index + 1, qualityLabel: status === 'queued' ? undefined : '1080P · AVC',
      outputPath: status === 'done' ? `/Downloads/${media.title}.mp4` : undefined,
      error: status === 'error' ? '网络连接中断' : undefined
    }
  }
  const tasks = Array.from({ length: count }, (_, index) => task(index))
  if (count <= 20) tasks.push(task(0, 'youtube'), task(1, 'douyin'))
  const parseItems = titles.map((_, index) => item(index))
  const parsed = {
    kind: 'ugc', title: '十大产业纪录片', cover: covers[0], owner: '媒体样例',
    groups: [{ id: 'main', title: '正片', items: parseItems }], defaultSelected: parseItems.map(({ key }) => key)
  }
  const records = titles.slice(0, 4).map((title, index) => ({
    input: `${link}?p=${index + 1}`, title, cover: covers[index], kind: 'ugc', count: index + 1, at: Date.now() - 600_000 * (index + 1)
  }))
  const subscriptions = [{
    id: 'industries', title: '十大产业纪录片', kind: 'ugc', enabled: true, input: link, intervalMin: 60,
    lastCheck: Date.now(), options: defaults, seen: [], createdAt: Date.now()
  }]
  return { settings, tasks, parsed, records, subscriptions }
}

module.exports = { fixtures, link, titles }
