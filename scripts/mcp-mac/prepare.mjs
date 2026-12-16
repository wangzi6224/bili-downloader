import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const assets = fileURLToPath(new URL('.', import.meta.url))
const version = 'v24.21.0'
const digests = {
  arm64: 'bed7eea5325e1108f32ce5228ddd6a5f0f08a499ee42aa7442aea583702f6057',
  x64: '1462cb3b3046b815cf8ea436d3da450ec1a9f11dac7e5a46b0ada5305d7e8097'
}

export function prepareRuntime(resources, arch) {
  if (!Object.hasOwn(digests, arch)) throw new Error('Unsupported macOS architecture: ' + arch)
  const root = resolve(assets, '../..')
  const cache = join(root, 'resources/mcp-node')
  mkdirSync(cache, { recursive: true })
  const name = 'node-' + version + '-darwin-' + arch
  const archive = join(cache, name + '.tar.gz')
  const tmp = mkdtempSync(join(tmpdir(), 'bili-mcp-node-'))
  try {
    const download = !existsSync(archive)
    const file = download ? join(tmp, name + '.tar.gz') : archive
    if (download) execFileSync('curl', ['-fLsS', '--retry', '3', '-o', file, 'https://nodejs.org/dist/' + version + '/' + name + '.tar.gz'])
    if (createHash('sha256').update(readFileSync(file)).digest('hex') !== digests[arch]) throw new Error('Node archive checksum mismatch: ' + file)
    if (download) copyFileSync(file, archive)
    execFileSync('tar', ['-xzf', file, '-C', tmp, name + '/bin/node', name + '/LICENSE', name + '/include/node'])
    const dir = join(resources, 'mcp')
    mkdirSync(dir, { recursive: true })
    copyFileSync(join(tmp, name, 'bin/node'), join(dir, 'node'))
    copyFileSync(join(tmp, name, 'LICENSE'), join(dir, 'NODE-LICENSE'))
    copyFileSync(join(assets, 'bili-downloader-mcp'), join(dir, 'bili-downloader-mcp'))
    chmodSync(join(dir, 'bili-downloader-mcp'), 0o755)
    copyFileSync(join(root, 'out/main/bridge.js'), join(dir, 'bridge.cjs'))
    const compiler = ['clang++', '-std=c++17', '-arch', arch === 'x64' ? 'x86_64' : arch, '-mmacosx-version-min=12.0',
      '-bundle', '-undefined', 'dynamic_lookup', '-I', join(tmp, name, 'include/node')]
    execFileSync('xcrun', [...compiler, '-framework', 'AppKit', join(assets, 'reopen.mm'), '-o', join(dir, 'reopen.node')])
    execFileSync('xcrun', [...compiler, join(assets, 'launch-lock.cc'), '-o', join(dir, 'launch-lock.node')])
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
