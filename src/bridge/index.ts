// AI agent 按 stdio MCP 启动的入口：ELECTRON_RUN_AS_NODE=1 <应用> <本文件> --user-data <dir> --app <path>
// 只做接线，逻辑在 bridge.ts
import { closeSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { Bridge, parseArgs } from './bridge'

declare const __APP_VERSION__: string
if (process.argv.length === 3 && process.argv[2] === '--version') {
  process.stdout.write(__APP_VERSION__ + '\n')
  process.exit(0)
}
const args = parseArgs(process.argv.slice(2))
if (!args) {
  process.stderr.write('usage: bridge --user-data <dir> --app <path>\n')
  process.exit(2)
}
// agent 先关掉了读的一端：没人收回复了，直接退出，不要抛出 EPIPE
process.stdout.on('error', () => process.exit(0))
// 等最后的回复写进管道再退出（管道写入是异步的，直接 exit 会丢掉还在缓冲里的内容）
const bundle = process.platform === 'darwin' && /^(.*?\.app)(?:\/|$)/.exec(args.app)?.[1]
const addon = bundle && join(bundle, 'Contents/Resources/mcp/launch-lock.node')
const tryLaunchLock = addon && existsSync(addon) ? () => {
  const fd: number = require(addon)(join(args.userData, 'mcp-start.lock'))
  return fd < 0 ? undefined : () => closeSync(fd)
} : undefined
void new Bridge({ ...args, tryLaunchLock, input: process.stdin, output: process.stdout })
  .run()
  .then(() => process.stdout.write('', () => process.exit(0)))
