import { promises as fs } from 'node:fs'
import { compareSemver, ImageError, parseSemver } from './util.js'
import { readJson, writeJsonAtomic } from './storage.js'

export const REPOSITORY = 'YaoGUanquan/ph-dsh-image'
const RELEASE_LATEST = `https://api.github.com/repos/${REPOSITORY}/releases/latest`
const RELEASE_MANIFEST = `https://github.com/${REPOSITORY}/releases/latest/download/latest.json`
const PACKAGE_NAME = 'ph-dsh-image'

async function getJson(url, signal) {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ph-dsh-image/' + '0.1.0',
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
    },
    signal,
    redirect: 'follow',
  })
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`)
    error.status = response.status
    throw error
  }
  return await response.json()
}

function cacheBust(url) {
  return `${url}${url.includes('?') ? '&' : '?'}_=${Date.now()}`
}

function describeFetchError(error) {
  if (!error) return '未知错误'
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return '请求 GitHub 超时，请检查网络或代理后重试'
  if (error.status) return `GitHub 返回 HTTP ${error.status}`
  const cause = error.cause && typeof error.cause === 'object' ? error.cause : null
  const code = cause?.code || cause?.errno || ''
  const detail = (cause && typeof cause.message === 'string' ? cause.message : '') || error.message || String(error)
  return `无法连接 GitHub：${detail}${code && !detail.includes(code) ? ` (${code})` : ''}`
}

function releasePageUrl(version) {
  return `https://github.com/${REPOSITORY}/releases/tag/v${String(version || '').replace(/^v/i, '')}`
}

async function fetchLatestManifest() {
  const errors = []
  // Public release assets are not subject to the unauthenticated API rate limit
  // and work on networks where api.github.com is slow or blocked.
  try {
    const raw = await getJson(cacheBust(RELEASE_MANIFEST), AbortSignal.timeout(20000))
    const manifest = validateManifest(raw)
    return { manifest, pageUrl: releasePageUrl(manifest.version) }
  } catch (error) {
    errors.push(error)
  }
  try {
    const release = await getJson(RELEASE_LATEST, AbortSignal.timeout(20000))
    const asset = Array.isArray(release.assets) ? release.assets.find(item => item && item.name === 'latest.json') : null
    if (!asset?.browser_download_url) {
      const error = new Error('最新发布中没有 latest.json 清单')
      error.code = 'MANIFEST_MISSING'
      throw error
    }
    const raw = await getJson(cacheBust(asset.browser_download_url), AbortSignal.timeout(20000))
    const manifest = validateManifest(raw)
    return {
      manifest,
      pageUrl: typeof release.html_url === 'string' ? release.html_url : releasePageUrl(manifest.version),
    }
  } catch (error) {
    errors.push(error)
  }
  return { errors }
}

function validateManifest(raw) {
  if (!raw || typeof raw !== 'object') throw new ImageError('INVALID_RELEASE', '发布清单格式不正确')
  if (!parseSemver(raw.version)) throw new ImageError('INVALID_RELEASE', '发布清单中的版本号无效')
  if (typeof raw.commit !== 'string' || !/^[0-9a-f]{40}$/i.test(raw.commit)) {
    throw new ImageError('INVALID_RELEASE', '发布清单中的提交哈希无效')
  }
  const testedDsh = Array.isArray(raw.testedDsh) ? raw.testedDsh.filter(item => typeof item === 'string') : []
  return {
    version: raw.version,
    commit: raw.commit.toLowerCase(),
    minDsh: typeof raw.minDsh === 'string' ? raw.minDsh : '',
    testedDsh,
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 8000) : '',
    publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : '',
  }
}

export class UpdateManager {
  constructor(ctx, options) {
    this.ctx = ctx
    this.paths = options.paths
    this.currentVersion = options.currentVersion
    this.dshVersion = options.dshVersion || ''
    this.lastCheck = null
    this.writer = options.writer
  }

  async init() {
    try {
      const state = await this.readState()
      if (!state || typeof state !== 'object') return
      await this.reconcileState(state)
    } catch {}
  }

  manager() {
    try {
      return this.ctx.get('pluginManager') || null
    } catch {
      return null
    }
  }

  async lastState() {
    const state = await this.readState()
    return await this.reconcileState(state)
  }

  async readState() {
    try {
      return await readJson(this.paths.update, null)
    } catch {
      return null
    }
  }

  // 用 DSH 插件管理器记录的已安装版本校正“上次更新状态”：
  // 只要目标版本其实已经安装到位（例如在外部安装、或上次失败只是因为插件管理器提示已安装），
  // 就把残留的 failed/pending 记录改成 applied，避免界面一直显示自相矛盾的失败提示。
  async reconcileState(state) {
    const current = state === undefined ? await this.readState() : state
    if (!current || typeof current !== 'object') return current
    if (current.status !== 'failed' && current.status !== 'pending') return current
    const target = typeof current.targetVersion === 'string' ? current.targetVersion : ''
    if (!parseSemver(target)) return current
    let installedVersion
    try {
      installedVersion = await this.installedVersion()
    } catch {
      return current
    }
    if (compareSemver(target, installedVersion) > 0) return current
    const next = {
      ...current,
      status: 'applied',
      finishedAt: current.finishedAt || new Date().toISOString(),
      result: {
        ...(current.result && typeof current.result === 'object' ? current.result : {}),
        application: 'applied',
        message: `目标版本 ${target} 已安装（当前 ${installedVersion}），无需重复更新。`,
      },
    }
    await writeJsonAtomic(this.paths.update, next).catch(() => {})
    return next
  }

  async installedVersion() {
    const state = await this.installed()
    if (state && state.installed && typeof state.version === 'string' && parseSemver(state.version)) return state.version
    return this.currentVersion
  }

  async installed() {
    const manager = this.manager()
    if (!manager) return { installed: false, mode: null, canUpdate: false, reason: '当前 DSH 没有提供插件管理器' }
    try {
      const bundles = await manager.listBundles()
      const info = Array.isArray(bundles) ? bundles.find(bundle => bundle && bundle.name === PACKAGE_NAME) : null
      if (!info) return { installed: false, mode: null, canUpdate: false, reason: '当前配置中找不到 ph-dsh-image 安装记录' }
      return {
        installed: true,
        mode: info.update || null,
        source: info.source || '',
        version: info.version || this.currentVersion,
        canUpdate: Boolean(info.update),
        reason: info.update
          ? ''
          : '当前是通过本地目录或未固定提交的方式安装的，DSH 无法就地更新。请改为固定提交的 GitHub 安装后再使用一键升级。',
      }
    } catch (error) {
      return {
        installed: false,
        mode: null,
        canUpdate: false,
        reason: `读取安装状态失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async checkLatest() {
    const fetched = await fetchLatestManifest()
    if (!fetched.manifest) {
      const errors = fetched.errors || []
      if (errors.length && errors.every(error => error && error.status === 404)) {
        return { latest: null, message: '仓库还没有发布版本。当前可继续使用本地安装版本。' }
      }
      const last = errors[errors.length - 1]
      return { latest: null, message: `检查更新失败：${describeFetchError(last)}` }
    }
    const manifest = fetched.manifest
    const state = await this.installed()
    const installedVersion = state.installed && typeof state.version === 'string' && parseSemver(state.version)
      ? state.version
      : this.currentVersion
    const runningVersion = this.currentVersion
    const restartRequired = Boolean(state.installed && compareSemver(installedVersion, runningVersion) > 0)
    const dshKnown = Boolean(this.dshVersion && parseSemver(this.dshVersion))
    const dshTooOld = Boolean(dshKnown && manifest.minDsh && parseSemver(manifest.minDsh) && compareSemver(this.dshVersion, manifest.minDsh) < 0)
    // 用 DSH 插件管理器里实际已安装的版本判断是否可更新，而不是插件启动时加载的版本；
    // 否则外部安装/热更新后仍会显示“可升级”，并在真正升级时被插件管理器拒绝。
    const newer = compareSemver(manifest.version, installedVersion) > 0
    const verified = dshKnown && manifest.testedDsh.includes(this.dshVersion)
    let reason = ''
    if (!state.installed) reason = state.reason || '当前找不到安装记录'
    else if (!state.canUpdate) reason = state.reason
    else if (dshTooOld) reason = `这个版本要求 DSH ${manifest.minDsh} 或更新版本，当前为 ${this.dshVersion || '未知'}`
    else if (!newer) {
      reason = compareSemver(manifest.version, installedVersion) === 0
        ? '当前已是最新版本'
        : `当前已安装 ${installedVersion}，不低于最新发布 ${manifest.version}`
    }
    const latest = {
      ...manifest,
      newer,
      verified,
      warning: dshKnown && !verified ? `当前 DSH ${this.dshVersion} 不在此版本的已验证列表内；仍可尝试更新，插件会尽量降级缺失的可选功能。` : '',
      pageUrl: fetched.pageUrl || `https://github.com/${REPOSITORY}/releases`,
      installedVersion,
      runningVersion,
    }
    this.lastCheck = latest
    return {
      latest,
      installed: state,
      installedVersion,
      runningVersion,
      restartRequired,
      canUpdate: Boolean(state.installed && state.canUpdate && newer && !dshTooOld),
      reason,
      message: reason || (newer ? `发现新版本 ${manifest.version}` : '当前已是最新版本'),
    }
  }

  async check() {
    const result = await this.checkLatest()
    if (result.latest) {
      result.currentVersion = this.currentVersion
      result.installedVersion = result.installedVersion || this.currentVersion
      result.runningVersion = this.currentVersion
      result.restartRequired = Boolean(result.restartRequired)
      result.dshVersion = this.dshVersion
      result.repository = REPOSITORY
    }
    result.lastUpdate = await this.lastState()
    return result
  }

  async apply(input) {
    if (typeof input?.version !== 'string' || typeof input?.commit !== 'string') {
      throw new ImageError('INVALID_REQUEST', '缺少目标版本信息')
    }
    const checked = await this.checkLatest()
    if (!checked.latest) throw new ImageError('NO_RELEASE', checked.message || '没有可用发布')
    const latest = checked.latest
    if (latest.version !== input.version || latest.commit !== input.commit.toLowerCase()) {
      throw new ImageError('RELEASE_CHANGED', '发布信息与检查时不一致，请重新检查更新')
    }
    const installedVersion = checked.installedVersion || checked.installed?.version || this.currentVersion
    if (compareSemver(latest.version, installedVersion) <= 0) {
      // 目标版本已经安装：不把请求交给插件管理器（它只会报“不是更新版本”），直接记录为已完成。
      const already = {
        status: 'applied',
        fromVersion: this.currentVersion,
        targetVersion: latest.version,
        targetCommit: latest.commit,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        result: {
          application: 'applied',
          changed: false,
          warnings: [],
          message: `目标版本 ${latest.version} 已经安装（当前 ${installedVersion}），无需重复更新。`,
        },
      }
      await writeJsonAtomic(this.paths.update, already)
      return already
    }
    if (!checked.canUpdate) throw new ImageError('NOT_UPDATABLE', checked.reason || '当前无法通过 DSH 自动更新')
    const manager = this.manager()
    if (!manager) throw new ImageError('NO_PLUGIN_MANAGER', '当前 DSH 没有提供插件管理器')
    const intent = {
      status: 'pending',
      fromVersion: this.currentVersion,
      targetVersion: latest.version,
      targetCommit: latest.commit,
      startedAt: new Date().toISOString(),
      result: null,
    }
    await writeJsonAtomic(this.paths.update, intent)
    let result
    try {
      const mode = checked.installed?.mode
      if (mode === 'git') {
        result = await manager.updateBundle(PACKAGE_NAME, latest.version, {
          spec: `github:${REPOSITORY}#${latest.commit}`,
        })
      } else if (mode === 'registry') {
        result = await manager.updateBundle(PACKAGE_NAME, latest.version)
      } else {
        throw new ImageError('NOT_UPDATABLE', checked.installed?.reason || '当前安装方式不支持自动更新')
      }
    } catch (error) {
      const failureMessage = error instanceof Error ? error.message : String(error)
      if (/not a version newer than the installed/i.test(failureMessage)) {
        const nowInstalled = await this.installedVersion().catch(() => this.currentVersion)
        if (compareSemver(latest.version, nowInstalled) <= 0) {
          const applied = {
            ...intent,
            status: 'applied',
            finishedAt: new Date().toISOString(),
            result: {
              application: 'applied',
              changed: false,
              warnings: [],
              message: `目标版本 ${latest.version} 已经安装（当前 ${nowInstalled}），无需重复更新。`,
            },
          }
          await writeJsonAtomic(this.paths.update, applied).catch(() => {})
          return applied
        }
      }
      const failed = {
        ...intent,
        status: 'failed',
        finishedAt: new Date().toISOString(),
        result: { application: 'failed', message: failureMessage },
      }
      await writeJsonAtomic(this.paths.update, failed)
      throw error instanceof ImageError
        ? error
        : new ImageError('UPDATE_FAILED', `升级失败：${error instanceof Error ? error.message : String(error)}`)
    }
    const application = result?.result?.application
    const updated = {
      ...intent,
      status: application === 'applied' || application === 'restart-required' ? 'applied' : 'failed',
      finishedAt: new Date().toISOString(),
      result: {
        application: application || 'unknown',
        changed: result?.result?.changed,
        warnings: result?.result?.warnings || [],
        error: result?.result?.error || null,
        nextStep: result?.result?.nextStep || '',
        message: application === 'restart-required'
          ? '更新已安装，需要重启 DSH 后生效。'
          : application === 'applied'
            ? `已更新到 ${latest.version}。`
            : result?.result?.error?.diagnostic || result?.result?.error?.message || '升级未完成，请查看 DSH 插件页。',
      },
    }
    await writeJsonAtomic(this.paths.update, updated).catch(() => {})
    return updated
  }
}
