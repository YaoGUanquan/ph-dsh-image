import { execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const pkg = JSON.parse(await fs.readFile(join(root, 'package.json'), 'utf8'))
const commit = (process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' })).trim()
if (!/^[0-9a-f]{40}$/i.test(commit)) throw new Error('git did not return a full commit hash')

const testedDsh = (process.env.DSH_TESTED_VERSIONS || '0.3.0-rc.1')
  .split(',')
  .map(value => value.trim())
  .filter(Boolean)
const minDsh = process.env.DSH_MIN_VERSION || '0.3.0-rc.1'
const notesPath = process.env.RELEASE_NOTES_FILE
const notes = notesPath ? await fs.readFile(notesPath, 'utf8') : (process.env.RELEASE_NOTES || '')

const manifest = {
  version: pkg.version,
  commit,
  minDsh,
  testedDsh,
  notes,
  publishedAt: new Date().toISOString(),
}

const out = join(root, 'dist', 'latest.json')
await fs.mkdir(dirname(out), { recursive: true })
await fs.writeFile(out, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log(out)
