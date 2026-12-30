import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { auditClips } from '../src/host/clip-audit.js'
import { runFfmpeg } from '../src/host/media.js'

test('clip audit: validates boundaries and cancellation', async () => {
  assert.deepEqual((await auditClips([])).cuts, [])
  await assert.rejects(auditClips(Array(121)), RangeError)
  await assert.rejects(auditClips([{ path: 'https://example.org', duration: 1 }, {}]), TypeError)
  await assert.rejects(auditClips([], { signal: AbortSignal.abort() }), { name: 'AbortError' })
})

test('clip audit: real trim, short clip, duplicate and endpoint differences', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ph-audit-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'two colors.mp4')
  await runFfmpeg(['-nostdin', '-f', 'lavfi', '-i', 'color=black:s=64x36:r=25:d=1',
    '-f', 'lavfi', '-i', 'color=white:s=64x36:r=25:d=1', '-filter_complex', 'concat=n=2:v=1:a=0', '-c:v', 'libx264', path])
  const clips = [0, 1, 0].map(start => ({ path, start, duration: 0.2 }))
  clips.push({ path, start: 0.5, duration: 1 })
  const js = await auditClips(clips, { forceJs: true })
  assert.equal(js.engine, 'js')
  assert.deepEqual(js.duplicates, [[0, 2, 0]])
  assert.ok(js.cuts[0] > 200 && js.cuts[1] > 200 && js.cuts[2] === 0)
  const auto = await auditClips(clips)
  if (process.env.PH_REQUIRE_NATIVE_AUDIT === '1') assert.equal(auto.engine, 'rust')
  assert.deepEqual(auto.cuts, js.cuts)
  assert.deepEqual(auto.duplicates, js.duplicates)
})
