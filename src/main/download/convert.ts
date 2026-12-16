import { constants } from 'node:fs'
import { copyFile, link, mkdtemp, rm, stat } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { t } from '@shared/i18n'
import { buildCoverExtractArgs, coverFileName } from '../watermark/delogo'
import { ffmpegCapture } from '../watermark/ffmpegJob'
import { parseProbe, type MediaProbe } from '../watermark/probe'
import { releaseOutput, reserveOutput } from './filename'
import { runFfmpeg } from './mux'

export const formats = ['MP4', 'MKV', 'M4A', 'WAV'] as const
type Format = typeof formats[number]

export async function findVideo(paths: string[]): Promise<string> {
  for (const path of paths) {
    if (/\.(mp4|mkv|webm|mov|flv|m4v|ts)$/i.test(path) && await stat(path).then(s => s.isFile(), () => false)) return path
  }
  throw new Error(t('wm.probeFailedNoFile'))
}

const inputArgs = (input: string) => ['-protocol_whitelist', 'file', '-i', input]

export function remuxPlan(probe: MediaProbe, format: 'MP4' | 'MKV', dir: string) {
  if (!probe.video) throw new Error(t('wm.noVideoInFile'))
  const mp4 = format === 'MP4'
  const args = ['-map', '0:V', '-map', '0:a?', '-map', '0:s?', '-c', 'copy', '-map_chapters', '0']
  const unsupported: string[] = []
  let subtitle = 0
  let attachment = 0
  let video = probe.streams.filter(s => s.type === 'video' && !s.attachedPic).length
  const covers: { index: number; file: string }[] = []
  for (const stream of probe.streams) {
    const codec = stream.codec ?? 'unknown'
    if (stream.type === 'subtitle') {
      if (mp4 && codec !== 'mov_text') {
        if (['ass', 'ssa', 'subrip', 'webvtt', 'text'].includes(codec)) args.push('-c:s:' + subtitle, 'mov_text')
        else unsupported.push(codec)
      } else if (!mp4 && codec === 'mov_text') args.push('-c:s:' + subtitle, 'srt')
      subtitle++
    } else if (stream.type === 'attachment') {
      if (mp4) unsupported.push(codec)
      else {
        args.push('-map', '0:' + stream.index)
        attachment++
      }
    }
  }
  for (const stream of probe.streams.filter(s => s.attachedPic)) {
    const codec = stream.codec ?? 'unknown'
    if (!['png', 'mjpeg', 'jpeg', 'webp'].includes(codec) || (mp4 && codec === 'webp')) {
      unsupported.push(codec)
      continue
    }
    if (mp4) {
      args.push('-map', '0:' + stream.index, '-disposition:v:' + video++, 'attached_pic')
    } else {
      const name = coverFileName({ index: stream.index, codec }).replace('cover.', covers.length ? 'cover' + covers.length + '.' : 'cover.')
      const file = join(dir, name)
      covers.push({ index: stream.index, file })
      const tag = '-metadata:s:t:' + attachment++
      args.push('-attach', file, tag, 'mimetype=image/' + (codec === 'mjpeg' ? 'jpeg' : codec), tag, 'filename=' + name)
    }
  }
  if (unsupported.length) throw new Error(t('selection.incompatibleStreams', { streams: unsupported.join(', ') }))
  return { args, covers }
}

async function conversionArgs(input: string, format: Format, dir: string): Promise<string[]> {
  if (format === 'M4A' || format === 'WAV') {
    return ['-map', '0:a:0', '-c:a', format === 'M4A' ? 'aac' : 'pcm_s16le']
  }
  const result = await ffmpegCapture(inputArgs(input), { loglevel: 'info' })
  const probe = parseProbe(result.stderr)
  if (!probe) throw new Error(t('wm.probeFailed'))
  const { args, covers } = remuxPlan(probe, format, dir)
  for (const cover of covers) {
    await runFfmpeg(['-protocol_whitelist', 'file', ...buildCoverExtractArgs(input, cover.index, cover.file)])
  }
  return args
}

// 视频只换封装，音频单独导出。暂存成功后再发布，避免覆盖原片或并发产生的同名文件。
export async function convertVideo(input: string, format: Format): Promise<string> {
  const ext = '.' + format.toLowerCase()
  const base = input.slice(0, -extname(input).length)
  const dir = await mkdtemp(join(dirname(input), '.convert-'))
  const tmp = join(dir, 'output' + ext)
  const output = reserveOutput(base, ext)
  try {
    const streams = await conversionArgs(input, format, dir)
    await runFfmpeg([...inputArgs(input), ...streams, tmp])
    try {
      await link(tmp, output)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw e
      await copyFile(tmp, output, constants.COPYFILE_EXCL)
    }
    return output
  } finally {
    releaseOutput(output)
    await rm(dir, { recursive: true, force: true })
  }
}
