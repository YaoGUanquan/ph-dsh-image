import http from 'node:http'
import { makePng } from './helpers.js'

const port = Number(process.env.PH_MOCK_PORT || 48123)
const image = makePng(640, 480, [48, 132, 224, 255])
let generationCalls = 0
let editCalls = 0

const server = http.createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = Buffer.concat(chunks)
  const url = new URL(req.url, 'http://127.0.0.1')
  const json = (status, value) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  if (url.pathname === '/v1/models') {
    json(200, { data: [{ id: 'gpt-image-1' }, { id: 'gpt-image-1-mini' }] })
    return
  }
  if (url.pathname === '/v1/images/generations' && req.method === 'POST') {
    generationCalls++
    console.log('generation', generationCalls, body.slice(0, 180).toString('utf8'))
    json(200, { data: [{ b64_json: image.toString('base64') }] })
    return
  }
  if (url.pathname === '/v1/images/edits' && req.method === 'POST') {
    editCalls++
    const hasMask = body.toString('latin1').includes('name="mask"')
    console.log('edit', editCalls, 'mask=' + hasMask, 'bytes=' + body.length)
    json(200, { data: [{ b64_json: image.toString('base64') }] })
    return
  }
  json(404, { error: { message: 'mock route not found' } })
})

server.listen(port, '127.0.0.1', () => {
  console.log('mock new-api listening on http://127.0.0.1:' + port + '/v1')
})
