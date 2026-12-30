import { promises as fs } from 'node:fs'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { cleanSessionKey, ImageError } from './util.js'

export function resolveDshHome() {
  const configured = String(process.env.DSH_HOME ?? '').trim()
  return configured ? configured : join(homedir(), '.dsh')
}

export function pluginPaths() {
  const home = resolveDshHome()
  const data = join(home, 'data', 'ph-dsh-image')
  const cache = join(home, 'cache', 'ph-dsh-image')
  return {
    home,
    data,
    cache,
    assetsDir: join(data, 'assets'),
    masksDir: join(data, 'masks'),
    boardsDir: join(data, 'boards'),
    videoProjectsDir: join(data, 'video-projects'),
    tempDir: join(cache, 'tmp'),
    videoTempDir: join(cache, 'video'),
    settings: join(data, 'settings.json'),
    assets: join(data, 'assets.json'),
    jobs: join(data, 'jobs.json'),
    update: join(data, 'update.json'),
  }
}

export function ensureDirs(paths) {
  for (const dir of [paths.data, paths.cache, paths.assetsDir, paths.masksDir, paths.boardsDir, paths.videoProjectsDir, paths.tempDir, paths.videoTempDir]) {
    mkdirSync(dir, { recursive: true })
  }
}

export async function readJson(file, fallback) {
  try {
    const text = await fs.readFile(file, 'utf8')
    return JSON.parse(text)
  } catch (error) {
    if (error && error.code === 'ENOENT') return fallback
    if (error instanceof SyntaxError) {
      const moved = `${file}.corrupt-${Date.now()}`
      try {
        await fs.rename(file, moved)
      } catch {}
      throw new ImageError('CORRUPT_DATA', `数据文件无法解析，已保留到 ${moved}：${file}`)
    }
    throw error
  }
}

export async function writeJsonAtomic(file, value) {
  await fs.mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`
  const text = JSON.stringify(value, null, 2)
  await fs.writeFile(temp, text, 'utf8')
  try {
    await fs.rename(temp, file)
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

export class SerialWriter {
  constructor() {
    this.queue = Promise.resolve()
  }

  run(fn) {
    const next = this.queue.then(fn, fn)
    this.queue = next.then(() => {}, () => {})
    return next
  }
}

export class BoardStore {
  constructor(paths) {
    this.paths = paths
    this.cache = new Map()
    this.writer = new SerialWriter()
  }

  fileFor(sessionId) {
    return join(this.paths.boardsDir, cleanSessionKey(sessionId) + '.json')
  }

  empty(sessionId) {
    return {
      schemaVersion: 1,
      sessionId,
      revision: 0,
      nodes: [],
      edges: [],
      selection: null,
      annotations: {},
      viewport: { x: 0, y: 0, scale: 1 },
      updatedAt: null,
    }
  }

  async get(sessionId) {
    const key = cleanSessionKey(sessionId)
    if (this.cache.has(key)) return structuredClone(this.cache.get(key))
    let board
    try {
      board = await readJson(this.fileFor(sessionId), null)
    } catch (error) {
      if (!(error instanceof ImageError)) throw error
      board = null
    }
    if (!board || typeof board !== 'object') board = this.empty(sessionId)
    board = normalizeBoard(board, sessionId)
    this.cache.set(key, board)
    return structuredClone(board)
  }

  async save(board) {
    const normalized = normalizeBoard(board, board.sessionId)
    const key = cleanSessionKey(normalized.sessionId)
    this.cache.set(key, normalized)
    await this.writer.run(() => writeJsonAtomic(this.fileFor(normalized.sessionId), normalized))
    return structuredClone(normalized)
  }
}

export function normalizeBoard(raw, sessionId) {
  const board = {
    schemaVersion: 1,
    sessionId,
    revision: Number.isInteger(raw?.revision) ? raw.revision : 0,
    nodes: Array.isArray(raw?.nodes) ? raw.nodes.slice(0, 2000).map(normalizeNode).filter(Boolean) : [],
    edges: Array.isArray(raw?.edges) ? raw.edges.slice(0, 4000).map(normalizeEdge).filter(Boolean) : [],
    selection: typeof raw?.selection === 'string' ? raw.selection : null,
    annotations: {},
    viewport: normalizeViewport(raw?.viewport),
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : null,
  }
  if (raw && raw.annotations && typeof raw.annotations === 'object') {
    for (const [assetId, entry] of Object.entries(raw.annotations).slice(0, 500)) {
      if (!entry || typeof entry !== 'object') continue
      board.annotations[assetId] = {
        items: Array.isArray(entry.items) ? entry.items.slice(0, 200).map(normalizeAnnotation).filter(Boolean) : [],
        maskId: typeof entry.maskId === 'string' ? entry.maskId : null,
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : null,
      }
    }
  }
  return board
}

function normalizeNode(node) {
  if (!node || typeof node !== 'object') return null
  if (typeof node.id !== 'string' || typeof node.assetId !== 'string') return null
  return {
    id: node.id.slice(0, 120),
    assetId: node.assetId.slice(0, 120),
    x: finite(node.x, 0),
    y: finite(node.y, 0),
    width: Math.min(1600, Math.max(80, finite(node.width, 320))),
  }
}

function normalizeEdge(edge) {
  if (!edge || typeof edge !== 'object') return null
  if (typeof edge.from !== 'string' || typeof edge.to !== 'string') return null
  return {
    id: typeof edge.id === 'string' ? edge.id.slice(0, 120) : `${edge.from}->${edge.to}`,
    from: edge.from.slice(0, 120),
    to: edge.to.slice(0, 120),
  }
}

function normalizeAnnotation(item) {
  if (!item || typeof item !== 'object') return null
  if (!['rect', 'ellipse', 'brush'].includes(item.type)) return null
  if (!Array.isArray(item.points) || item.points.length === 0) return null
  const points = item.points.slice(0, 2000).map(point => {
    if (!point || typeof point !== 'object') return null
    const x = Number(point.x)
    const y = Number(point.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    return { x: clamp01(x), y: clamp01(y) }
  }).filter(Boolean)
  if (!points.length) return null
  return {
    id: typeof item.id === 'string' ? item.id.slice(0, 120) : `a-${Math.random().toString(36).slice(2, 10)}`,
    type: item.type,
    points,
    text: Array.from(String(item.text ?? '')).slice(0, 1000).join(''),
  }
}

function normalizeViewport(viewport) {
  if (!viewport || typeof viewport !== 'object') return { x: 0, y: 0, scale: 1 }
  return {
    x: finite(viewport.x, 0),
    y: finite(viewport.y, 0),
    scale: Math.min(4, Math.max(0.1, finite(viewport.scale, 1))),
  }
}

function finite(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function clamp01(value) {
  return Math.min(1, Math.max(0, value))
}

export async function pathExists(path) {
  return existsSync(path)
}
