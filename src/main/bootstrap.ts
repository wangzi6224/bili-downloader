import { spawnSync } from 'node:child_process'
import { basename, join } from 'node:path'
import { app } from 'electron'

// Some clients invoke the old MCP command without its environment. Dispatch
// before importing the desktop modules (which register Electron listeners).
const [script, ...args] = process.argv.slice(1)
if (process.platform === 'darwin' && app.isPackaged && script && basename(script) === 'mcp-bridge.js') {
  app.setActivationPolicy('prohibited')
  const launcher = join(process.resourcesPath, 'mcp/bili-downloader-mcp')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  // Replace the process where available so closing the client also closes stdin.
  if (process.execve) process.execve(launcher, [launcher, ...args], env as Record<string, string>)
  const child = spawnSync(launcher, args, { env, stdio: 'inherit' })
  if (child.error) process.stderr.write(child.error.message + '\n')
  app.exit(child.status ?? 1)
} else {
  require(join(__dirname, 'desktop.js'))
}
