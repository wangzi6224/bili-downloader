import { probeMedia, type ProbeVideo } from '../watermark/probe'
import { reserveOutput, releaseOutput } from './filename'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { convertVideo, findVideo, formats, remuxPlan } from './convert'
import { ffmpegPath } from './mux'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => process.cwd() } }))

it('忽略非视频、空路径和已删除文件', async () => {
  await expect(findVideo(['', 'file.txt', '/missing-example-video.mp4'])).rejects.toThrow()
})

it.runIf(process.env.TEST_VIDEO_CONVERT === '1')('一秒合成视频四种格式可解码，保留原件，四次转换合计低于 10 秒', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'convert-'))
  const input = join(dir, '片段.mp4')
  const ffmpeg = (...args: string[]) => execFileSync(ffmpegPath(), ['-v', 'error', ...args])
  try {
    ffmpeg('-f', 'lavfi', '-i', 'color=s=320x180:r=25', '-f', 'lavfi', '-i', 'sine', '-t', '1', '-c:v', 'mpeg4', '-c:a', 'aac', input)
    const original = readFileSync(input)
    const before = performance.now()
    for (const format of formats) {
      const path = await convertVideo(input, format)
      expect(path).not.toBe(input)
      ffmpeg('-xerror', '-i', path, '-map', '0:a', ...(['MP4', 'MKV'].includes(format) ? ['-map', '0:v'] : []), '-f', 'null', '-')
    }
    const elapsed = performance.now() - before
    console.log('convert + decode (ms)', elapsed)
    expect(elapsed).toBeLessThan(10000)
    expect(readFileSync(input)).toEqual(original)
    writeFileSync(join(dir, 'bad.mp4'), 'bad')
    await expect(convertVideo(join(dir, 'bad.mp4'), 'MKV')).rejects.toThrow()
    expect(readdirSync(dir).length).toBe(6)
  } finally {
    rmSync(dir, { recursive: true })
  }
}, 20000)

it('MP4 无法保留图形字幕时明确报告编码', () => {
  expect(() => remuxPlan({
    video: { index: 0 } as ProbeVideo,
    streams: [{ index: 1, type: 'subtitle', codec: 'hdmv_pgs_subtitle', attachedPic: false }]
  }, 'MP4', '/tmp')).toThrow(/hdmv_pgs_subtitle/)
})

it.runIf(process.env.TEST_VIDEO_CONVERT === '1')('与下载共享文件名占位，MP4 和 MKV 往返保留字幕与封面', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'convert-extras-'))
  const base = join(dir, 'sample')
  const reserved = reserveOutput(base, '.mkv')
  const input = base + '.mp4'
  const ffmpeg = (...args: string[]) => execFileSync(ffmpegPath(), ['-v', 'error', ...args])
  try {
    const sub = join(dir, 'sub.srt')
    const png = join(dir, 'cover.png')
    writeFileSync(sub, '1\n00:00:00,000 --> 00:00:00,800\nhello world\n\n')
    ffmpeg('-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1', png)
    ffmpeg('-f', 'lavfi', '-i', 'color=s=320x180:r=25:d=1', '-i', sub, '-i', png,
      '-map', '0:v', '-map', '1:s', '-map', '2:v', '-c:v:0', 'mpeg4', '-c:s', 'mov_text',
      '-c:v:1', 'copy', '-disposition:v:1', 'attached_pic', input)
    const mkv = await convertVideo(input, 'MKV')
    expect(mkv).toBe(base + ' (1).mkv')
    writeFileSync(reserved, 'download')
    const mp4 = await convertVideo(mkv, 'MP4')
    for (const path of [mkv, mp4]) {
      expect(ffmpeg('-i', path, '-map', '0:s:0', '-f', 'srt', '-').toString()).toContain('hello world')
      expect(ffmpeg('-i', path, '-map', '0:v:1', '-c', 'copy', '-f', 'image2pipe', '-')).toEqual(readFileSync(png))
      expect((await probeMedia(path)).cover?.codec).toBe('png')
    }
    expect(readFileSync(reserved, 'utf8')).toBe('download')
  } finally {
    releaseOutput(reserved)
    rmSync(dir, { recursive: true, force: true })
  }
}, 20000)
