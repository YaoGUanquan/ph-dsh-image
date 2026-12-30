import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ASPECT_RATIOS,
  MAX_DURATION,
  MIN_DURATION,
  MODEL,
  PRICE_PER_SECOND,
  RESOLUTIONS,
  buildVideoPayload,
  createVideoTask,
  downloadVideoContent,
  estimateVideoCost,
  getVideoTask,
  synthesizeSpeech,
  videoApiRoot,
  waitForVideoTask,
} from '../src/host/video-provider.js'
import { ImageError } from '../src/host/util.js'

const SECRET = 'sk-video-secret-key-0123456789'

async function startServer(handler) {
  const requests = []
  const server = http.createServer(async (req, res) => {
    res.on('error', () => {})
    req.on('error', () => {})
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const entry = {
      method: req.method,
      url: req.url,
      headers: req.headers,
      body,
      text: () => body.toString('utf8'),
      json: () => {
        try {
          return JSON.parse(body.toString('utf8'))
        } catch {
          return null
        }
      },
    }
    requests.push(entry)
    try {
      await handler(req, res, entry, requests)
    } catch {
      if (!res.headersSent) res.statusCode = 500
      if (!res.writableEnded) res.end('test handler error')
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    port,
    requests,
    close: async () => {
      server.closeAllConnections?.()
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

async function withServer(handler, run) {
  const server = await startServer(handler)
  try {
    return await run(server)
  } finally {
    await server.close()
  }
}

function sendJson(res, status, value, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(value))
}

async function captureError(fn) {
  try {
    await fn()
  } catch (error) {
    return error
  }
  assert.fail('expected function to throw')
}

function captureSyncError(fn) {
  try {
    fn()
  } catch (error) {
    return error
  }
  assert.fail('expected function to throw')
}

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ph-video-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('constants match the video API contract', () => {
  assert.equal(MODEL, 'muse-video-2.0')
  assert.equal(PRICE_PER_SECOND, 0.15)
  assert.equal(MIN_DURATION, 4)
  assert.equal(MAX_DURATION, 30)
  assert.deepEqual([...ASPECT_RATIOS], ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
  assert.deepEqual([...RESOLUTIONS], ['720p', '1080p', 'auto'])
})

test('videoApiRoot always resolves to a /v1 root without a trailing slash', () => {
  assert.equal(videoApiRoot('https://api.example.com'), 'https://api.example.com/v1')
  assert.equal(videoApiRoot('https://api.example.com/'), 'https://api.example.com/v1')
  assert.equal(videoApiRoot('https://api.example.com/v1'), 'https://api.example.com/v1')
  assert.equal(videoApiRoot('https://api.example.com/v1/'), 'https://api.example.com/v1')
  assert.equal(videoApiRoot('https://api.example.com/v1///'), 'https://api.example.com/v1')
  assert.equal(videoApiRoot('https://api.example.com/proxy/v1'), 'https://api.example.com/proxy/v1')
  assert.equal(videoApiRoot('https://api.example.com/proxy'), 'https://api.example.com/proxy/v1')
  assert.equal(videoApiRoot('http://127.0.0.1:8080'), 'http://127.0.0.1:8080/v1')

  for (const bad of ['ftp://api.example.com', 'not a url', 'https://user:pass@api.example.com', 'https://api.example.com/v1?x=1']) {
    const error = captureSyncError(() => videoApiRoot(bad))
    assert.ok(error instanceof ImageError)
    assert.equal(error.code, 'INVALID_BASE_URL')
  }
  const empty = captureSyncError(() => videoApiRoot('   '))
  assert.equal(empty.code, 'NOT_CONFIGURED')
})

test('estimateVideoCost computes rounded USD cost from duration and price per second', () => {
  assert.deepEqual(estimateVideoCost(6), {
    duration: 6,
    pricePerSecond: 0.15,
    usd: 0.9,
    formula: '6s × $0.15/s = $0.90',
  })
  const week = estimateVideoCost(7)
  assert.equal(week.usd, 1.05)
  assert.equal(estimateVideoCost(10, 0.25).usd, 2.5)
  assert.equal(captureSyncError(() => estimateVideoCost(0)).code, 'INVALID_VIDEO_PARAMS')
  assert.equal(captureSyncError(() => estimateVideoCost('abc')).code, 'INVALID_VIDEO_PARAMS')
  assert.equal(captureSyncError(() => estimateVideoCost(6, -1)).code, 'INVALID_VIDEO_PARAMS')
})

test('buildVideoPayload keeps only whitelisted fields and applies defaults', () => {
  assert.deepEqual(buildVideoPayload({ prompt: '  a cat running  ' }), { model: MODEL, prompt: 'a cat running', duration: 6 })
  const full = buildVideoPayload({
    model: 'custom-video',
    prompt: 'hello',
    duration: 30,
    aspect_ratio: '9:16',
    resolution: '1080p',
    images: ['https://cdn.example.com/1.png'],
    videos: ['http://cdn.example.com/1.mp4'],
    audios: [{ url: 'https://cdn.example.com/1.mp3' }],
    video_mode: 'edit',
    ignored_extra: 'drop me',
    quality: 'high',
  })
  assert.deepEqual(full, {
    model: 'custom-video',
    prompt: 'hello',
    duration: 30,
    aspect_ratio: '9:16',
    resolution: '1080p',
    images: ['https://cdn.example.com/1.png'],
    videos: ['http://cdn.example.com/1.mp4'],
    audios: [{ url: 'https://cdn.example.com/1.mp3' }],
    video_mode: 'edit',
  })
  assert.equal('ignored_extra' in full, false)
  assert.equal('quality' in full, false)
})

test('buildVideoPayload validates prompt, duration, aspect ratio and resolution', () => {
  const invalid = (input) => {
    const error = captureSyncError(() => buildVideoPayload(input))
    assert.ok(error instanceof ImageError)
    assert.equal(error.code, 'INVALID_VIDEO_PARAMS')
    assert.equal(error.status, 400)
    return error
  }
  invalid(undefined)
  invalid({})
  invalid({ prompt: '' })
  invalid({ prompt: '   ' })
  invalid({ prompt: 42 })
  invalid({ prompt: 'x'.repeat(20001) })
  assert.equal(buildVideoPayload({ prompt: 'x'.repeat(20000) }).prompt.length, 20000)

  for (const duration of [3, 31, 4.5, 0, -4, '6', NaN, Infinity]) invalid({ prompt: 'x', duration })
  for (const duration of [4, 5, 6, 30]) assert.equal(buildVideoPayload({ prompt: 'x', duration }).duration, duration)

  invalid({ prompt: 'x', aspect_ratio: '16:10' })
  invalid({ prompt: 'x', aspect_ratio: 16 })
  invalid({ prompt: 'x', resolution: '480p' })
  invalid({ prompt: 'x', resolution: 720 })
  for (const aspect_ratio of ASPECT_RATIOS) {
    assert.equal(buildVideoPayload({ prompt: 'x', aspect_ratio }).aspect_ratio, aspect_ratio)
  }
  for (const resolution of RESOLUTIONS) {
    assert.equal(buildVideoPayload({ prompt: 'x', resolution }).resolution, resolution)
  }
})

test('buildVideoPayload validates material entries, roles, and limits', () => {
  const invalid = (input) => captureSyncError(() => buildVideoPayload(input))
  const payload = buildVideoPayload({
    prompt: 'x',
    images: ['https://cdn.example.com/a.png', { url: 'http://cdn.example.com/b.png', role: ' 首帧 ' }],
    videos: [{ url: 'https://cdn.example.com/c.mp4', role: '尾帧' }],
    audios: ['https://cdn.example.com/d.mp3'],
    video_mode: 'extend',
  })
  assert.deepEqual(payload.images, [
    'https://cdn.example.com/a.png',
    { url: 'http://cdn.example.com/b.png', role: '首帧' },
  ])
  assert.deepEqual(payload.videos, [{ url: 'https://cdn.example.com/c.mp4', role: '尾帧' }])
  assert.deepEqual(payload.audios, ['https://cdn.example.com/d.mp3'])

  for (const bad of ['ftp://cdn.example.com/a.png', 'javascript:alert(1)', '/local/a.png', '', '   ', 42, null]) {
    assert.equal(invalid({ prompt: 'x', images: [bad] }).code, 'INVALID_VIDEO_PARAMS')
  }
  invalid({ prompt: 'x', images: [{ url: 'ftp://x/a.png' }] })
  invalid({ prompt: 'x', images: [{ url: 'https://x/a.png', role: '' }] })
  invalid({ prompt: 'x', images: [{ url: 'https://x/a.png', role: 5 }] })
  invalid({ prompt: 'x', images: [{ url: 'https://x/a.png', role: 'r'.repeat(33) }] })
  invalid({ prompt: 'x', images: 'https://x/a.png' })
  invalid({ prompt: 'x', images: Array.from({ length: 21 }, (_, i) => `https://x/${i}.png`) })
  invalid({ prompt: 'x', videos: Array.from({ length: 6 }, (_, i) => `https://x/${i}.mp4`) })
  invalid({ prompt: 'x', audios: Array.from({ length: 6 }, (_, i) => `https://x/${i}.mp3`) })
  assert.equal(buildVideoPayload({ prompt: 'x', images: Array.from({ length: 20 }, (_, i) => `https://x/${i}.png`) }).images.length, 20)

  const maxAll = buildVideoPayload({
    prompt: 'x',
    images: Array.from({ length: 20 }, (_, i) => `https://x/${i}.png`),
    videos: Array.from({ length: 5 }, (_, i) => `https://x/${i}.mp4`),
    audios: Array.from({ length: 5 }, (_, i) => `https://x/${i}.mp3`),
    video_mode: 'edit',
  })
  assert.equal(maxAll.images.length + maxAll.videos.length + maxAll.audios.length, 30)
})

test('buildVideoPayload validates video_mode and rejects forbidden passthrough keys', () => {
  const invalid = (input) => captureSyncError(() => buildVideoPayload(input))
  invalid({ prompt: 'x', video_mode: 'create' })
  invalid({ prompt: 'x', video_mode: 'edit' })
  invalid({ prompt: 'x', video_mode: 'extend', images: ['https://x/a.png'] })
  assert.equal(buildVideoPayload({ prompt: 'x', videos: ['https://x/a.mp4'] }).video_mode, undefined)
  assert.equal(buildVideoPayload({ prompt: 'x', video_mode: 'edit', videos: ['https://x/a.mp4'] }).video_mode, 'edit')
  // Local uploads can satisfy the video_mode requirement through the optional files option.
  const local = buildVideoPayload(
    { prompt: 'x', video_mode: 'edit' },
    { files: [{ field: 'videos', name: 'clip.mp4', mime: 'video/mp4', buffer: Buffer.from('x') }] },
  )
  assert.equal(local.video_mode, 'edit')
  assert.equal('videos' in local, false)
  assert.equal(captureSyncError(() => buildVideoPayload(
    { prompt: 'x', video_mode: 'extend' },
    { files: [{ field: 'images', name: 'a.png', mime: 'image/png', buffer: Buffer.from('x') }] },
  )).code, 'INVALID_VIDEO_PARAMS')
  assert.equal(captureSyncError(() => buildVideoPayload(
    {
      prompt: 'x',
      images: Array.from({ length: 20 }, (_, i) => `https://x/${i}.png`),
    },
    { files: [{ field: 'images', name: 'a.png', mime: 'image/png', buffer: Buffer.from('x') }] },
  )).code, 'INVALID_VIDEO_PARAMS')
  for (const key of ['first_frame_url', 'last_frame_url', 'files', 'seed', 'fps', 'negative_prompt', 'steps', 'stream']) {
    const error = invalid({ prompt: 'x', [key]: key === 'files' ? [] : '1' })
    assert.equal(error.code, 'INVALID_VIDEO_PARAMS', key)
  }
})

test('createVideoTask posts a validated JSON payload by default', async () => {
  await withServer((req, res) => {
    sendJson(res, 200, { id: 'vid_json_1', status: 'queued' })
  }, async ({ baseUrl, requests }) => {
    const result = await createVideoTask({
      baseUrl: `${baseUrl}/proxy/v1`,
      apiKey: SECRET,
      payload: { prompt: ' a cat ', foo: 'ignored', quality: 'high', resolution: 'auto' },
    })
    assert.deepEqual(result, { id: 'vid_json_1', status: 'queued' })
    assert.equal(requests.length, 1)
    const entry = requests[0]
    assert.equal(entry.method, 'POST')
    assert.equal(entry.url, '/proxy/v1/videos')
    assert.equal(entry.headers.authorization, `Bearer ${SECRET}`)
    assert.equal(entry.headers['content-type'], 'application/json')
    assert.deepEqual(entry.json(), { model: MODEL, prompt: 'a cat', duration: 6, resolution: 'auto' })
  })
})

test('createVideoTask sends multipart fields, URL materials and local files', async () => {
  await withServer((req, res) => {
    sendJson(res, 200, { id: 'vid_mp_1', status: 'queued' })
  }, async ({ baseUrl, requests }) => {
    const png = Buffer.from('FAKE-PNG-BYTES-1234567890')
    const result = await createVideoTask({
      baseUrl: `${baseUrl}/v1/`,
      apiKey: SECRET,
      payload: buildVideoPayload({
        prompt: '  Make it move  ',
        duration: 8,
        aspect_ratio: '16:9',
        resolution: '720p',
        images: ['https://cdn.example.com/a.png', { url: 'https://cdn.example.com/b.png', role: '首帧' }],
        videos: [{ url: 'https://cdn.example.com/clip.mp4', role: '尾帧' }],
        video_mode: 'extend',
      }),
      files: [
        { field: 'images', name: 'cat.png', mime: 'image/png', buffer: png },
        { field: 'videos', name: 'local clip.mp4', mime: 'video/mp4', buffer: Buffer.from('LOCAL-VIDEO-DATA') },
      ],
    })
    assert.equal(result.id, 'vid_mp_1')
    assert.equal(requests.length, 1)
    const entry = requests[0]
    assert.equal(entry.method, 'POST')
    assert.equal(entry.url, '/v1/videos')
    assert.equal(entry.headers.authorization, `Bearer ${SECRET}`)
    assert.match(entry.headers['content-type'], /^multipart\/form-data; boundary=/)
    const text = entry.text()
    assert.match(text, /name="model"\r\n\r\nmuse-video-2\.0/)
    assert.match(text, /name="prompt"\r\n\r\nMake it move/)
    assert.match(text, /name="duration"\r\n\r\n8/)
    assert.match(text, /name="aspect_ratio"\r\n\r\n16:9/)
    assert.match(text, /name="resolution"\r\n\r\n720p/)
    assert.match(text, /name="video_mode"\r\n\r\nextend/)
    assert.ok(text.includes('name="images"\r\n\r\nhttps://cdn.example.com/a.png'))
    assert.ok(text.includes('name="images"\r\n\r\n{"url":"https://cdn.example.com/b.png","role":"首帧"}'))
    assert.ok(text.includes('name="videos"\r\n\r\n{"url":"https://cdn.example.com/clip.mp4","role":"尾帧"}'))
    assert.match(text, /name="images"; filename="cat\.png"\r\nContent-Type: image\/png/)
    assert.ok(entry.body.includes(png))
    assert.match(text, /name="videos"; filename="local clip\.mp4"\r\nContent-Type: video\/mp4/)
    assert.ok(entry.body.includes(Buffer.from('LOCAL-VIDEO-DATA')))
    assert.equal((text.match(/name="images"/g) || []).length, 3)
  })
})

test('createVideoTask allows video_mode when the only video material is a local file', async () => {
  await withServer((req, res) => {
    sendJson(res, 200, { id: 'vid_local_video' })
  }, async ({ baseUrl, requests }) => {
    const result = await createVideoTask({
      baseUrl,
      apiKey: SECRET,
      payload: { prompt: 'extend the shot', video_mode: 'extend' },
      files: [{ field: 'videos', name: 'shot.mp4', mime: 'video/mp4', buffer: Buffer.from('VIDEOBYTES') }],
    })
    assert.equal(result.id, 'vid_local_video')
    const text = requests[0].text()
    assert.match(text, /name="video_mode"\r\n\r\nextend/)
    assert.match(text, /name="videos"; filename="shot\.mp4"/)
    assert.ok(requests[0].body.includes(Buffer.from('VIDEOBYTES')))
  })
})

test('createVideoTask validates payload and files before calling fetch', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls++
    return new Response(JSON.stringify({ id: 'should-not-happen' }), { status: 200 })
  }
  const e1 = await captureError(() => createVideoTask({
    baseUrl: 'https://api.example.com', apiKey: SECRET, payload: { prompt: '' }, fetchImpl,
  }))
  assert.equal(e1.code, 'INVALID_VIDEO_PARAMS')
  const e2 = await captureError(() => createVideoTask({
    baseUrl: 'https://api.example.com', apiKey: SECRET, payload: { prompt: 'x' },
    files: [{ field: 'bad', name: 'a.png', mime: 'image/png', buffer: Buffer.from('x') }], fetchImpl,
  }))
  assert.equal(e2.code, 'INVALID_VIDEO_PARAMS')
  const e3 = await captureError(() => createVideoTask({
    baseUrl: 'https://api.example.com', apiKey: SECRET, payload: { prompt: 'x' },
    files: [{ field: 'images', name: 'a.png', mime: 'image/png', buffer: 'not-binary' }], fetchImpl,
  }))
  assert.equal(e3.code, 'INVALID_VIDEO_PARAMS')
  const images = Array.from({ length: 20 }, (_, i) => `https://cdn.example.com/${i}.png`)
  const e4 = await captureError(() => createVideoTask({
    baseUrl: 'https://api.example.com', apiKey: SECRET, payload: { prompt: 'x', images },
    files: [{ field: 'images', name: 'extra.png', mime: 'image/png', buffer: Buffer.from('x') }], fetchImpl,
  }))
  assert.equal(e4.code, 'INVALID_VIDEO_PARAMS')
  const e5 = await captureError(() => createVideoTask({
    baseUrl: 'ftp://api.example.com', apiKey: SECRET, payload: { prompt: 'x' }, fetchImpl,
  }))
  assert.equal(e5.code, 'INVALID_BASE_URL')
  assert.equal(calls, 0)
})

test('createVideoTask does not retry HTTP 500 and redacts provider error bodies', async () => {
  await withServer((req, res) => {
    sendJson(res, 500, { error: { message: `upstream exploded for ${SECRET}` } })
  }, async ({ baseUrl, requests }) => {
    let fetchCalls = 0
    const error = await captureError(() => createVideoTask({
      baseUrl,
      apiKey: SECRET,
      payload: { prompt: 'x' },
      fetchImpl: (url, options) => {
        fetchCalls++
        return fetch(url, options)
      },
    }))
    assert.equal(fetchCalls, 1)
    assert.equal(requests.length, 1)
    assert.ok(error instanceof ImageError)
    assert.equal(error.code, 'PROVIDER_ERROR')
    assert.equal(error.status, 502)
    assert.match(error.message, /HTTP 500/)
    assert.ok(error.message.includes('[redacted]'))
    assert.ok(!error.message.includes(SECRET))
  })
})

test('createVideoTask maps auth, forbidden, not found, rate limit and validation errors without retrying', async () => {
  const cases = [
    [401, 'PROVIDER_AUTH', 502],
    [403, 'PROVIDER_FORBIDDEN', 502],
    [404, 'PROVIDER_NOT_FOUND', 502],
    [429, 'PROVIDER_RATE_LIMIT', 429],
    [400, 'PROVIDER_ERROR', 502],
    [409, 'PROVIDER_ERROR', 502],
  ]
  for (const [status, code, mapped] of cases) {
    let hits = 0
    await withServer((req, res) => {
      hits++
      sendJson(res, status, { error: { message: `failure ${SECRET}` } })
    }, async ({ baseUrl }) => {
      const error = await captureError(() => createVideoTask({ baseUrl, apiKey: SECRET, payload: { prompt: 'x' } }))
      assert.equal(error.code, code, `status ${status}`)
      assert.equal(error.status, mapped, `status ${status}`)
      assert.equal(hits, 1, `status ${status} must not retry`)
      assert.ok(!error.message.includes(SECRET))
    })
  }
})

test('createVideoTask reports unknown outcome on network failure, timeout and missing task id', async () => {
  const networkError = await captureError(() => createVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    payload: { prompt: 'x' },
    fetchImpl: async () => {
      throw new Error(`connect ECONNRESET while sending ${SECRET}`)
    },
  }))
  assert.equal(networkError.code, 'VIDEO_CREATE_UNKNOWN')
  assert.equal(networkError.outcomeUnknown, true)
  assert.equal(networkError.status, 502)
  assert.match(networkError.message, /提交结果未知/)
  assert.match(networkError.message, /请先核对任务记录，不要直接重新提交/)
  assert.ok(networkError.message.includes('[redacted]'))
  assert.ok(!networkError.message.includes(SECRET))

  const keepAlive = setInterval(() => {}, 1000)
  let timeoutError
  try {
    timeoutError = await captureError(() => createVideoTask({
      baseUrl: 'https://api.example.com',
      apiKey: SECRET,
      payload: { prompt: 'x' },
      timeoutMs: 25,
      fetchImpl: (url, options) => new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      }),
    }))
  } finally {
    clearInterval(keepAlive)
  }
  assert.equal(timeoutError.code, 'VIDEO_CREATE_UNKNOWN')
  assert.equal(timeoutError.status, 504)
  assert.match(timeoutError.message, /提交结果未知/)

  for (const body of [{}, { id: '' }, { id: '   ' }, { id: 42 }, { status: 'queued' }]) {
    await withServer((req, res) => sendJson(res, 200, body), async ({ baseUrl }) => {
      const error = await captureError(() => createVideoTask({ baseUrl, apiKey: SECRET, payload: { prompt: 'x' } }))
      assert.equal(error.code, 'VIDEO_CREATE_UNKNOWN')
      assert.equal(error.status, 502)
      assert.match(error.message, /请先核对任务记录，不要直接重新提交/)
    })
  }
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('<html>not json</html>')
  }, async ({ baseUrl }) => {
    const error = await captureError(() => createVideoTask({ baseUrl, apiKey: SECRET, payload: { prompt: 'x' } }))
    assert.equal(error.code, 'VIDEO_CREATE_UNKNOWN')
    assert.ok(!error.message.includes(SECRET))
  })
})

test('createVideoTask refuses redirects and never forwards the key to another origin', async () => {
  let targetHits = 0
  const target = await startServer((req, res) => {
    targetHits++
    sendJson(res, 200, { id: 'evil' })
  })
  try {
    const source = await startServer((req, res) => {
      res.writeHead(302, { location: `${target.baseUrl}/v1/videos` })
      res.end()
    })
    try {
      const error = await captureError(() => createVideoTask({
        baseUrl: source.baseUrl, apiKey: SECRET, payload: { prompt: 'x' },
      }))
      assert.equal(error.code, 'PROVIDER_REDIRECT')
      assert.equal(targetHits, 0)
    } finally {
      await source.close()
    }
  } finally {
    await target.close()
  }
})

test('getVideoTask retries 429 and honors Retry-After seconds', async () => {
  await withServer((req, res, entry, requests) => {
    if (requests.length === 1) {
      sendJson(res, 429, { error: { message: 'slow down' } }, { 'retry-after': '2' })
      return
    }
    sendJson(res, 200, { id: 'task/1 a', status: 'in_progress', progress: 40 })
  }, async ({ baseUrl, requests }) => {
    const sleeps = []
    const data = await getVideoTask({
      baseUrl,
      apiKey: SECRET,
      taskId: 'task/1 a',
      retryDelays: [10, 20],
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })
    assert.deepEqual(data, { id: 'task/1 a', status: 'in_progress', progress: 40 })
    assert.equal(requests.length, 2)
    assert.equal(requests[0].url, '/v1/videos/task%2F1%20a')
    assert.equal(requests[0].method, 'GET')
    assert.equal(requests[0].headers.authorization, `Bearer ${SECRET}`)
    assert.equal(requests[0].headers['content-type'], undefined)
    assert.deepEqual(sleeps, [2000])
  })
})

test('getVideoTask retries transient server errors and network failures', async () => {
  await withServer((req, res, entry, requests) => {
    if (requests.length <= 2) {
      sendJson(res, 503, { error: { message: 'busy' } })
      return
    }
    sendJson(res, 200, { id: 't1', status: 'queued' })
  }, async ({ baseUrl, requests }) => {
    const sleeps = []
    const data = await getVideoTask({
      baseUrl, apiKey: SECRET, taskId: 't1', retryDelays: [5, 7],
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })
    assert.equal(data.status, 'queued')
    assert.equal(requests.length, 3)
    assert.deepEqual(sleeps, [5, 7])
  })

  let calls = 0
  const sleeps = []
  const data = await getVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 't2',
    retryDelays: [3, 4],
    sleep: async (ms) => {
      sleeps.push(ms)
    },
    fetchImpl: async () => {
      calls++
      if (calls <= 2) throw new Error(`socket reset ${SECRET}`)
      return new Response(JSON.stringify({ id: 't2', status: 'completed' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  assert.equal(data.status, 'completed')
  assert.equal(calls, 3)
  assert.deepEqual(sleeps, [3, 4])

  await withServer((req, res) => sendJson(res, 429, { error: { message: 'rate limited' } }), async ({ baseUrl, requests }) => {
    const error = await captureError(() => getVideoTask({
      baseUrl, apiKey: SECRET, taskId: 't429', retryDelays: [5, 5], sleep: async () => {},
    }))
    assert.equal(error.code, 'PROVIDER_RATE_LIMIT')
    assert.equal(error.status, 429)
    assert.equal(requests.length, 3)
  })
})

test('getVideoTask stops on 409 and maps other non-retryable HTTP errors', async () => {
  let hits = 0
  await withServer((req, res) => {
    hits++
    sendJson(res, 409, { error: { message: `task not ready ${SECRET}` } })
  }, async ({ baseUrl }) => {
    const sleeps = []
    const error = await captureError(() => getVideoTask({
      baseUrl, apiKey: SECRET, taskId: 't409', retryDelays: [5, 5],
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    }))
    assert.equal(error.code, 'PROVIDER_HTTP_409')
    assert.match(error.message, /task not ready/)
    assert.ok(error.message.includes('[redacted]'))
    assert.ok(!error.message.includes(SECRET))
    assert.equal(hits, 1)
    assert.deepEqual(sleeps, [])
  })

  const cases = [
    [401, 'PROVIDER_AUTH'],
    [403, 'PROVIDER_FORBIDDEN'],
    [404, 'PROVIDER_NOT_FOUND'],
    [400, 'PROVIDER_HTTP_400'],
  ]
  for (const [status, code] of cases) {
    let calls = 0
    await withServer((req, res) => {
      calls++
      sendJson(res, status, { error: { message: 'nope' } })
    }, async ({ baseUrl }) => {
      const error = await captureError(() => getVideoTask({
        baseUrl, apiKey: SECRET, taskId: 't', retryDelays: [5, 5], sleep: async () => {},
      }))
      assert.equal(error.code, code, `status ${status}`)
      assert.equal(calls, 1, `status ${status} must not retry`)
    })
  }

  await withServer((req, res) => sendJson(res, 500, { error: { message: 'always failing' } }), async ({ baseUrl, requests }) => {
    const error = await captureError(() => getVideoTask({
      baseUrl, apiKey: SECRET, taskId: 't500', retryDelays: [5, 5], sleep: async () => {},
    }))
    assert.equal(error.code, 'PROVIDER_HTTP_500')
    assert.equal(requests.length, 3)
  })
})

test('getVideoTask reports a query failure (not generation failure) after retries are exhausted', async () => {
  let calls = 0
  const sleeps = []
  const error = await captureError(() => getVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 't-net',
    retryDelays: [5, 10, 20],
    sleep: async (ms) => {
      sleeps.push(ms)
    },
    fetchImpl: async () => {
      calls++
      throw new Error('ETIMEDOUT')
    },
  }))
  assert.equal(calls, 4)
  assert.deepEqual(sleeps, [5, 10, 20])
  assert.equal(error.code, 'VIDEO_QUERY_FAILED')
  assert.equal(error.status, 504)
  assert.equal(error.message, '查询暂时失败，请保留任务 ID 稍后继续查询')

  let timeoutCalls = 0
  const keepAlive = setInterval(() => {}, 1000)
  let timeoutError
  try {
    timeoutError = await captureError(() => getVideoTask({
      baseUrl: 'https://api.example.com',
      apiKey: SECRET,
      taskId: 't-timeout',
      retryDelays: [],
      timeoutMs: 20,
      fetchImpl: (url, options) => {
        timeoutCalls++
        return new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      },
    }))
  } finally {
    clearInterval(keepAlive)
  }
  assert.equal(timeoutCalls, 1)
  assert.equal(timeoutError.code, 'VIDEO_QUERY_FAILED')
})

test('getVideoTask refuses redirects and honors abort before starting', async () => {
  await withServer((req, res) => {
    res.writeHead(302, { location: 'https://evil.example.com/v1/videos/t-redirect' })
    res.end()
  }, async ({ baseUrl }) => {
    const error = await captureError(() => getVideoTask({
      baseUrl, apiKey: SECRET, taskId: 't-redirect', retryDelays: [5, 5],
      sleep: async () => {
        assert.fail('redirects must not be retried')
      },
    }))
    assert.equal(error.code, 'PROVIDER_REDIRECT')
  })

  const controller = new AbortController()
  controller.abort()
  let hits = 0
  const error = await captureError(() => getVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 't',
    signal: controller.signal,
    fetchImpl: async () => {
      hits++
      return new Response('{}', { status: 200 })
    },
  }))
  assert.equal(error.code, 'CANCELLED')
  assert.equal(error.status, 499)
  assert.equal(hits, 0)
})

test('waitForVideoTask polls queued -> in_progress -> completed and reports progress changes', async () => {
  const states = [
    { id: 'task-1', status: 'queued', progress: 0 },
    { id: 'task-1', status: 'queued', progress: 0 },
    { id: 'task-1', status: 'in_progress', progress: 55 },
    { id: 'task-1', status: 'completed', progress: 100, video_url: 'https://cdn.example.com/out.mp4' },
  ]
  const sleeps = []
  const seen = []
  const result = await waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-1',
    intervalMs: 1000,
    timeoutMs: 60000,
    poll: async () => states.shift(),
    sleep: async (ms) => {
      sleeps.push(ms)
    },
    onProgress: (data) => seen.push(`${data.status}:${data.progress}`),
  })
  assert.equal(result.status, 'completed')
  assert.equal(result.video_url, 'https://cdn.example.com/out.mp4')
  assert.equal(states.length, 0)
  assert.deepEqual(sleeps, [1000, 1000, 1000])
  assert.deepEqual(seen, ['queued:0', 'in_progress:55', 'completed:100'])
})

test('waitForVideoTask keeps polling a completed task until delivery_status is ready', async () => {
  const states = [
    { id: 'task-d', status: 'in_progress', progress: 90 },
    { id: 'task-d', status: 'completed', progress: 100, delivery_status: 'processing' },
    { id: 'task-d', status: 'completed', progress: 100, delivery_status: 'ready' },
  ]
  const sleeps = []
  const result = await waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-d',
    intervalMs: 50,
    timeoutMs: 1000,
    poll: async () => states.shift(),
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })
  assert.equal(result.delivery_status, 'ready')
  assert.deepEqual(sleeps, [50, 50])

  let quickPolls = 0
  const quick = await waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-q',
    poll: async () => {
      quickPolls++
      return { id: 'task-q', status: 'completed' }
    },
    sleep: async () => {
      assert.fail('completed without delivery_status must be terminal')
    },
  })
  assert.equal(quick.status, 'completed')
  assert.equal(quickPolls, 1)
})

test('waitForVideoTask stops on failure and includes provider error details', async () => {
  let polls = 0
  const sleeps = []
  const error = await captureError(() => waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-f',
    intervalMs: 50,
    timeoutMs: 5000,
    poll: async () => {
      polls++
      if (polls === 1) return { id: 'task-f', status: 'in_progress', progress: 20 }
      return { id: 'task-f', status: 'failed', error: { code: 'CONTENT_POLICY', message: 'prompt rejected' } }
    },
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  }))
  assert.equal(error.code, 'VIDEO_GENERATION_FAILED')
  assert.match(error.message, /CONTENT_POLICY/)
  assert.match(error.message, /prompt rejected/)
  assert.equal(polls, 2)
  assert.deepEqual(sleeps, [50])
})

test('waitForVideoTask rejects unknown statuses and keeps the task id in the message', async () => {
  const error = await captureError(() => waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-unknown-42',
    poll: async () => ({ id: 'task-unknown-42', status: 'mystery' }),
  }))
  assert.equal(error.code, 'VIDEO_UNKNOWN_STATUS')
  assert.match(error.message, /task-unknown-42/)
  assert.match(error.message, /mystery/)

  const missing = await captureError(() => waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-missing-status',
    poll: async () => ({ id: 'task-missing-status' }),
  }))
  assert.equal(missing.code, 'VIDEO_UNKNOWN_STATUS')
  assert.match(missing.message, /task-missing-status/)
})

test('waitForVideoTask times out without marking the task failed', async () => {
  let polls = 0
  const sleeps = []
  const error = await captureError(() => waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-slow',
    intervalMs: 50,
    timeoutMs: 120,
    poll: async () => {
      polls++
      return { id: 'task-slow', status: 'in_progress', progress: polls * 10 }
    },
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  }))
  assert.equal(error.code, 'VIDEO_WAIT_TIMEOUT')
  assert.equal(error.status, 504)
  assert.equal(error.message, '等待超时，任务可能仍在生成，请继续查询：task-slow')
  assert.deepEqual(sleeps, [50, 50, 20])
  assert.equal(polls, 3)
})

test('waitForVideoTask aborts with CANCELLED', async () => {
  const pre = new AbortController()
  pre.abort()
  let polls = 0
  const e1 = await captureError(() => waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-a',
    signal: pre.signal,
    poll: async () => {
      polls++
      return { status: 'in_progress' }
    },
  }))
  assert.equal(e1.code, 'CANCELLED')
  assert.equal(e1.status, 499)
  assert.equal(polls, 0)

  const controller = new AbortController()
  const e2 = await captureError(() => waitForVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 'task-b',
    signal: controller.signal,
    intervalMs: 100,
    timeoutMs: 5000,
    poll: async () => ({ id: 'task-b', status: 'in_progress' }),
    sleep: async () => {
      controller.abort()
    },
  }))
  assert.equal(e2.code, 'CANCELLED')
  assert.equal(e2.status, 499)
})

test('waitForVideoTask default poll uses getVideoTask against the service', async () => {
  await withServer((req, res, entry, requests) => {
    if (requests.length === 1) {
      sendJson(res, 200, { id: 'task-http', status: 'queued' })
      return
    }
    if (requests.length === 2) {
      sendJson(res, 200, { id: 'task-http', status: 'in_progress', progress: 50 })
      return
    }
    sendJson(res, 200, { id: 'task-http', status: 'completed', progress: 100 })
  }, async ({ baseUrl, requests }) => {
    const sleeps = []
    const result = await waitForVideoTask({
      baseUrl,
      apiKey: SECRET,
      taskId: 'task-http',
      intervalMs: 5,
      timeoutMs: 5000,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
      retryDelays: [],
    })
    assert.equal(result.status, 'completed')
    assert.equal(requests.length, 3)
    assert.equal(requests[0].url, '/v1/videos/task-http')
    assert.deepEqual(sleeps, [5, 5])
  })
})

test('downloadVideoContent streams to a .part file, creates parent directories, and renames on success', async (t) => {
  const dir = await tempDir(t)
  const payload = Buffer.alloc(70000)
  for (let i = 0; i < payload.length; i++) payload[i] = i % 251
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': String(payload.length) })
    res.end(payload)
  }, async ({ baseUrl, requests }) => {
    const dest = join(dir, 'nested', 'deep', 'clip.mp4')
    const result = await downloadVideoContent({
      baseUrl, apiKey: SECRET, taskId: 'video/9', destPath: dest, sleep: async () => {},
    })
    assert.deepEqual(result, { path: dest, bytes: payload.length })
    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, '/v1/videos/video%2F9/content')
    assert.equal(requests[0].headers.authorization, `Bearer ${SECRET}`)
    assert.deepEqual(await readFile(dest), payload)
    assert.deepEqual(await readdir(join(dir, 'nested', 'deep')), ['clip.mp4'])
  })
})

test('downloadVideoContent accepts application/octet-stream and small files', async (t) => {
  const dir = await tempDir(t)
  const bytes = Buffer.from('octet-video')
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream; charset=binary' })
    res.end(bytes)
  }, async ({ baseUrl }) => {
    const dest = join(dir, 'clip.bin')
    const result = await downloadVideoContent({ baseUrl, apiKey: SECRET, taskId: 't', destPath: dest })
    assert.deepEqual(result, { path: dest, bytes: bytes.length })
    assert.deepEqual(await readFile(dest), bytes)
    assert.equal(existsSync(`${dest}.part`), false)
  })
})

test('downloadVideoContent rejects invalid content types, empty bodies, and length mismatches', async (t) => {
  const dir = await tempDir(t)

  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<html>nope</html>')
  }, async ({ baseUrl }) => {
    const dest = join(dir, 'bad.html')
    const error = await captureError(() => downloadVideoContent({
      baseUrl, apiKey: SECRET, taskId: 't', destPath: dest, retryDelays: [],
    }))
    assert.equal(error.code, 'DOWNLOAD_INVALID_CONTENT')
    assert.equal(existsSync(dest), false)
    assert.equal(existsSync(`${dest}.part`), false)
  })

  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': '0' })
    res.end()
  }, async ({ baseUrl }) => {
    const dest = join(dir, 'empty.mp4')
    const error = await captureError(() => downloadVideoContent({
      baseUrl, apiKey: SECRET, taskId: 't', destPath: dest, retryDelays: [],
    }))
    assert.equal(error.code, 'DOWNLOAD_EMPTY')
    assert.equal(existsSync(dest), false)
    assert.equal(existsSync(`${dest}.part`), false)
  })

  const dest = join(dir, 'short.mp4')
  const error = await captureError(() => downloadVideoContent({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 't',
    destPath: dest,
    retryDelays: [],
    fetchImpl: async () => new Response(Buffer.from('only-ten!!'), {
      status: 200,
      headers: { 'content-type': 'application/octet-stream', 'content-length': '100' },
    }),
  }))
  assert.equal(error.code, 'DOWNLOAD_INCOMPLETE')
  assert.match(error.message, /100/)
  assert.equal(existsSync(dest), false)
  assert.equal(existsSync(`${dest}.part`), false)
})

test('downloadVideoContent enforces maxBytes and cleans up the .part file', async (t) => {
  const dir = await tempDir(t)

  await withServer((req, res) => {
    const big = Buffer.alloc(4096, 1)
    res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': String(big.length) })
    res.end(big)
  }, async ({ baseUrl }) => {
    const dest = join(dir, 'too-big-declared.mp4')
    const error = await captureError(() => downloadVideoContent({
      baseUrl, apiKey: SECRET, taskId: 't', destPath: dest, maxBytes: 1024, retryDelays: [],
    }))
    assert.equal(error.code, 'DOWNLOAD_TOO_LARGE')
    assert.equal(existsSync(dest), false)
    assert.equal(existsSync(`${dest}.part`), false)
  })

  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'video/mp4', 'transfer-encoding': 'chunked' })
    res.write(Buffer.alloc(800, 2))
    res.write(Buffer.alloc(800, 2))
    res.end(Buffer.alloc(10, 2))
  }, async ({ baseUrl }) => {
    const dest = join(dir, 'too-big-streamed.mp4')
    const error = await captureError(() => downloadVideoContent({
      baseUrl, apiKey: SECRET, taskId: 't', destPath: dest, maxBytes: 1024, retryDelays: [],
    }))
    assert.equal(error.code, 'DOWNLOAD_TOO_LARGE')
    assert.equal(existsSync(dest), false)
    assert.equal(existsSync(`${dest}.part`), false)
  })
})

test('downloadVideoContent retries 409/5xx, honors Retry-After, and streams success', async (t) => {
  const dir = await tempDir(t)
  const bytes = Buffer.from('FINAL-VIDEO-BYTES')
  await withServer((req, res, entry, requests) => {
    if (requests.length === 1) {
      sendJson(res, 409, { error: { message: 'content not ready' } }, { 'retry-after': '2' })
      return
    }
    if (requests.length === 2) {
      sendJson(res, 503, { error: { message: 'try later' } })
      return
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) })
    res.end(bytes)
  }, async ({ baseUrl, requests }) => {
    const sleeps = []
    const dest = join(dir, 'retried.mp4')
    const result = await downloadVideoContent({
      baseUrl,
      apiKey: SECRET,
      taskId: 't-retry',
      destPath: dest,
      retryDelays: [10, 20],
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })
    assert.deepEqual(result, { path: dest, bytes: bytes.length })
    assert.equal(requests.length, 3)
    assert.deepEqual(sleeps, [2000, 20])
    assert.deepEqual(await readFile(dest), bytes)
    assert.equal(existsSync(`${dest}.part`), false)
  })
})

test('downloadVideoContent fails with mapped code after retries are exhausted', async (t) => {
  const dir = await tempDir(t)
  let hits = 0
  await withServer((req, res) => {
    hits++
    sendJson(res, 409, { error: { message: `not ready ${SECRET}` } })
  }, async ({ baseUrl }) => {
    const sleeps = []
    const dest = join(dir, 'never.mp4')
    const error = await captureError(() => downloadVideoContent({
      baseUrl, apiKey: SECRET, taskId: 't', destPath: dest, retryDelays: [5, 6],
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    }))
    assert.equal(error.code, 'PROVIDER_HTTP_409')
    assert.equal(hits, 3)
    assert.deepEqual(sleeps, [5, 6])
    assert.ok(error.message.includes('[redacted]'))
    assert.ok(!error.message.includes(SECRET))
    assert.equal(existsSync(dest), false)
    assert.equal(existsSync(`${dest}.part`), false)
  })

  let netCalls = 0
  const netError = await captureError(() => downloadVideoContent({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 't',
    destPath: join(dir, 'net.mp4'),
    retryDelays: [1, 2],
    sleep: async () => {},
    fetchImpl: async () => {
      netCalls++
      throw new Error(`reset during download ${SECRET}`)
    },
  }))
  assert.equal(netError.code, 'DOWNLOAD_FAILED')
  assert.equal(netCalls, 3)
  assert.ok(netError.message.includes('[redacted]'))
  assert.ok(!netError.message.includes(SECRET))
})

test('downloadVideoContent does not retry 404 and never overwrites an existing file', async (t) => {
  const dir = await tempDir(t)
  let hits = 0
  await withServer((req, res) => {
    hits++
    sendJson(res, 404, { error: { message: 'no such task' } })
  }, async ({ baseUrl }) => {
    const dest = join(dir, 'missing.mp4')
    const error = await captureError(() => downloadVideoContent({
      baseUrl, apiKey: SECRET, taskId: 't404', destPath: dest, retryDelays: [5, 5],
      sleep: async () => {
        assert.fail('404 must not be retried')
      },
    }))
    assert.equal(error.code, 'PROVIDER_NOT_FOUND')
    assert.equal(hits, 1)
    assert.equal(existsSync(dest), false)
  })

  const existing = join(dir, 'existing.mp4')
  await writeFile(existing, 'keep me')
  let serverHits = 0
  await withServer((req, res) => {
    serverHits++
    res.writeHead(200, { 'content-type': 'video/mp4' })
    res.end('replacement')
  }, async ({ baseUrl }) => {
    const error = await captureError(() => downloadVideoContent({
      baseUrl, apiKey: SECRET, taskId: 't', destPath: existing, retryDelays: [],
    }))
    assert.equal(error.code, 'FILE_EXISTS')
    assert.equal(error.status, 409)
    assert.equal(serverHits, 0)
    assert.equal(await readFile(existing, 'utf8'), 'keep me')
    assert.equal(existsSync(`${existing}.part`), false)
  })
})

test('downloadVideoContent aborts cleanly and removes the .part file', async (t) => {
  const dir = await tempDir(t)

  const pre = new AbortController()
  pre.abort()
  const preError = await captureError(() => downloadVideoContent({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    taskId: 't',
    destPath: join(dir, 'pre.mp4'),
    signal: pre.signal,
    fetchImpl: async () => {
      assert.fail('an aborted request must not call fetch')
    },
  }))
  assert.equal(preError.code, 'CANCELLED')
  assert.equal(preError.status, 499)

  const controller = new AbortController()
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'video/mp4', 'transfer-encoding': 'chunked' })
    res.write(Buffer.alloc(1024, 7))
    const timer = setTimeout(() => {
      try {
        res.end(Buffer.alloc(1024, 7))
      } catch {
        // Socket already closed by the abort.
      }
    }, 5000)
    res.on('close', () => clearTimeout(timer))
  }, async ({ baseUrl }) => {
    const dest = join(dir, 'aborted.mp4')
    const timer = setTimeout(() => controller.abort(), 60)
    const error = await captureError(() => downloadVideoContent({
      baseUrl,
      apiKey: SECRET,
      taskId: 't-abort',
      destPath: dest,
      signal: controller.signal,
      retryDelays: [5, 5],
      timeoutMs: 30000,
    }))
    clearTimeout(timer)
    assert.equal(error.code, 'CANCELLED')
    assert.equal(error.status, 499)
    assert.equal(existsSync(dest), false)
    assert.equal(existsSync(`${dest}.part`), false)
  })
})

test('synthesizeSpeech posts JSON and returns audio bytes', async () => {
  const audio = Buffer.from([0x49, 0x44, 0x33, 1, 2, 3, 4, 5])
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(audio.length) })
    res.end(audio)
  }, async ({ baseUrl, requests }) => {
    const result = await synthesizeSpeech({ baseUrl: `${baseUrl}/v1/`, apiKey: SECRET, input: '你好，世界' })
    assert.ok(Buffer.isBuffer(result))
    assert.deepEqual(result, audio)
    assert.equal(requests.length, 1)
    const entry = requests[0]
    assert.equal(entry.method, 'POST')
    assert.equal(entry.url, '/v1/audio/speech')
    assert.equal(entry.headers.authorization, `Bearer ${SECRET}`)
    assert.equal(entry.headers['content-type'], 'application/json')
    assert.deepEqual(entry.json(), { model: 'tts-1', voice: 'alloy', input: '你好，世界', response_format: 'mp3' })
  })

  const customAudio = Buffer.from('MP3DATA')
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'audio/mpeg' })
    res.end(customAudio)
  }, async ({ baseUrl, requests }) => {
    const result = await synthesizeSpeech({ baseUrl, apiKey: SECRET, model: 'tts-1-hd', voice: 'nova', input: 'hello' })
    assert.deepEqual(result, customAudio)
    assert.deepEqual(requests[0].json(), { model: 'tts-1-hd', voice: 'nova', input: 'hello', response_format: 'mp3' })
  })
})

test('synthesizeSpeech forwards emotion instructions and speed only when given, and validates them', async () => {
  const audio = Buffer.from('ID3STYLED')
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'audio/mpeg' })
    res.end(audio)
  }, async ({ baseUrl, requests }) => {
    const result = await synthesizeSpeech({
      baseUrl,
      apiKey: SECRET,
      model: 'gpt-4o-mini-tts',
      voice: 'nova',
      input: '别丧啦！看我的——柔软魔法，登场！',
      instructions: '  元气俏皮的少女音，兴奋上扬、尾音轻快  ',
      speed: 1.15,
    })
    assert.deepEqual(result, audio)
    assert.deepEqual(requests[0].json(), {
      model: 'gpt-4o-mini-tts',
      voice: 'nova',
      input: '别丧啦！看我的——柔软魔法，登场！',
      response_format: 'mp3',
      speed: 1.15,
      instructions: '元气俏皮的少女音，兴奋上扬、尾音轻快',
    })
    await synthesizeSpeech({ baseUrl, apiKey: SECRET, input: '只有语气', instructions: '疲惫、低声、语速慢' })
    assert.equal('speed' in requests[1].json(), false)
    assert.equal(requests[1].json().instructions, '疲惫、低声、语速慢')
  })

  let fetchCalls = 0
  const noFetch = async () => {
    fetchCalls++
    throw new Error('must not be called')
  }
  for (const speed of [0, 0.1, 4.5, 'fast']) {
    const error = await captureError(() => synthesizeSpeech({
      baseUrl: 'https://api.example.com', apiKey: SECRET, input: 'hi', speed, fetchImpl: noFetch,
    }))
    assert.equal(error.code, 'INVALID_VIDEO_PARAMS')
    assert.match(error.message, /speed/)
  }
  const longError = await captureError(() => synthesizeSpeech({
    baseUrl: 'https://api.example.com', apiKey: SECRET, input: 'hi', instructions: 'x'.repeat(1201), fetchImpl: noFetch,
  }))
  assert.equal(longError.code, 'INVALID_VIDEO_PARAMS')
  assert.match(longError.message, /instructions/)
  assert.equal(fetchCalls, 0)

  await withServer((req, res) => {
    sendJson(res, 400, { error: { message: 'unknown field: instructions' } })
  }, async ({ baseUrl }) => {
    const error = await captureError(() => synthesizeSpeech({
      baseUrl, apiKey: SECRET, input: 'hi', instructions: '元气俏皮', model: 'tts-1',
    }))
    assert.equal(error.code, 'PROVIDER_ERROR')
    assert.match(error.message, /不支持.*instructions/)
    assert.match(error.message, /gpt-4o-mini-tts/)
  })
})

test('synthesizeSpeech validates input, maps errors, and redacts the API key', async () => {
  let fetchCalls = 0
  const invalidError = await captureError(() => synthesizeSpeech({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    input: '   ',
    fetchImpl: async () => {
      fetchCalls++
      throw new Error('must not be called')
    },
  }))
  assert.equal(invalidError.code, 'INVALID_VIDEO_PARAMS')
  assert.equal(fetchCalls, 0)

  await withServer((req, res) => {
    sendJson(res, 404, { error: { message: `model missing for key ${SECRET}` } })
  }, async ({ baseUrl }) => {
    const error = await captureError(() => synthesizeSpeech({ baseUrl, apiKey: SECRET, input: 'hello' }))
    assert.equal(error.code, 'PROVIDER_NOT_FOUND')
    assert.match(error.message, /HTTP 404/)
    assert.ok(error.message.includes('[redacted]'))
    assert.ok(!error.message.includes(SECRET))
  })

  await withServer((req, res) => {
    sendJson(res, 401, { error: { message: 'bad key' } })
  }, async ({ baseUrl }) => {
    const error = await captureError(() => synthesizeSpeech({ baseUrl, apiKey: SECRET, input: 'hello' }))
    assert.equal(error.code, 'PROVIDER_AUTH')
    assert.equal(error.status, 502)
  })

  await withServer((req, res) => {
    sendJson(res, 200, { error: { message: `tts failed ${SECRET}` } })
  }, async ({ baseUrl }) => {
    const error = await captureError(() => synthesizeSpeech({ baseUrl, apiKey: SECRET, input: 'hello' }))
    assert.equal(error.code, 'PROVIDER_ERROR')
    assert.match(error.message, /tts failed/)
    assert.ok(error.message.includes('[redacted]'))
    assert.ok(!error.message.includes(SECRET))
  })

  const netError = await captureError(() => synthesizeSpeech({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    input: 'hello',
    fetchImpl: async () => {
      throw new Error(`ECONNREFUSED key=${SECRET}`)
    },
  }))
  assert.equal(netError.code, 'PROVIDER_NETWORK')
  assert.ok(netError.message.includes('[redacted]'))
  assert.ok(!netError.message.includes(SECRET))
})

test('an explicitly forbidden or invalid key is never echoed by any error path', async () => {
  const errors = []
  errors.push(await captureError(() => createVideoTask({
    baseUrl: 'https://api.example.com',
    apiKey: SECRET,
    payload: { prompt: 'x' },
    fetchImpl: async () => {
      throw new Error(SECRET)
    },
  })))
  for (const status of [400, 403, 429, 500]) {
    await withServer((req, res) => {
      sendJson(res, status, { error: { message: `echo ${SECRET}` } })
    }, async ({ baseUrl }) => {
      errors.push(await captureError(() => getVideoTask({
        baseUrl, apiKey: SECRET, taskId: 't', retryDelays: [], sleep: async () => {},
      })))
      errors.push(await captureError(() => synthesizeSpeech({ baseUrl, apiKey: SECRET, input: 'hello' })))
    })
  }
  for (const error of errors) {
    assert.ok(error instanceof ImageError)
    assert.ok(!String(error.message).includes(SECRET), error.message)
  }
})
