import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UpdateManager } from '../src/host/update.js'

const COMMIT = 'a'.repeat(40)
const MANIFEST = {
  version: '0.2.0',
  commit: COMMIT,
  minDsh: '0.3.0-rc.1',
  testedDsh: ['0.3.0-rc.1'],
  notes: 'Release notes',
  publishedAt: '2026-12-18T00:00:00.000Z',
}

function fakeResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      if (body instanceof Error) throw body
      return body
    },
  }
}

async function makeManager(t, { update = 'git', updateBundle } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'phimg-update-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const calls = []
  const ctx = {
    get(name) {
      if (name !== 'pluginManager') return undefined
      return {
        async listBundles() {
          return [{ name: 'ph-dsh-image', update, version: '0.1.0', source: update === 'git' ? 'github:YaoGUanquan/ph-dsh-image#' + 'b'.repeat(40) : 'link:D:/codes/ph-dsh-image' }]
        },
        async updateBundle(...args) {
          calls.push(args)
          if (updateBundle) return await updateBundle(...args)
          return { from: '0.1.0', to: '0.2.0', step: 'install', result: { application: 'applied', changed: true, warnings: [] } }
        },
      }
    },
  }
  const manager = new UpdateManager(ctx, {
    paths: { update: join(dir, 'update.json') },
    currentVersion: '0.1.0',
    dshVersion: '0.3.0-rc.1',
  })
  await manager.init()
  return { manager, dir, calls }
}

test('update check reads a release manifest and offers a pinned git update', async t => {
  const { manager } = await makeManager(t)
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  globalThis.fetch = async url => {
    if (String(url).endsWith('/releases/latest')) {
      return fakeResponse(200, { html_url: 'https://github.com/YaoGUanquan/ph-dsh-image/releases/tag/v0.2.0', assets: [{ name: 'latest.json', browser_download_url: 'https://example.test/latest.json' }] })
    }
    return fakeResponse(200, MANIFEST)
  }
  const checked = await manager.check()
  assert.equal(checked.canUpdate, true)
  assert.equal(checked.latest.version, '0.2.0')
  assert.equal(checked.latest.verified, true)
  assert.equal(checked.latest.commit, COMMIT)
})

test('update apply sends the pinned commit to DSH plugin manager and records the result', async t => {
  const { manager, calls, dir } = await makeManager(t)
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  globalThis.fetch = async url => {
    if (String(url).endsWith('/releases/latest')) {
      return fakeResponse(200, { html_url: 'https://github.com/YaoGUanquan/ph-dsh-image/releases/tag/v0.2.0', assets: [{ name: 'latest.json', browser_download_url: 'https://example.test/latest.json' }] })
    }
    return fakeResponse(200, MANIFEST)
  }
  const result = await manager.apply({ version: '0.2.0', commit: COMMIT })
  assert.equal(result.status, 'applied')
  assert.equal(result.result.application, 'applied')
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], ['ph-dsh-image', '0.2.0', { spec: 'github:YaoGUanquan/ph-dsh-image#' + COMMIT }])
  const state = JSON.parse(await fs.readFile(join(dir, 'update.json'), 'utf8'))
  assert.equal(state.status, 'applied')
  assert.equal(state.targetCommit, COMMIT)
})

test('a local linked install is explained instead of being force-updated', async t => {
  const { manager, calls } = await makeManager(t, { update: null })
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  globalThis.fetch = async url => {
    if (String(url).endsWith('/releases/latest')) {
      return fakeResponse(200, { html_url: 'https://github.com/YaoGUanquan/ph-dsh-image/releases/tag/v0.2.0', assets: [{ name: 'latest.json', browser_download_url: 'https://example.test/latest.json' }] })
    }
    return fakeResponse(200, MANIFEST)
  }
  const checked = await manager.check()
  assert.equal(checked.latest.newer, true)
  assert.equal(checked.canUpdate, false)
  assert.match(checked.reason, /固定提交/)
  await assert.rejects(() => manager.apply({ version: '0.2.0', commit: COMMIT }), /固定提交|无法/)
  assert.equal(calls.length, 0)
})

test('a missing release is reported without throwing', async t => {
  const { manager } = await makeManager(t)
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  globalThis.fetch = async () => fakeResponse(404, { message: 'Not Found' })
  const checked = await manager.check()
  assert.equal(checked.latest, null)
  assert.match(checked.message, /还没有发布版本/)
})

test('a newer plugin that requires a newer DSH is not offered', async t => {
  const { manager } = await makeManager(t)
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  globalThis.fetch = async url => {
    if (String(url).endsWith('/releases/latest')) {
      return fakeResponse(200, { html_url: 'https://github.com/YaoGUanquan/ph-dsh-image/releases/tag/v0.2.0', assets: [{ name: 'latest.json', browser_download_url: 'https://example.test/latest.json' }] })
    }
    return fakeResponse(200, { ...MANIFEST, minDsh: '0.4.0' })
  }
  const checked = await manager.check()
  assert.equal(checked.canUpdate, false)
  assert.match(checked.reason, /要求 DSH 0\.4\.0/)
})

test('update check prefers the release asset URL without touching the rate-limited GitHub API', async t => {
  const { manager } = await makeManager(t)
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  const calls = []
  globalThis.fetch = async url => {
    calls.push(String(url))
    return fakeResponse(200, MANIFEST)
  }
  const checked = await manager.check()
  assert.equal(checked.latest.version, '0.2.0')
  assert.equal(checked.latest.commit, COMMIT)
  assert.equal(checked.latest.pageUrl, 'https://github.com/YaoGUanquan/ph-dsh-image/releases/tag/v0.2.0')
  assert.deepEqual(calls, ['https://github.com/YaoGUanquan/ph-dsh-image/releases/latest/download/latest.json'])
})

test('update check falls back to the GitHub release API when the asset URL fails', async t => {
  const { manager } = await makeManager(t)
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  const calls = []
  globalThis.fetch = async url => {
    calls.push(String(url))
    if (calls.length === 1) throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET', message: 'socket hang up' } })
    if (String(url).endsWith('/releases/latest')) {
      return fakeResponse(200, {
        html_url: 'https://github.com/YaoGUanquan/ph-dsh-image/releases/tag/v0.2.0',
        assets: [{ name: 'latest.json', browser_download_url: 'https://example.test/latest.json' }],
      })
    }
    return fakeResponse(200, MANIFEST)
  }
  const checked = await manager.check()
  assert.equal(checked.latest.version, '0.2.0')
  assert.equal(checked.latest.commit, COMMIT)
  assert.equal(calls.length, 3)
  assert.ok(calls[0].endsWith('/releases/latest/download/latest.json'))
  assert.ok(calls[1].endsWith('/releases/latest'))
})

test('update check reports the underlying network cause when both GitHub paths fail', async t => {
  const { manager } = await makeManager(t)
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  globalThis.fetch = async () => {
    const error = new TypeError('fetch failed')
    error.cause = { code: 'ECONNRESET', message: 'socket hang up' }
    throw error
  }
  const checked = await manager.check()
  assert.equal(checked.latest, null)
  assert.match(checked.message, /检查更新失败/)
  assert.match(checked.message, /无法连接 GitHub/)
  assert.match(checked.message, /ECONNRESET|socket hang up/)
})
