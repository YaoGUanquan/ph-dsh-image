import { execFileSync } from 'node:child_process'
import { mkdir, copyFile, chmod } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const cwd = fileURLToPath(new URL('../native/clip-audit/', import.meta.url))
const target = join(cwd, 'target')
const dest = fileURLToPath(new URL(`../bin/${process.platform}-${process.arch}/`, import.meta.url))
const name = process.platform === 'win32' ? 'ph-clip-audit.exe' : 'ph-clip-audit'
const opts = { cwd, stdio: 'inherit' }
for (const args of [['test'], ['build', '--release']]) {
  execFileSync('cargo', [...args, '--offline', '--locked', '--target-dir', target], opts)
}
await mkdir(dest, { recursive: true })
await copyFile(join(target, 'release', name), join(dest, name))
await chmod(join(dest, name), 0o755)
execFileSync(process.execPath, ['--test', fileURLToPath(new URL('../test/clip-audit.test.js', import.meta.url))], {
  stdio: 'inherit', env: { ...process.env, PH_REQUIRE_NATIVE_AUDIT: '1' },
})
