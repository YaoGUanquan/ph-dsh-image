import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { promises as fs } from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makePng, dataUrlPng, makeMockContext } from './helpers.js'
import { ImageStudio } from '../src/host/service.js'

const IMAGE = makePng(16, 12)

async function startMock() {
  const state = {
    generationCalls: 0,
    editCalls: 0,
    modelCalls: 0,
    lastEditBody: '',
    editStatus: 200,
    generationMode: 'b64',
    generationStatus: 200,
  }
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/v1/models' && req.method === 'GET') {
      state.modelCalls++
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'gpt-image-1' }, { id: 'gpt-image-1-mini' }] }))
      return
    }
    if (url.pathname === '/v1/images/generations' && req.method === 'POST') {
      state.generationCalls++
      if (state.generationStatus !== 200) {
        res.writeHead(state.generationStatus, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'mock generation failure' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      if (state.generationMode === 'url') {
        res.end(JSON.stringify({ data: [{ url: `http://127.0.0.1:${port}/download.png` }] }))
      } else {
        res.end(JSON.stringify({ data: [{ b64_json: IMAGE.toString('base64'), revised_prompt: 'mock prompt' }] }))
      }
      return
    }
    if (url.pathname === '/download.png' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'image/png' })
      res.end(IMAGE)
      return
    }
    if (url.pathname === '/v1/images/edits' && req.method === 'POST') {
      state.editCalls++
      state.lastEditBody = body.toString('latin1')
      if (state.editStatus !== 200) {
        res.writeHead(state.editStatus, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'this model does not support edits' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ b64_json: IMAGE.toString('base64') }] }))
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'not found' } }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  return {
    state,
    url: `http://127.0.0.1:${port}/v1`,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}

async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'phimg-test-'))
  const out = join(home, 'out')
  process.env.DSH_HOME = home
  const mock = await startMock()
  t.after(async () => {
    await mock.close()
    await fs.rm(home, { recursive: true, force: true })
  })
  const ctx = makeMockContext()
  const studio = new ImageStudio(ctx, { pluginVersion: '0.1.0', dshVersion: '0.3.0-rc.1' })
  await studio.init()
  await studio.saveSettingsWithSecret({
    baseUrl: mock.url,
    generateModel: 'gpt-image-1',
    editModel: 'gpt-image-1',
    outputDir: out,
    defaultSize: 'auto',
    defaultQuality: 'auto',
    defaultCount: 1,
    apiKey: 'sk-test-secret',
  })
  t.after(() => studio.dispose())
  return { studio, mock, home, out, ctx }
}

test('settings validate the origin of a stored key and never expose it', async t => {
  const { studio, mock } = await setup(t)
  const view = await studio.settingsView()
  assert.equal(view.keyConfigured, true)
  assert.equal(JSON.stringify(view).includes('sk-test-secret'), false)
  await assert.rejects(
    () => studio.saveSettingsWithSecret({
      baseUrl: mock.url.replace('127.0.0.1', '127.0.0.2'),
      generateModel: 'gpt-image-1',
      editModel: 'gpt-image-1',
      outputDir: studio.settings.outputDir,
      defaultSize: 'auto',
      defaultQuality: 'auto',
      defaultCount: 1,
    }),
    /重新输入 API Key/,
  )
  await studio.saveSettingsWithSecret({
    baseUrl: mock.url.replace('127.0.0.1', '127.0.0.2'),
    generateModel: 'gpt-image-1',
    editModel: 'gpt-image-1',
    outputDir: studio.settings.outputDir,
    defaultSize: 'auto',
    defaultQuality: 'auto',
    defaultCount: 1,
    apiKey: 'sk-new-origin',
  })
  const updated = await studio.settingsView()
  assert.equal(updated.keyConfigured, true)
})

test('connection test reads models with the configured key', async t => {
  const { studio, mock } = await setup(t)
  const result = await studio.testConnection({})
  assert.equal(result.ok, true)
  assert.deepEqual(result.models, ['gpt-image-1', 'gpt-image-1-mini'])
  assert.equal(mock.state.modelCalls, 1)
})

test('generation saves to the internal store and exports a new file', async t => {
  const { studio, mock, out } = await setup(t)
  const started = await studio.startGeneration({ sessionId: 's1', prompt: 'a blue square', requestId: 'req-1' })
  const job = await studio.waitForJob(started.id)
  assert.equal(job.status, 'succeeded')
  assert.equal(mock.state.generationCalls, 1)
  const asset = studio.getAsset(job.result.assetIds[0])
  assert.equal(asset.kind, 'generated')
  assert.equal(asset.width, 16)
  assert.equal(asset.height, 12)
  assert.equal(asset.mime, 'image/png')
  assert.ok(asset.exportedPath.startsWith(out))
  assert.deepEqual(await fs.readFile(asset.exportedPath), IMAGE)
  const files = await fs.readdir(out)
  assert.equal(files.length, 1)
  const board = await studio.getBoard('s1')
  assert.equal(board.nodes.length, 1)
  assert.equal(board.selection, asset.id)
})

test('generation accepts a downloaded provider URL and deduplicates the same request id', async t => {
  const { studio, mock } = await setup(t)
  mock.state.generationMode = 'url'
  const first = await studio.startGeneration({ sessionId: 's1', prompt: 'from url', requestId: 'same' })
  const duplicate = await studio.startGeneration({ sessionId: 's1', prompt: 'from url', requestId: 'same' })
  assert.equal(first.id, duplicate.id)
  const job = await studio.waitForJob(first.id)
  assert.equal(job.status, 'succeeded')
  assert.equal(mock.state.generationCalls, 1)
  const asset = studio.getAsset(job.result.assetIds[0])
  assert.deepEqual(await fs.readFile(asset.exportedPath), IMAGE)
})

test('edits are conditioned on the source, preserve it, and never call generation', async t => {
  const { studio, mock, out } = await setup(t)
  const gen = await studio.startGeneration({ sessionId: 's1', prompt: 'original', requestId: 'g1' })
  const genJob = await studio.waitForJob(gen.id)
  const source = studio.getAsset(genJob.result.assetIds[0])
  const sourceBytes = await fs.readFile(studio.assetPath(source))
  const started = await studio.startEdit({
    sessionId: 's1',
    assetId: source.id,
    instruction: 'make the square green',
    requestId: 'e1',
  })
  const job = await studio.waitForJob(started.id)
  assert.equal(job.status, 'succeeded')
  assert.equal(mock.state.generationCalls, 1)
  assert.equal(mock.state.editCalls, 1)
  assert.match(mock.state.lastEditBody, /name="image"/)
  assert.match(mock.state.lastEditBody, /make the square green/)
  assert.doesNotMatch(mock.state.lastEditBody, /name="mask"/)
  const edited = studio.getAsset(job.result.assetIds[0])
  assert.equal(edited.kind, 'edited')
  assert.equal(edited.sourceAssetId, source.id)
  assert.deepEqual(await fs.readFile(studio.assetPath(source)), sourceBytes)
  const board = await studio.getBoard('s1')
  assert.ok(board.edges.some(edge => edge.from === source.id && edge.to === edited.id))
  assert.equal((await fs.readdir(out)).length, 2)
})

test('canvas annotations supply a same-size mask and are included in the edit prompt', async t => {
  const { studio, mock } = await setup(t)
  const gen = await studio.startGeneration({ sessionId: 's1', prompt: 'original', requestId: 'g1' })
  const genJob = await studio.waitForJob(gen.id)
  const source = studio.getAsset(genJob.result.assetIds[0])
  const mask = makePng(source.width, source.height, [0, 0, 0, 0])
  const annotated = await studio.setAnnotations({
    sessionId: 's1',
    assetId: source.id,
    items: [{ id: 'a1', type: 'rect', points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }], text: 'remove this logo' }],
    maskDataUrl: dataUrlPng(mask),
  })
  assert.ok(annotated.annotations[source.id].maskId)
  const started = await studio.startEdit({
    sessionId: 's1',
    assetId: source.id,
    instruction: 'clean up',
    useAnnotations: true,
    requestId: 'e1',
  })
  const job = await studio.waitForJob(started.id)
  assert.equal(job.status, 'succeeded')
  assert.match(mock.state.lastEditBody, /name="mask"/)
  assert.match(mock.state.lastEditBody, /remove this logo/)
  assert.match(mock.state.lastEditBody, /clean up/)
})

test('a rejected edit fails without falling back to generation and without retrying', async t => {
  const { studio, mock } = await setup(t)
  const gen = await studio.startGeneration({ sessionId: 's1', prompt: 'original', requestId: 'g1' })
  const genJob = await studio.waitForJob(gen.id)
  const source = studio.getAsset(genJob.result.assetIds[0])
  mock.state.editStatus = 404
  const started = await studio.startEdit({ sessionId: 's1', assetId: source.id, instruction: 'change it', requestId: 'e1' })
  const job = await studio.waitForJob(started.id)
  assert.equal(job.status, 'failed')
  assert.equal(job.error.code, 'PROVIDER_NOT_FOUND')
  assert.equal(mock.state.editCalls, 1)
  assert.equal(mock.state.generationCalls, 1)
})

test('host restart marks interrupted jobs unknown and does not replay them', async t => {
  const { home, mock } = await setup(t)
  const paths = join(home, 'data', 'ph-dsh-image', 'jobs.json')
  await fs.writeFile(paths, JSON.stringify({
    schemaVersion: 1,
    items: [{
      id: 'job-old', sessionId: 's1', type: 'edit', status: 'running', phase: 'requesting',
      createdAt: new Date().toISOString(), params: {}, result: { assetIds: [] }, warnings: [],
    }],
  }))
  const studio2 = new ImageStudio(makeMockContext(), { pluginVersion: '0.1.0', dshVersion: '0.3.0-rc.1' })
  await studio2.init()
  const job = studio2.getJob('job-old')
  assert.equal(job.status, 'failed')
  assert.equal(job.outcomeUnknown, true)
  assert.equal(job.error.code, 'HOST_INTERRUPTED')
  assert.equal(mock.state.editCalls, 0)
  await studio2.dispose()
})

test('a 5xx response does not get retried automatically', async t => {
  const { studio, mock } = await setup(t)
  mock.state.generationStatus = 500
  const started = await studio.startGeneration({ sessionId: 's1', prompt: 'will fail', requestId: 'g1' })
  const job = await studio.waitForJob(started.id)
  assert.equal(job.status, 'failed')
  assert.equal(mock.state.generationCalls, 1)
})

test('the newest user-uploaded image can be resolved and ambiguous uploads ask for a choice', async t => {
  const { studio, ctx } = await setup(t)
  const attachment = { attachmentId: 'att-user', mediaType: 'image/png', bytes: IMAGE.length, width: 16, height: 12, name: 'upload.png' }
  ctx.attachments.readImage = async () => ({ ref: attachment, data: IMAGE })
  const message = (images) => ({
    type: 'user/message',
    data: {
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'please change this' }, ...images.map(item => ({ type: 'image', attachment: item }))],
    },
  })
  const agent = { session: { readEvents: async () => [message([attachment])] } }
  const resolved = await studio.resolveToolTarget({ sessionId: 's1', target: 'last-user-upload', agent })
  assert.equal(resolved.ok, true)
  assert.equal(resolved.asset.kind, 'upload')
  assert.equal(resolved.asset.source, 'chat-upload')
  assert.equal(resolved.asset.width, 16)

  const second = { ...attachment, attachmentId: 'att-user-2', name: 'second.png' }
  const ambiguousAgent = { session: { readEvents: async () => [message([attachment, second])] } }
  const ambiguous = await studio.resolveToolTarget({ sessionId: 's1', target: 'last-user-upload', agent: ambiguousAgent })
  assert.equal(ambiguous.ok, false)
  assert.equal(ambiguous.code, 'AMBIGUOUS_TARGET')
  assert.equal(ambiguous.candidates.length, 2)
  const chosen = await studio.resolveToolTarget({ sessionId: 's1', target: 'last-user-upload', attachmentIndex: 1, agent: ambiguousAgent })
  assert.equal(chosen.ok, true)
  assert.equal(chosen.asset.width, 16)
})

test('a failed export keeps the internal asset and can be retried later', async t => {
  const { studio, mock, out } = await setup(t)
  const started = await studio.startGeneration({ sessionId: 's1', prompt: 'export test', requestId: 'g-export' })
  const job = await studio.waitForJob(started.id)
  const asset = studio.getAsset(job.result.assetIds[0])
  await fs.rm(asset.exportedPath)
  const blocker = join(out, 'not-a-directory')
  await fs.writeFile(blocker, 'x')
  studio.settings.outputDir = blocker
  await assert.rejects(() => studio.reexportAsset({ sessionId: 's1', assetId: asset.id }), /无法写入输出文件夹|输出文件夹/)
  assert.ok(studio.getAsset(asset.id).exportError)
  studio.settings.outputDir = join(out, 'restored')
  const exported = await studio.reexportAsset({ sessionId: 's1', assetId: asset.id })
  assert.equal(exported.exportError, '')
  assert.ok(exported.exportedPath.startsWith(join(out, 'restored')))
  assert.deepEqual(await fs.readFile(exported.exportedPath), IMAGE)
  assert.equal(mock.state.generationCalls, 1)
})
