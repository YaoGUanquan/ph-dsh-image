import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

test('bundle manifest and runtime exports are complete', async () => {
  const pkg = JSON.parse(await fs.readFile(join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'ph-dsh-image')
  assert.equal(pkg.type, 'module')
  assert.deepEqual(pkg.exports['.'], './index.js')
  assert.deepEqual(pkg.exports['./client'], './client.js')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.match(pkg.engines.dsh, /^>=0\.3\.0-rc\.1/)
  assert.equal(pkg.engines.dsh.includes('<'), false)
  assert.equal(pkg.scripts.install, undefined)
  assert.equal(pkg.scripts.postinstall, undefined)
  for (const file of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json', 'docs/DETAIL.md', 'docs/VIDEO.md', 'docs/OPEN-SOURCE.md', 'README.md', 'README.zh.md']) {
    await fs.access(join(root, file))
  }
  assert.ok(pkg.dependencies['@ffmpeg-installer/ffmpeg'])
  assert.ok(pkg.dependencies['@ffprobe-installer/ffprobe'])
})

test('runtime code does not import DSH internal packages', async () => {
  const files = ['index.js', 'client.js', 'src/host/service.js', 'src/host/provider.js', 'src/host/routes.js', 'src/host/tools.js', 'src/host/video-tools.js', 'src/host/video-service.js', 'src/host/video-script.js', 'src/host/video-vfx.js', 'src/host/video-provider.js', 'src/host/media.js', 'src/host/update.js', 'src/host/storage.js', 'src/host/settings.js', 'src/host/util.js']
  for (const file of files) {
    const text = await fs.readFile(join(root, file), 'utf8')
    assert.equal(/from\s+['"]@deepseek-ai\//.test(text), false, file + ' imports a DSH internal package')
    assert.equal(/require\(\s*['"]@deepseek-ai\//.test(text), false, file + ' requires a DSH internal package')
  }
})

test('locale metadata points at an existing detail document', async () => {
  for (const locale of ['en', 'zh']) {
    const meta = JSON.parse(await fs.readFile(join(root, 'locale', locale + '.json'), 'utf8'))
    assert.ok(meta.meta.title)
    assert.ok(meta.meta.description)
    assert.equal(meta.meta.detail, 'docs/DETAIL.md')
    await fs.access(join(root, meta.meta.detail))
  }
})
