import test from 'node:test'
import assert from 'node:assert/strict'
import { compareSemver, inspectImage, slugifyPrompt, outputFilename, validateImage } from '../src/host/util.js'
import { makePng } from './helpers.js'

test('image inspection accepts real PNG and rejects SVG and garbage', () => {
  const png = makePng(33, 17)
  assert.deepEqual(inspectImage(png), { mime: 'image/png', ext: 'png', width: 33, height: 17 })
  assert.throws(() => validateImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), /只支持真实的 PNG/)
  assert.throws(() => validateImage(Buffer.from('not an image')), /只支持真实的 PNG/)
})

test('output filenames are safe, new, and readable', () => {
  const name = outputFilename({
    createdAt: '2026-12-18T02:03:04.000Z',
    kind: 'edited',
    prompt: 'a <bright> red: logo / remove??',
    id: 'img-abc123def',
    ext: 'png',
  })
  assert.match(name, /^20261218-\d{6}-edit-a-bright-red-logo-remove-[a-z0-9]+\.png$/)
  assert.equal(name.includes('/'), false)
  assert.equal(name.includes('<'), false)
  assert.equal(slugifyPrompt('把背景换成海边'), '把背景换成海边')
})

test('semver comparison handles prereleases', () => {
  assert.equal(compareSemver('0.3.0-rc.1', '0.3.0'), -1)
  assert.equal(compareSemver('0.3.0', '0.3.0-rc.1'), 1)
  assert.equal(compareSemver('0.4.0', '0.3.9'), 1)
  assert.equal(compareSemver('0.3.0-rc.2', '0.3.0-rc.1'), 1)
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0)
})
