import { promises as fs } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ImageStudio } from './src/host/service.js'
import { registerRoutes } from './src/host/routes.js'
import { registerImageTools } from './src/host/tools.js'
import { registerVideoTools } from './src/host/video-tools.js'
import { VideoStudio } from './src/host/video-service.js'
import { UpdateManager } from './src/host/update.js'
import { pluginPaths } from './src/host/storage.js'

export const name = 'ph-dsh-image'
export const inject = ['webServer', 'connection', 'tools', 'attachments', 'credentials']

const require = createRequire(import.meta.url)
const moduleDir = dirname(fileURLToPath(import.meta.url))

async function readJsonFile(path) {
  try {
    return JSON.parse(await fs.readFile(path, 'utf8'))
  } catch {
    return null
  }
}

async function loadPluginVersion() {
  const pkg = await readJsonFile(join(moduleDir, 'package.json'))
  return typeof pkg?.version === 'string' ? pkg.version : '0.0.0'
}

async function detectDshVersion() {
  const candidates = []
  if (process.env.DSH_INSTALL_DIR) candidates.push(process.env.DSH_INSTALL_DIR)
  try {
    candidates.push(dirname(require.resolve('@deepseek-ai/dsh/package.json')))
  } catch {}
  if (process.env.DSH_PROFILE_DIR) {
    try {
      candidates.push(dirname(require.resolve('@deepseek-ai/dsh/package.json', { paths: [process.env.DSH_PROFILE_DIR] })))
    } catch {}
  }
  try {
    candidates.push(require.resolve('@deepseek-ai/dsh/package.json'))
  } catch {}
  for (const dir of candidates) {
    const pkg = await readJsonFile(join(dir, 'package.json'))
    if (pkg && pkg.name === '@deepseek-ai/dsh' && typeof pkg.version === 'string') return pkg.version
  }
  return ''
}

export async function apply(ctx) {
  const pluginVersion = await loadPluginVersion()
  const dshVersion = await detectDshVersion()
  const paths = pluginPaths()

  let admit
  ctx.inject(['connection.authentication'], providerCtx => {
    const connection = providerCtx.connection
    const call = connection.admit
    admit = req => {
      const verdict = call.call(connection, req)
      return !(verdict !== null && typeof verdict === 'object' && 'rejection' in verdict)
    }
  })
  const fence = req => {
    if (!admit) throw new TypeError('connection admission requires the injected authentication provider')
    return admit(req)
  }

  const studio = new ImageStudio(ctx, { pluginVersion, dshVersion })
  const video = new VideoStudio(ctx, studio, { pluginVersion, dshVersion, paths })
  const updates = new UpdateManager(ctx, {
    paths,
    currentVersion: pluginVersion,
    dshVersion,
  })
  const ready = (async () => {
    await studio.init()
    await video.init()
    await updates.init()
  })()
  ready.catch(() => {})

  ctx.effect(() => registerRoutes(ctx, { studio, video, updates, fence, ready }), 'ph-dsh-image: routes')
  ctx.effect(() => registerImageTools(ctx, studio, ready), 'ph-dsh-image: tools')
  ctx.effect(() => registerVideoTools(ctx, studio, video, ready), 'ph-dsh-image: video tools')
  ctx.effect(() => async () => {
    await studio.dispose()
    await video.dispose()
  }, 'ph-dsh-image: dispose')
}
