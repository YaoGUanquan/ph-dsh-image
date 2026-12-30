import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createKnowledgeStore } from '../src/host/knowledge/store.js'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'video-cards-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const catalog = join(dir, 'builtin.json')
  await writeFile(catalog, JSON.stringify([{ id: 'protected', prompt: 'original' }]))
  return () => createKnowledgeStore(dir, catalog)
}

test('knowledge: defaults, partial settings, incremental imports and atomic rejection', async t => {
  const open = await fixture(t)
  const store = open()
  assert.equal((await store.get()).settings.diversity, 75)
  await store.save({ settings: { mode: 'pro' }, importCards: [{ id: 'abc', prompt: 'first' }, { script: '故事' }] })
  const result = await store.save({ settings: { limit: 2 }, importCards: '{"cards":[{"id":"abc","prompt":"second"}]}' })
  assert.equal(result.settings.mode, 'pro')
  assert.equal(result.settings.inject, 2)
  assert.deepEqual(result.cards.map(c => c.prompt), ['original', 'second', '故事'])
  await assert.rejects(store.save({ settings: { enabled: false }, importCards: [{ id: 'protected', prompt: 'bad' }] }), /内置/)
  await assert.rejects(store.save({ settings: { mode: 'invalid' } }), /模式/)
  await assert.rejects(store.save({ importCards: [{}] }), /prompt/)
  assert.deepEqual(await open().get(), result)
})

test('knowledge: concurrent updates retain distinct recent IDs and settings', async t => {
  const open = await fixture(t)
  await Promise.all([open().record(['a', 'b']), open().save({ settings: { favorites: ['a'] } }), open().record(['c', 'a'])])
  const result = await open().get()
  assert.deepEqual(result.history, ['c', 'a', 'b'])
  assert.deepEqual(result.settings.favorites, ['a'])
  assert.equal((await open().record(Array.from({ length: 200 }, (_, i) => String(i)))).history.length, 100)
})
