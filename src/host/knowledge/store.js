import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { isAbsolute, join } from 'node:path'
import { fail, sha256 } from '../util.js'

const defaults = {
  enabled: true, preferMuse: true, skills: true, crossModel: true,
  limit: 5, inject: 3, diversity: 75, dedupe: true, mode: 'smart',
  favorites: [], disabled: [],
}
const queues = new Map()
const invalid = message => fail('invalid_video_knowledge', message)
const object = value => value && typeof value === 'object' && !Array.isArray(value)

function strings(values, max, length = 128) {
  if (!Array.isArray(values) || values.length > max || values.some(v => typeof v !== 'string' || !v.trim() || v.length > length)) {
    invalid(`需要字符串数组，最多 ${max} 项，每项 1–${length} 字符`)
  }
  return [...new Set(values.map(v => v.trim()))]
}

function normalizeSettings(input) {
  if (!object(input)) invalid('知识库设置必须为对象')
  const result = { ...defaults }
  for (const key of Object.keys(result)) {
    if (!Object.hasOwn(input, key)) continue
    const value = input[key]
    if (Array.isArray(defaults[key])) result[key] = strings(value, 5000)
    else {
      if (typeof value !== typeof defaults[key]) invalid(`设置 ${key} 类型错误`)
      result[key] = value
    }
  }
  if (!['faithful', 'pro', 'smart', 'bold', 'free'].includes(result.mode)) invalid('未知创意模式')
  for (const [key, min, max] of [['limit', 1, 20], ['inject', 0, 10], ['diversity', 0, 100]]) {
    if (!Number.isInteger(result[key]) || result[key] < min || result[key] > max) invalid(`${key} 须为 ${min}–${max} 的整数`)
  }
  result.inject = Math.min(result.inject, result.limit)
  return result
}

function customCard(input) {
  if (!object(input)) invalid('每条案例必须为对象')
  const field = (key, max) => {
    const value = input[key] ?? ''
    if (typeof value !== 'string' || value.length > max) invalid(`${key} 必须为不超过 ${max} 字符的文本`)
    return value.trim()
  }
  const script = field('script', 4000)
  const prompt = field('prompt', 8000) || script
  if (!prompt) invalid('案例至少需要 prompt 或 script')
  const id = field('id', 128) || `custom-${sha256(prompt).slice(0, 24)}`
  if (!/^[\p{L}\p{N}_.:-]+$/u.test(id)) invalid('案例 ID 不可包含空格或路径符号')
  const model = field('model', 64) || 'general'
  if (!['general', 'muse-video-2.0'].includes(model)) invalid('案例模型仅支持 general 或 muse-video-2.0')
  const tags = typeof input.tags === 'string' ? input.tags.split(/[,，]/).filter(v => v.trim()) : input.tags ?? []
  return {
    id, title: field('title', 200) || prompt.slice(0, 40), category: field('category', 80) || 'general',
    tags: strings(tags, 40, 80), model, script, prompt, source: field('source', 500) || 'custom',
  }
}

function parseCards(input) {
  if (typeof input === 'string') {
    try { input = JSON.parse(input) } catch { invalid('导入内容不是有效 JSON') }
  }
  const cards = Array.isArray(input) ? input : input?.cards ?? [input]
  if (!Array.isArray(cards) || cards.length > 2000) invalid('最多导入 2000 条案例')
  return cards.map(customCard)
}

export function createKnowledgeStore(directory, builtinFile = new URL('./builtin.json', import.meta.url)) {
  if (!isAbsolute(directory)) invalid('知识库目录须为绝对路径')
  const file = join(directory, 'video-knowledge.json')
  let builtin
  async function transact(change) {
    builtin ??= JSON.parse(await readFile(builtinFile, 'utf8')).map(card => Object.freeze({ ...card, tags: Object.freeze(card.tags || []) }))
    const reserved = new Set(builtin.map(card => card.id))
    let state = { settings: defaults, cards: [], history: [] }
    try { state = JSON.parse(await readFile(file, 'utf8')) } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    state.settings = normalizeSettings(state.settings)
    state.history = strings(state.history, 100)
    const custom = new Map(parseCards(state.cards).map(card => [card.id, card]))
    if (change) {
      change(state, custom, reserved)
      state.cards = [...custom.values()]
      const data = JSON.stringify(state)
      if (custom.size > 2000 || Buffer.byteLength(data) > 8 * 1024 * 1024) invalid('自定义知识库上限为 2000 条、8 MiB')
      await mkdir(directory, { recursive: true })
      const temp = `${file}.${randomUUID()}.tmp`
      try {
        await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
        await rename(temp, file)
      } finally { await rm(temp, { force: true }) }
    }
    return { settings: state.settings, cards: builtin.concat([...custom.values()].filter(card => !reserved.has(card.id))), history: state.history }
  }
  // Serialize read-modify-write across service instances sharing a data directory.
  function run(change) {
    const pending = (queues.get(file) || Promise.resolve()).then(() => transact(change))
    const cleanup = () => { if (queues.get(file) === barrier) queues.delete(file) }
    const barrier = pending.then(cleanup, cleanup)
    queues.set(file, barrier)
    return pending
  }
  return {
    get: () => run(),
    save: (input = {}) => run((state, custom, reserved) => {
      if (!object(input)) invalid('知识库更新须为对象')
      if (input.settings !== undefined) {
        if (!object(input.settings)) invalid('知识库设置须为对象')
        state.settings = normalizeSettings({ ...state.settings, ...input.settings })
      }
      if (input.importCards !== undefined) {
        for (const card of parseCards(input.importCards)) {
          if (reserved.has(card.id)) invalid(`不能覆盖内置案例 ${card.id}`)
          custom.set(card.id, card)
        }
      }
    }),
    record: ids => run(state => {
      state.history = [...new Set([...strings(ids, 5000), ...state.history])].slice(0, 100)
    }),
  }
}
