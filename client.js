window.__ModuleLoader__.load({
  id: 'ph-dsh-image',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo } = React

    const TAB_ID = 'ph-dsh-image/canvas'
    const TAB_KIND = 'ph-dsh-image-canvas'
    const SCHEMA_HINT = 'ph-dsh-image'
    let pickDirectory = null

    const CSS = `
.phimg-settings{box-sizing:border-box;width:100%;max-width:760px;margin:0 auto;padding:8px 4px 40px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.55}
.phimg-settings *,.phimg-canvas *{box-sizing:border-box}
.phimg-settings h2,.phimg-canvas h2{font-size:18px;line-height:1.35;margin:0 0 4px;font-weight:600;color:var(--dsw-alias-label-primary)}
.phimg-settings h3{font-size:14px;margin:0 0 10px;font-weight:600;color:var(--dsw-alias-label-primary)}
.phimg-settings p{margin:0}
.phimg-muted{color:var(--dsw-alias-label-secondary);font-size:12px}
.phimg-card{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:10px;padding:16px;margin-top:14px}
.phimg-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.phimg-grid-3{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1fr);gap:12px}
.phimg-field{display:flex;flex-direction:column;gap:5px;min-width:0;margin-top:10px}
.phimg-field:first-child{margin-top:0}
.phimg-field>span{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.phimg-input,.phimg-select{width:100%;min-width:0;height:32px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:0 9px;font:inherit;outline:none}
.phimg-input:focus,.phimg-select:focus{border-color:var(--dsw-alias-brand-primary)}
.phimg-input::placeholder{color:var(--dsw-alias-label-secondary);opacity:.75}
.phimg-pick-row{display:flex;align-items:center;gap:6px;min-width:0}
.phimg-pick-row .phimg-input{flex:1;min-width:0}
.phimg-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:30px;padding:0 11px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.phimg-btn:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary)}
.phimg-btn:disabled{opacity:.45;cursor:not-allowed}
.phimg-btn-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}
.phimg-btn-danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.phimg-btn-ghost{background:transparent;border-color:transparent;padding:0 7px}
.phimg-btn-sm{height:25px;padding:0 8px;font-size:11px}
.phimg-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:14px}
.phimg-banner{margin-top:12px;padding:9px 11px;border-radius:7px;font-size:12px;white-space:pre-wrap;word-break:break-word;border:1px solid transparent}
.phimg-banner.ok{color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1)}
.phimg-banner.error{color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-state-error-primary)}
.phimg-banner.warn{color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1)}
.phimg-meta{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:5px 12px;font-size:12px;margin:0}
.phimg-meta dt{color:var(--dsw-alias-label-secondary)}
.phimg-meta dd{margin:0;word-break:break-word}
.phimg-notes{white-space:pre-wrap;font-size:12px;background:var(--dsw-alias-bg-layer-2);border-radius:6px;padding:10px;margin-top:10px;max-height:240px;overflow:auto}
.phimg-link{color:var(--dsw-alias-brand-primary);text-decoration:none;font-size:12px}
.phimg-link:hover{text-decoration:underline}
.phimg-canvas{display:flex;flex-direction:column;height:100%;min-height:360px;min-width:0;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);overflow:hidden;font-size:12px}
.phimg-canvas-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.phimg-canvas-title{font-size:13px;font-weight:600;display:flex;align-items:center;gap:6px;min-width:0}
.phimg-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:7px 9px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.phimg-tool{height:27px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer}
.phimg-tool.active{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.phimg-tool:disabled{opacity:.4;cursor:not-allowed}
.phimg-viewport{position:relative;flex:1;min-height:220px;overflow:hidden;background:var(--dsw-alias-bg-base);touch-action:none;cursor:grab;background-image:radial-gradient(var(--dsw-alias-border-l1) 1px,transparent 1px);background-size:22px 22px}
.phimg-viewport.drawing{cursor:crosshair}
.phimg-world{position:absolute;left:0;top:0;transform-origin:0 0}
.phimg-node{position:absolute;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);box-shadow:0 3px 14px rgba(0,0,0,.12);user-select:none;cursor:grab}
.phimg-node.selected{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary),0 4px 18px rgba(0,0,0,.16)}
.phimg-node-image{display:block;width:100%;height:auto;border-radius:7px 7px 0 0;pointer-events:none;background:var(--dsw-alias-bg-layer-2)}
.phimg-node-foot{height:26px;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 7px;font-size:10px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;border-top:1px solid var(--dsw-alias-border-l1)}
.phimg-node-foot span{overflow:hidden;text-overflow:ellipsis}
.phimg-overlay{position:absolute;left:0;top:0;width:100%;height:auto;pointer-events:none}
.phimg-overlay.drawing{pointer-events:auto;cursor:crosshair}
.phimg-edges{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none}
.phimg-bottom{flex:none;border-top:1px solid var(--dsw-alias-border-l1);padding:8px 9px 10px;display:flex;flex-direction:column;gap:7px;max-height:48%;overflow:auto;background:var(--dsw-alias-bg-base)}
.phimg-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.phimg-row>.phimg-input{flex:1;min-width:120px;height:30px}
.phimg-select.compact{height:30px;width:auto;flex:none;max-width:150px}
.phimg-status{font-size:11px;min-height:16px;color:var(--dsw-alias-label-secondary);word-break:break-word;white-space:pre-wrap}
.phimg-status.error{color:var(--dsw-alias-state-error-primary)}
.phimg-status.ok{color:var(--dsw-alias-state-success-primary)}
.phimg-status.warn{color:var(--dsw-alias-state-warn-primary)}
.phimg-safe{color:var(--dsw-alias-label-secondary);font-size:11px}
.phimg-ann-item{display:flex;align-items:center;gap:6px;margin-top:5px}
.phimg-ann-index{flex:none;width:17px;height:17px;border-radius:50%;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font-size:10px;display:flex;align-items:center;justify-content:center}
.phimg-ann-item .phimg-input{height:27px;font-size:11px}
.phimg-details{border-top:1px solid var(--dsw-alias-border-l1);padding:6px 9px;flex:none;background:var(--dsw-alias-bg-layer-1)}
.phimg-details summary{cursor:pointer;font-size:11px;color:var(--dsw-alias-label-secondary);user-select:none}
.phimg-details-body{padding-top:6px;display:flex;gap:6px;flex-wrap:wrap}
.phimg-details-body .phimg-input{flex:1;min-width:140px;height:29px}
.phimg-empty{position:absolute;left:0;right:0;top:40%;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px;padding:0 24px;line-height:1.6;pointer-events:none}
.phimg-fallback{margin:12px;padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;color:var(--dsw-alias-label-primary);font-size:12px;background:var(--dsw-alias-bg-layer-1)}
@media (max-width:640px){.phimg-grid,.phimg-grid-3{grid-template-columns:minmax(0,1fr)}}
`

    async function api(method, body) {
      let response
      try {
        response = await fetch('/ph-image/api/' + method, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body || {}),
          credentials: 'same-origin',
        })
      } catch (error) {
        throw new Error('无法连接 DSH 图片插件服务：' + (error && error.message ? error.message : String(error)))
      }
      let payload = null
      try {
        payload = await response.json()
      } catch {
        throw new Error('图片插件服务返回了无法解析的响应（HTTP ' + response.status + '）')
      }
      if (!response.ok || !payload || payload.ok !== true) {
        const message = payload && payload.error && payload.error.message
          ? payload.error.message
          : '请求失败（HTTP ' + response.status + '）'
        const error = new Error(message)
        error.code = payload && payload.error ? payload.error.code : 'HTTP_' + response.status
        throw error
      }
      return payload.value
    }

    function messageOf(error) {
      return error && error.message ? error.message : String(error)
    }

    function Field(props) {
      return h('div', { className: 'phimg-field' },
        h('span', null, props.label),
        props.children,
        props.hint ? h('span', { className: 'phimg-muted' }, props.hint) : null,
      )
    }

    function Banner(props) {
      if (!props.text) return null
      return h('div', { className: 'phimg-banner ' + (props.kind || 'warn'), role: props.kind === 'error' ? 'alert' : 'status' }, props.text)
    }

    function formFrom(view) {
      return {
        baseUrl: view.baseUrl || '',
        generateModel: view.generateModel || '',
        editModel: view.editModel || '',
        outputDir: view.outputDir || '',
        defaultSize: view.defaultSize || 'auto',
        defaultQuality: view.defaultQuality || 'auto',
        defaultCount: view.defaultCount || 1,
        apiKey: '',
      }
    }

    function SettingsPage() {
      const [loaded, setLoaded] = useState(false)
      const [view, setView] = useState(null)
      const [form, setForm] = useState(null)
      const [models, setModels] = useState([])
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const [error, setError] = useState('')
      const [update, setUpdate] = useState(null)
      const [updateChecked, setUpdateChecked] = useState(false)
      const [lastUpdate, setLastUpdate] = useState(null)
      const [confirmClear, setConfirmClear] = useState(false)
      const [saveStatus, setSaveStatus] = useState({ state: 'idle', message: '' })
      const formRef = useRef(null)
      const lastAutoSavedRef = useRef('')
      const saveChainRef = useRef(Promise.resolve())

      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const value = await api('status')
            if (cancelled) return
            const initialForm = formFrom(value.settings)
            formRef.current = initialForm
            lastAutoSavedRef.current = autoSignature(initialForm)
            setView(value.settings)
            setForm(initialForm)
            setLastUpdate(value.update || null)
            setLoaded(true)
            if (value.settings.baseUrl && value.settings.keyConfigured) {
              api('settings.test', { baseUrl: value.settings.baseUrl }).then(testResult => {
                if (!cancelled && testResult && Array.isArray(testResult.models)) setModels(testResult.models)
              }).catch(() => {})
            }
          } catch (loadError) {
            if (!cancelled) setError(messageOf(loadError))
          } finally {
            if (!cancelled) setLoaded(true)
          }
        })()
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        if (!loaded || !form) return undefined
        const signature = autoSignature(form)
        if (signature === lastAutoSavedRef.current) return undefined
        if (!draftValid(form) || needsFreshKey(form)) return undefined
        const timer = setTimeout(() => {
          const current = formRef.current
          if (!current || !draftValid(current) || needsFreshKey(current)) return
          if (autoSignature(current) === lastAutoSavedRef.current) return
          persistSnapshot(current, { clearKey: false }).catch(() => {})
        }, 800)
        return () => clearTimeout(timer)
      }, [form, loaded, view && view.baseUrl, view && view.keyConfigured])

      function applyForm(updater) {
        setForm(current => {
          const next = typeof updater === 'function' ? updater(current) : updater
          formRef.current = next
          return next
        })
      }

      function autoSignature(value) {
        if (!value) return ''
        return JSON.stringify({
          baseUrl: String(value.baseUrl || '').trim(),
          generateModel: String(value.generateModel || '').trim(),
          editModel: String(value.editModel || '').trim(),
          defaultSize: value.defaultSize,
          defaultQuality: value.defaultQuality,
          defaultCount: String(value.defaultCount),
        })
      }

      function originOf(value) {
        try {
          const url = new URL(String(value || '').trim())
          return url.origin.toLowerCase()
        } catch {
          return ''
        }
      }

      function draftValid(value) {
        if (!value) return false
        const base = String(value.baseUrl || '').trim()
        if (!base) return false
        let url
        try {
          url = new URL(base)
        } catch {
          return false
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
        if (url.username || url.password || url.search || url.hash) return false
        if (!String(value.generateModel || '').trim()) return false
        if (!String(value.outputDir || '').trim()) return false
        return true
      }

      function needsFreshKey(value) {
        if (!value || !view || !view.keyConfigured) return false
        if (String(value.apiKey || '').trim()) return false
        const nextOrigin = originOf(value.baseUrl)
        const savedOrigin = originOf(view.baseUrl)
        return Boolean(nextOrigin && savedOrigin && nextOrigin !== savedOrigin)
      }

      function persistSnapshot(snapshot, options = {}) {
        const source = snapshot || formRef.current
        const typedKey = String(source.apiKey || '').trim()
        const payload = {
          baseUrl: String(source.baseUrl || '').trim(),
          generateModel: String(source.generateModel || '').trim(),
          editModel: String(source.editModel || '').trim(),
          outputDir: String(source.outputDir || '').trim(),
          defaultSize: source.defaultSize,
          defaultQuality: source.defaultQuality,
          defaultCount: Number(source.defaultCount) || 1,
        }
        if (typedKey) payload.apiKey = typedKey
        const run = saveChainRef.current.then(async () => {
          setSaveStatus({ state: 'saving', message: '' })
          const value = await api('settings.save', payload)
          setView(value)
          setConfirmClear(false)
          if (typedKey) {
            applyForm(current => {
              let next = current
              if (options.clearKey === true && String(current.apiKey || '').trim() === typedKey) {
                next = { ...next, apiKey: '' }
              }
              if (next.keyOriginMismatch) next = { ...next, keyOriginMismatch: false, keyConfigured: true }
              return next
            })
          } else if (formRef.current && formRef.current.keyOriginMismatch) {
            applyForm(current => ({ ...current, keyOriginMismatch: false }))
          }
          lastAutoSavedRef.current = autoSignature(source)
          setSaveStatus({ state: 'saved', message: '' })
          return value
        })
        const tracked = run.catch(saveError => {
          setSaveStatus({ state: 'error', message: messageOf(saveError) })
          throw saveError
        })
        saveChainRef.current = tracked.catch(() => {})
        return tracked
      }

      function flushAutoSaveOnBlur() {
        const current = formRef.current
        if (!current || !draftValid(current) || needsFreshKey(current)) return
        if (autoSignature(current) === lastAutoSavedRef.current) return
        persistSnapshot(current, { clearKey: false }).catch(() => {})
      }

      function saveApiKeyOnBlur() {
        const current = formRef.current
        if (!current) return
        if (!String(current.apiKey || '').trim()) return
        if (!draftValid(current)) return
        persistSnapshot(current, { clearKey: true }).catch(() => {})
      }

      function saveOutputDirOnBlur() {
        const current = formRef.current
        if (!current || !draftValid(current) || needsFreshKey(current)) return
        persistSnapshot(current, { clearKey: false }).catch(() => {})
      }

      function setField(key) {
        return event => {
          const value = event && event.target ? event.target.value : event
          applyForm(current => ({ ...current, [key]: value }))
        }
      }

      async function run(label, fn) {
        setBusy(label)
        setError('')
        try {
          await fn()
        } catch (runError) {
          setError(messageOf(runError))
        } finally {
          setBusy('')
        }
      }

      async function save() {
        await run('save', async () => {
          setNotice(null)
          await persistSnapshot(formRef.current || form, { clearKey: true })
          setNotice({ kind: 'ok', text: '设置已保存。之后的请求会使用新的地址、模型和输出文件夹。' })
        })
      }

      async function testConnection() {
        await run('test', async () => {
          setNotice(null)
          const snapshot = formRef.current || form
          const payload = { baseUrl: snapshot.baseUrl }
          const typedKey = String(snapshot.apiKey || '').trim()
          if (typedKey) payload.apiKey = typedKey
          const value = await api('settings.test', payload)
          setModels(Array.isArray(value.models) ? value.models : [])
          let saveNote = ''
          let saveFailed = false
          if (draftValid(snapshot)) {
            try {
              await persistSnapshot(snapshot, { clearKey: true })
              saveNote = '\n连接信息已自动保存。'
            } catch (saveError) {
              saveFailed = true
              saveNote = '\n连接成功，但设置未保存：' + messageOf(saveError)
            }
          }
          setNotice({
            kind: saveFailed ? 'error' : 'ok',
            text: value.message + (value.warning ? '\n' + value.warning : '') + saveNote,
          })
        })
      }

      async function chooseOutputFolder() {
        if (!pickDirectory) {
          setError('当前 DSH 环境没有提供文件夹选择器，请直接在输入框填写路径。')
          return
        }
        setBusy('pick')
        setError('')
        try {
          const picked = await pickDirectory()
          if (typeof picked === 'string' && picked.trim()) {
            const next = { ...(formRef.current || form), outputDir: picked.trim() }
            applyForm(next)
            if (draftValid(next) && !needsFreshKey(next)) {
              await persistSnapshot(next, { clearKey: false })
            }
          }
        } catch (pickError) {
          setError('选择文件夹失败：' + messageOf(pickError))
        } finally {
          setBusy('')
        }
      }

      async function clearKey() {
        if (!confirmClear) {
          setConfirmClear(true)
          return
        }
        await run('clear', async () => {
          setNotice(null)
          const value = await api('settings.clearKey')
          setView(value)
          applyForm(current => ({ ...current, apiKey: '', keyConfigured: false, keyOriginMismatch: false }))
          setConfirmClear(false)
          setSaveStatus({ state: 'idle', message: '' })
          setNotice({ kind: 'ok', text: '已清除保存的 API Key。' })
        })
      }

      async function checkUpdate() {
        await run('check', async () => {
          setNotice(null)
          const value = await api('update.check')
          setUpdate(value)
          setUpdateChecked(true)
        })
      }

      async function applyUpdate() {
        if (!update || !update.canUpdate || !update.latest) return
        const version = update.latest.version
        const commit = update.latest.commit
        setBusy('upgrade')
        setError('')
        try {
          const result = await api('update.apply', { version, commit })
          setLastUpdate(result)
          setNotice({ kind: 'ok', text: (result.result && result.result.message) || '升级已提交。' })
        } catch (upgradeError) {
          setError(messageOf(upgradeError) + '\n升级过程中插件可能已被卸载重载；如果界面没有刷新，请重新打开设置查看版本。')
          try {
            const value = await api('update.state')
            if (value) setLastUpdate(value)
          } catch {}
        } finally {
          setBusy('')
        }
      }

      if (!loaded) {
        return h('div', { className: 'phimg-settings' }, h('style', null, CSS), h('p', { className: 'phimg-muted' }, '正在读取图片设置…'))
      }
      if (!form || !view) {
        return h('div', { className: 'phimg-settings' }, h('style', null, CSS),
          h('h2', null, '图片'),
          h(Banner, { kind: 'error', text: error || '图片设置无法加载。' }),
        )
      }

      const hasStoredKey = Boolean(view.keyConfigured)
      const latest = update && update.latest ? update.latest : null

      function modelField(field, label, hint, placeholder) {
        const value = form[field] || ''
        const inList = models.includes(value)
        return h(Field, { label, hint },
          h('input', {
            className: 'phimg-input',
            value,
            onChange: setField(field),
            onBlur: flushAutoSaveOnBlur,
            placeholder,
            spellCheck: false,
          }),
          models.length
            ? h('select', {
              className: 'phimg-select',
              style: { marginTop: '6px' },
              value: inList ? value : '',
              'aria-label': label + '：从已读取的模型中选择',
              onChange: event => {
                if (event.target.value) applyForm(current => ({ ...current, [field]: event.target.value }))
              },
              onBlur: flushAutoSaveOnBlur,
            },
              inList ? null : h('option', { value: '' }, '从已读取的模型中选择…'),
              models.map(id => h('option', { key: id, value: id }, id)),
            )
            : null,
        )
      }

      return h('div', { className: 'phimg-settings' },
        h('style', null, CSS),
        h('div', null,
          h('h2', null, '图片'),
          h('p', { className: 'phimg-muted' }, '连接你自己的 new-api 图片服务。生成结果保存到下面的文件夹，也可以在对话和右侧“图片画布”中修改已有图片。'),
        ),
        h(Banner, { kind: 'error', text: error }),
        h(Banner, { kind: notice && notice.kind === 'error' ? 'error' : 'ok', text: notice ? notice.text : '' }),

        h('section', { className: 'phimg-card' },
          h('h3', null, 'new-api 服务'),
          h(Field, { label: '服务地址', hint: '填写到版本前缀为止，例如 https://your-new-api.example.com/v1。插件只拼接 models、images/generations 和 images/edits。' },
            h('input', { className: 'phimg-input', type: 'url', value: form.baseUrl, onChange: setField('baseUrl'), onBlur: flushAutoSaveOnBlur, placeholder: 'https://your-new-api.example.com/v1', spellCheck: false }),
          ),
          h(Field, { label: 'API Key', hint: hasStoredKey ? '已保存到 DSH 凭据服务；界面不会读回明文。留空表示保持不变。' : (form.keyOriginMismatch ? '服务地址主机已变化，需要重新输入该服务的 API Key。' : '仅保存在本机 DSH 凭据中，不会写入插件数据、日志或浏览器存储。') },
            h('input', { className: 'phimg-input', type: 'password', value: form.apiKey, onChange: setField('apiKey'), onBlur: saveApiKeyOnBlur, placeholder: hasStoredKey ? '已配置（留空保持不变）' : '粘贴 new-api 的 API Key', autoComplete: 'off', spellCheck: false }),
          ),
          h('div', { className: 'phimg-grid' },
            modelField('generateModel', '生成模型', models.length ? '可以直接输入，或从下方已读取的模型下拉选择。' : '可以直接输入，或先检测连接获取模型列表。', '例如 gpt-image-1'),
            modelField('editModel', '修改模型', '留空则沿用生成模型；可从下方下拉选择已读取的模型。', '例如 gpt-image-1'),
          ),
          h('div', { className: 'phimg-actions' },
            h('button', { className: 'phimg-btn', type: 'button', onClick: testConnection, disabled: Boolean(busy) }, busy === 'test' ? '检测中…' : '检测连接 / 获取模型'),
            hasStoredKey || form.keyOriginMismatch
              ? h('button', { className: 'phimg-btn phimg-btn-danger', type: 'button', onClick: clearKey, disabled: Boolean(busy) }, confirmClear ? '再次点击确认清除' : '清除已保存密钥')
              : null,
            models.length ? h('span', { className: 'phimg-muted' }, '已读取 ' + models.length + ' 个模型') : null,
          ),
        ),

        h('section', { className: 'phimg-card' },
          h('h3', null, '保存与默认参数'),
          h('div', { className: 'phimg-field' },
            h('span', null, '输出文件夹'),
            h('div', { className: 'phimg-pick-row' },
              h('input', { className: 'phimg-input', value: form.outputDir, onChange: setField('outputDir'), onBlur: saveOutputDirOnBlur, placeholder: '例如 D:\\Images 或 ~/Pictures/ph-dsh-image', spellCheck: false, 'aria-label': '输出文件夹' }),
              h('button', { className: 'phimg-btn', type: 'button', onClick: chooseOutputFolder, disabled: Boolean(busy) }, busy === 'pick' ? '选择中…' : '选择文件夹'),
            ),
            h('span', { className: 'phimg-muted' }, '生成和修改结果会自动复制到这里，每次新建文件，不覆盖旧图。插件内部仍保留一份原图用于历史和画布；文件夹不可写时结果不会丢失，可以稍后重新导出。'),
          ),
          h('div', { className: 'phimg-grid-3' },
            h(Field, { label: '默认尺寸' },
              h('select', { className: 'phimg-select', value: form.defaultSize, onChange: setField('defaultSize'), onBlur: flushAutoSaveOnBlur },
                (view.sizes || []).map(size => h('option', { key: size, value: size }, size)),
              ),
            ),
            h(Field, { label: '默认质量' },
              h('select', { className: 'phimg-select', value: form.defaultQuality, onChange: setField('defaultQuality'), onBlur: flushAutoSaveOnBlur },
                (view.qualities || []).map(quality => h('option', { key: quality, value: quality }, quality)),
              ),
            ),
            h(Field, { label: '默认数量' },
              h('select', { className: 'phimg-select', value: String(form.defaultCount), onChange: setField('defaultCount'), onBlur: flushAutoSaveOnBlur },
                [1, 2, 3, 4].map(count => h('option', { key: count, value: String(count) }, String(count))),
              ),
            ),
          ),
          view.warnings && view.warnings.length ? h(Banner, { kind: 'warn', text: view.warnings.join('\n') }) : null,
          h('div', { className: 'phimg-actions' },
            h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: save, disabled: Boolean(busy), onClickCapture: undefined }, busy === 'save' ? '保存中…' : '保存设置'),
            h('span', {
              className: 'phimg-muted',
              style: saveStatus.state === 'error' ? { color: 'var(--dsw-alias-state-error-primary)' } : undefined,
            }, saveStatus.state === 'saving'
              ? '正在保存…'
              : saveStatus.state === 'saved'
                ? '已保存；修改会自动生效'
                : saveStatus.state === 'error'
                  ? '保存失败：' + saveStatus.message
                  : '修改会自动保存；进行中的任务沿用开始时的地址、模型和文件夹。'),
          ),
        ),

        h('section', { className: 'phimg-card' },
          h('h3', null, '插件更新'),
          h('dl', { className: 'phimg-meta' },
            h('dt', null, '插件版本'), h('dd', null, view.pluginVersion || '未知'),
            h('dt', null, '当前 DSH'), h('dd', null, view.dshVersion || '未能识别'),
            h('dt', null, '安装方式'), h('dd', null, update && update.installed && update.installed.mode ? update.installed.mode : '检查后显示'),
          ),
          h('p', { className: 'phimg-muted', style: { marginTop: '8px' } }, '只更新这个插件，不更新 DSH。升级由 DSH 插件管理器执行；不会自动更新，也不会自动授予版本豁免或批准安装脚本。'),
          latest ? h('div', { style: { marginTop: '12px' } },
            h('dl', { className: 'phimg-meta' },
              h('dt', null, '最新版本'), h('dd', null, latest.version + (latest.newer ? '（可更新）' : '（已是最新）')),
              h('dt', null, '验证范围'), h('dd', null, latest.verified ? '当前 DSH 已验证' : (latest.testedDsh && latest.testedDsh.length ? '已验证 DSH：' + latest.testedDsh.join('、') : '发布未声明已验证 DSH 版本')),
              latest.minDsh ? h(React.Fragment, null, h('dt', null, '最低 DSH'), h('dd', null, latest.minDsh)) : null,
            ),
            latest.warning ? h(Banner, { kind: 'warn', text: latest.warning }) : null,
            latest.notes ? h('div', { className: 'phimg-notes' }, latest.notes) : null,
            latest.pageUrl ? h('div', { style: { marginTop: '8px' } }, h('a', { className: 'phimg-link', href: latest.pageUrl, target: '_blank', rel: 'noreferrer' }, '查看发布页面')) : null,
          ) : (updateChecked && update ? h(Banner, { kind: 'warn', text: update.message || '没有可用更新信息。' }) : null),
          update && update.reason && updateChecked ? h(Banner, { kind: 'warn', text: update.reason }) : null,
          lastUpdate ? h(Banner, {
            kind: lastUpdate.status === 'failed' ? 'error' : 'warn',
            text: '上次更新状态：' + lastUpdate.status + (lastUpdate.targetVersion ? ' → ' + lastUpdate.targetVersion : '') + (lastUpdate.result && lastUpdate.result.message ? '\n' + lastUpdate.result.message : ''),
          }) : null,
          h('div', { className: 'phimg-actions' },
            h('button', { className: 'phimg-btn', type: 'button', onClick: checkUpdate, disabled: Boolean(busy) }, busy === 'check' ? '检查中…' : '检查更新'),
            latest && latest.newer
              ? h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: applyUpdate, disabled: Boolean(busy) || !update.canUpdate }, busy === 'upgrade' ? '升级中…' : '升级到 ' + latest.version)
              : null,
          ),
        ),
      )
    }

    class SlotBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error) {
        try {
          console.error('[ph-dsh-image] UI error:', error)
        } catch {}
      }

      render() {
        if (this.state.error) {
          return h('div', { className: 'phimg-fallback', role: 'alert' },
            '图片插件界面出错：' + messageOf(this.state.error) + '。请刷新页面或在设置中查看插件状态。',
          )
        }
        return this.props.children
      }
    }

    function emptyBoard(sessionId) {
      return {
        schemaVersion: 1,
        sessionId,
        revision: 0,
        nodes: [],
        edges: [],
        selection: null,
        annotations: {},
        viewport: { x: 20, y: 20, scale: 1 },
        updatedAt: null,
      }
    }

    function isTerminal(job) {
      return Boolean(job && (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled'))
    }

    function randomId(prefix) {
      return prefix + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
    }

    function nodeImageHeight(node, asset) {
      if (!asset || !asset.width || !asset.height) return node.width * 0.75
      return node.width * (asset.height / asset.width)
    }

    function makeMaskDataUrl(asset, items) {
      if (!asset || !asset.width || !asset.height) throw new Error('找不到图片尺寸，无法生成蒙版')
      if (!items || !items.length) return null
      const canvas = document.createElement('canvas')
      canvas.width = asset.width
      canvas.height = asset.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('浏览器无法创建蒙版画布')
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = '#000000'
      ctx.strokeStyle = '#000000'
      for (const item of items) {
        const pts = (item.points || []).map(point => ({ x: point.x * canvas.width, y: point.y * canvas.height }))
        if (!pts.length) continue
        if (item.type === 'rect') {
          const a = pts[0]
          const b = pts[pts.length - 1]
          ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y))
        } else if (item.type === 'ellipse') {
          const a = pts[0]
          const b = pts[pts.length - 1]
          const cx = (a.x + b.x) / 2
          const cy = (a.y + b.y) / 2
          ctx.beginPath()
          ctx.ellipse(cx, cy, Math.abs(a.x - b.x) / 2, Math.abs(a.y - b.y) / 2, 0, 0, Math.PI * 2)
          ctx.fill()
        } else if (item.type === 'brush') {
          const lineWidth = Math.max(5, Math.round(Math.min(canvas.width, canvas.height) * 0.018))
          ctx.lineWidth = lineWidth
          ctx.lineCap = 'round'
          ctx.lineJoin = 'round'
          if (pts.length === 1) {
            ctx.beginPath()
            ctx.arc(pts[0].x, pts[0].y, lineWidth / 2, 0, Math.PI * 2)
            ctx.fill()
          } else {
            ctx.beginPath()
            ctx.moveTo(pts[0].x, pts[0].y)
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
            ctx.stroke()
          }
        }
      }
      try {
        return canvas.toDataURL('image/png')
      } catch (error) {
        throw new Error('无法导出蒙版：' + messageOf(error))
      }
    }

    function annotationShape(item, index, w, height, draft) {
      const pts = (item.points || []).map(point => ({ x: point.x * w, y: point.y * height }))
      if (!pts.length) return null
      const accent = 'var(--dsw-alias-brand-primary)'
      const key = item.id || 'draft-' + index
      if (item.type === 'brush') {
        if (pts.length === 1) {
          return h('circle', { key, cx: pts[0].x, cy: pts[0].y, r: Math.max(4, Math.min(w, height) * 0.018), fill: accent, opacity: 0.65 })
        }
        return h('polyline', {
          key,
          points: pts.map(point => point.x + ',' + point.y).join(' '),
          fill: 'none',
          stroke: accent,
          strokeWidth: Math.max(4, Math.min(w, height) * 0.018),
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          opacity: 0.65,
        })
      }
      const a = pts[0]
      const b = pts[pts.length - 1]
      if (item.type === 'ellipse') {
        return h('ellipse', {
          key,
          cx: (a.x + b.x) / 2,
          cy: (a.y + b.y) / 2,
          rx: Math.abs(a.x - b.x) / 2,
          ry: Math.abs(a.y - b.y) / 2,
          fill: accent,
          fillOpacity: 0.16,
          stroke: accent,
          strokeWidth: 2,
          strokeDasharray: draft ? '5 4' : undefined,
        })
      }
      return h('rect', {
        key,
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        width: Math.abs(a.x - b.x),
        height: Math.abs(a.y - b.y),
        fill: accent,
        fillOpacity: 0.16,
        stroke: accent,
        strokeWidth: 2,
        strokeDasharray: draft ? '5 4' : undefined,
      })
    }

    function CanvasTab(props) {
      const sessionId = props.sessionId
      const [board, setBoardState] = useState(() => emptyBoard(sessionId))
      const [assets, setAssets] = useState([])
      const [assetMap, setAssetMap] = useState({})
      const [tool, setTool] = useState('select')
      const [draft, setDraft] = useState(null)
      const [instruction, setInstruction] = useState('')
      const [useAnnotations, setUseAnnotations] = useState(true)
      const [job, setJob] = useState(null)
      const [pickAsset, setPickAsset] = useState('')
      const [notice, setNotice] = useState('')
      const [noticeKind, setNoticeKind] = useState('')
      const [configured, setConfigured] = useState(true)
      const [loading, setLoading] = useState(true)
      const [generatePrompt, setGeneratePrompt] = useState('')
      const [generating, setGenerating] = useState(false)
      const [editing, setEditing] = useState(false)

      const boardRef = useRef(board)
      const assetMapRef = useRef({})
      const viewportRef = useRef(null)
      const dirtyRef = useRef(false)
      const interactingRef = useRef(false)
      const focusedTextRef = useRef(false)
      const saveTimerRef = useRef(null)
      const saveInFlightRef = useRef(false)
      const annotationQueueRef = useRef(Promise.resolve())
      const annotationTextTimerRef = useRef(null)
      const dragRef = useRef(null)
      const draftRef = useRef(null)
      const saveFnRef = useRef(null)
      const inputRef = useRef(null)

      const selectedId = board.selection
      const selectedNode = selectedId ? board.nodes.find(node => node.assetId === selectedId) : null
      const selectedAsset = selectedId ? assetMap[selectedId] : null
      const selectedAnnotations = selectedId && board.annotations[selectedId] ? board.annotations[selectedId].items : []
      const hasAnnotations = selectedAnnotations.length > 0
      const viewport = board.viewport
      const tabVisible = true

      function adoptBoard(next) {
        boardRef.current = next
        setBoardState(next)
      }

      function updateAssetMapMap(nextAssets) {
        const map = {}
        for (const asset of nextAssets) map[asset.id] = asset
        assetMapRef.current = map
        setAssetMap(map)
      }

      async function persistBoard() {
        if (!dirtyRef.current) return
        if (saveInFlightRef.current) {
          scheduleSave(250)
          return
        }
        const snapshot = boardRef.current
        dirtyRef.current = false
        saveInFlightRef.current = true
        try {
          const result = await api('board.save', {
            sessionId,
            expectedRevision: snapshot.revision,
            board: {
              nodes: snapshot.nodes,
              edges: snapshot.edges,
              selection: snapshot.selection,
              viewport: snapshot.viewport,
            },
          })
          if (result.conflict) {
            if (!interactingRef.current) {
              adoptBoard(result.board)
              dirtyRef.current = false
              setNotice('画布已在别处更新，已载入最新版本。')
              setNoticeKind('warn')
            } else {
              dirtyRef.current = true
            }
          } else {
            if (!dirtyRef.current) {
              adoptBoard(result.board)
            } else {
              adoptBoard({
                ...result.board,
                nodes: boardRef.current.nodes,
                edges: boardRef.current.edges,
                selection: boardRef.current.selection,
                viewport: boardRef.current.viewport,
              })
            }
          }
        } catch (error) {
          dirtyRef.current = true
          setNotice('保存画布失败：' + messageOf(error))
          setNoticeKind('error')
        } finally {
          saveInFlightRef.current = false
          if (dirtyRef.current && !interactingRef.current) scheduleSave(500)
        }
      }

      function scheduleSave(delay) {
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = setTimeout(() => { saveFnRef.current && saveFnRef.current() }, delay || 350)
      }

      useEffect(() => {
        saveFnRef.current = persistBoard
      })

      function markDirty(delay) {
        dirtyRef.current = true
        scheduleSave(delay)
      }

      async function loadBoardAndAssets(adopt) {
        const [nextBoard, nextAssets] = await Promise.all([
          api('board.get', { sessionId }),
          api('assets.list', { sessionId }),
        ])
        updateAssetMapMap(Array.isArray(nextAssets) ? nextAssets : [])
        if (adopt && !dirtyRef.current && !interactingRef.current) {
          adoptBoard(nextBoard)
        }
        return nextBoard
      }

      useEffect(() => {
        let cancelled = false
        async function initial() {
          setLoading(true)
          setNotice('')
          try {
            const status = await api('status')
            if (cancelled) return
            const settings = status.settings
            setConfigured(Boolean(settings.baseUrl && settings.keyConfigured))
          } catch {}
          try {
            await loadBoardAndAssets(true)
          } catch (error) {
            if (!cancelled) {
              setNotice('读取画布失败：' + messageOf(error))
              setNoticeKind('error')
            }
          } finally {
            if (!cancelled) setLoading(false)
          }
        }
        initial()
        const timer = setInterval(async () => {
          if (dirtyRef.current || interactingRef.current || focusedTextRef.current) return
          try {
            const beforeRevision = boardRef.current.revision
            const [nextBoard, nextAssets] = await Promise.all([
              api('board.get', { sessionId }),
              api('assets.list', { sessionId }),
            ])
            if (dirtyRef.current || interactingRef.current || focusedTextRef.current) return
            updateAssetMapMap(Array.isArray(nextAssets) ? nextAssets : [])
            if (nextBoard.revision !== beforeRevision) adoptBoard(nextBoard)
          } catch {}
        }, 2000)
        return () => {
          cancelled = true
          clearInterval(timer)
          clearTimeout(saveTimerRef.current)
          clearTimeout(annotationTextTimerRef.current)
        }
      }, [sessionId])

      useEffect(() => {
        if (!job || isTerminal(job)) return
        let cancelled = false
        const timer = setInterval(async () => {
          try {
            const next = await api('jobs.get', { jobId: job.id })
            if (!cancelled) setJob(next)
          } catch (error) {
            if (!cancelled) {
              setJob(prev => prev ? { ...prev, status: 'failed', error: { message: messageOf(error) } } : prev)
            }
          }
        }, 800)
        return () => {
          cancelled = true
          clearInterval(timer)
        }
      }, [job && job.id])

      useEffect(() => {
        if (!job || !isTerminal(job)) return
        let cancelled = false
        ;(async () => {
          try {
            await loadBoardAndAssets(true)
          } catch {}
          if (cancelled) return
          if (job.status === 'succeeded') {
            setNotice('操作完成，结果已加入画布。' + (job.warnings && job.warnings.length ? '\n注意：' + job.warnings.join('；') : ''))
            setNoticeKind(job.warnings && job.warnings.length ? 'warn' : 'ok')
            setInstruction('')
            setGeneratePrompt('')
          } else if (job.status === 'cancelled') {
            setNotice('请求已取消。供应商可能已经受理并计费，请先检查供应商记录再决定是否重试。')
            setNoticeKind('warn')
          } else {
            setNotice((job.error && job.error.message ? job.error.message : '操作失败。') + (job.outcomeUnknown ? '\n结果未知，请先检查供应商记录，不要直接重复提交。' : ''))
            setNoticeKind('error')
          }
        })()
        return () => { cancelled = true }
      }, [job && job.id, job && job.status])

      useEffect(() => {
        const el = viewportRef.current
        if (!el) return undefined
        function onWheel(event) {
          event.preventDefault()
          const current = boardRef.current
          const vp = current.viewport
          const rect = el.getBoundingClientRect()
          const px = event.clientX - rect.left
          const py = event.clientY - rect.top
          const nextScale = Math.min(3, Math.max(0.15, vp.scale * (event.deltaY < 0 ? 1.1 : 1 / 1.1)))
          const wx = (px - vp.x) / vp.scale
          const wy = (py - vp.y) / vp.scale
          const next = {
            ...current,
            viewport: { x: px - wx * nextScale, y: py - wy * nextScale, scale: nextScale },
          }
          adoptBoard(next)
          markDirty(300)
        }
        el.addEventListener('wheel', onWheel, { passive: false })
        return () => el.removeEventListener('wheel', onWheel)
      }, [])

      function selectAsset(assetId) {
        if (boardRef.current.selection === assetId) return
        adoptBoard({ ...boardRef.current, selection: assetId })
        markDirty(150)
      }

      function startBackgroundDrag(event) {
        if (event.button !== 0) return
        event.preventDefault()
        const current = boardRef.current
        dragRef.current = {
          mode: 'pan',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          vx: current.viewport.x,
          vy: current.viewport.y,
        }
        interactingRef.current = true
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
        if (current.selection) {
          adoptBoard({ ...current, selection: null })
        }
      }

      function startNodeDrag(event, node) {
        if (event.button !== 0) return
        event.stopPropagation()
        event.preventDefault()
        const current = boardRef.current
        if (current.selection !== node.assetId) {
          adoptBoard({ ...current, selection: node.assetId })
          markDirty(150)
        }
        if (tool !== 'select') return
        dragRef.current = {
          mode: 'node',
          nodeId: node.id,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          origX: node.x,
          origY: node.y,
          scale: current.viewport.scale,
        }
        interactingRef.current = true
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
      }

      function startDrawing(event) {
        if (tool === 'select' || event.button !== 0) return
        event.stopPropagation()
        event.preventDefault()
        const current = boardRef.current
        const node = selectedNode
        if (!node || !selectedAsset) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (!rect.width || !rect.height) return
        const point = {
          x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
          y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
        }
        const shape = { type: tool, points: [point] }
        dragRef.current = {
          mode: 'draw',
          pointerId: event.pointerId,
          shapeType: tool,
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          nodeId: node.id,
        }
        if (tool === 'brush') {
          draftRef.current = shape
          setDraft(shape)
        } else {
          draftRef.current = shape
          setDraft(shape)
        }
        interactingRef.current = true
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
      }

      function onPointerMove(event) {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== event.pointerId) return
        const current = boardRef.current
        if (drag.mode === 'pan') {
          adoptBoard({
            ...current,
            viewport: {
              ...current.viewport,
              x: drag.vx + (event.clientX - drag.startX),
              y: drag.vy + (event.clientY - drag.startY),
            },
          })
        } else if (drag.mode === 'node') {
          const dx = (event.clientX - drag.startX) / drag.scale
          const dy = (event.clientY - drag.startY) / drag.scale
          adoptBoard({
            ...current,
            nodes: current.nodes.map(node => node.id === drag.nodeId
              ? { ...node, x: drag.origX + dx, y: drag.origY + dy }
              : node),
          })
        } else if (drag.mode === 'draw') {
          const x = Math.min(1, Math.max(0, (event.clientX - drag.rect.left) / drag.rect.width))
          const y = Math.min(1, Math.max(0, (event.clientY - drag.rect.top) / drag.rect.height))
          const currentDraft = draftRef.current
          if (!currentDraft) return
          let nextDraft
          if (drag.shapeType === 'brush') {
            nextDraft = { ...currentDraft, points: [...currentDraft.points, { x, y }] }
          } else {
            nextDraft = { ...currentDraft, points: [currentDraft.points[0], { x, y }] }
          }
          draftRef.current = nextDraft
          setDraft(nextDraft)
        }
      }

      function finishInteraction(event) {
        const drag = dragRef.current
        if (!drag || (event && drag.pointerId !== event.pointerId)) return
        dragRef.current = null
        interactingRef.current = false
        if (drag.mode === 'draw') {
          const shape = draftRef.current
          draftRef.current = null
          setDraft(null)
          if (shape && shape.points && shape.points.length) {
            const normalized = { ...shape, points: shape.points.map(point => ({ x: point.x, y: point.y })) }
            const valid = drag.shapeType === 'brush'
              ? normalized.points.length >= 1
              : (Math.abs(normalized.points[0].x - (normalized.points[1] || normalized.points[0]).x) > 0.005 || Math.abs(normalized.points[0].y - (normalized.points[1] || normalized.points[0]).y) > 0.005)
            if (valid && boardRef.current.selection) {
              const assetId = boardRef.current.selection
              const asset = assetMapRef.current[assetId]
              const existing = (boardRef.current.annotations[assetId] && boardRef.current.annotations[assetId].items) || []
              const item = { id: randomId('ann-'), type: drag.shapeType, points: normalized.points, text: '' }
              const items = [...existing, item]
              const current = boardRef.current
              adoptBoard({
                ...current,
                annotations: {
                  ...current.annotations,
                  [assetId]: { items, maskId: null, updatedAt: new Date().toISOString() },
                },
              })
              if (asset) {
                queueAnnotationSave(assetId, items).catch(error => {
                  setNotice('保存标注失败：' + messageOf(error))
                  setNoticeKind('error')
                })
              }
            }
          }
          return
        }
        markDirty(120)
      }

      async function saveAnnotationsFor(assetId, items) {
        const asset = assetMapRef.current[assetId]
        if (!asset) throw new Error('图片尚未加载，无法保存标注')
        const current = boardRef.current
        if (current.annotations[assetId]) {
          adoptBoard({
            ...current,
            annotations: { ...current.annotations, [assetId]: { ...current.annotations[assetId], items } },
          })
        }
        const maskDataUrl = items.length ? makeMaskDataUrl(asset, items) : null
        if (dirtyRef.current) await persistBoard()
        const saved = await api('board.annotations', { sessionId, assetId, items, maskDataUrl })
        adoptBoard(saved)
        dirtyRef.current = false
      }

      function queueAnnotationSave(assetId, items) {
        const run = annotationQueueRef.current.then(() => saveAnnotationsFor(assetId, items))
        annotationQueueRef.current = run.catch(() => {})
        return run
      }

      async function flushAnnotations() {
        if (!selectedId) return
        const current = boardRef.current
        const entry = current.annotations[selectedId]
        if (!entry || !entry.items || !entry.items.length) return
        await queueAnnotationSave(selectedId, entry.items)
      }

      function updateAnnotationText(itemId, value) {
        if (!selectedId) return
        const current = boardRef.current
        const entry = current.annotations[selectedId]
        if (!entry) return
        const items = entry.items.map(item => item.id === itemId ? { ...item, text: value } : item)
        adoptBoard({
          ...current,
          annotations: { ...current.annotations, [selectedId]: { ...entry, items } },
        })
        clearTimeout(annotationTextTimerRef.current)
        const assetId = selectedId
        annotationTextTimerRef.current = setTimeout(() => {
          const latest = boardRef.current.annotations[assetId]
          if (!latest) return
          queueAnnotationSave(assetId, latest.items).catch(error => {
            setNotice('保存标注说明失败：' + messageOf(error))
            setNoticeKind('error')
          })
        }, 700)
      }

      async function deleteAnnotation(itemId) {
        if (!selectedId) return
        const current = boardRef.current
        const entry = current.annotations[selectedId]
        if (!entry) return
        const items = entry.items.filter(item => item.id !== itemId)
        try {
          clearTimeout(annotationTextTimerRef.current)
          await queueAnnotationSave(selectedId, items)
        } catch (error) {
          setNotice('删除标注失败：' + messageOf(error))
          setNoticeKind('error')
        }
      }

      function addAssetToBoard(assetId) {
        const current = boardRef.current
        if (!assetId) return
        if (current.nodes.some(node => node.assetId === assetId)) {
          selectAsset(assetId)
          return
        }
        const el = viewportRef.current
        const width = el ? el.clientWidth : 500
        const height = el ? el.clientHeight : 400
        const vp = current.viewport
        const x = vp.x + width / 2 / vp.scale - 170
        const y = vp.y + height / 2 / vp.scale - 120
        const node = { id: randomId('node-'), assetId, x, y, width: 340 }
        adoptBoard({ ...current, nodes: [...current.nodes, node], selection: assetId })
        markDirty(100)
      }

      function removeSelectedFromBoard() {
        if (!selectedId) return
        const current = boardRef.current
        adoptBoard({
          ...current,
          nodes: current.nodes.filter(node => node.assetId !== selectedId),
          edges: current.edges.filter(edge => edge.from !== selectedId && edge.to !== selectedId),
          selection: null,
        })
        markDirty(100)
      }

      function fitView() {
        const current = boardRef.current
        const el = viewportRef.current
        if (!el) return
        const nodes = current.nodes
        if (!nodes.length) {
          adoptBoard({ ...current, viewport: { x: 20, y: 20, scale: 1 } })
          markDirty(100)
          return
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
        for (const node of nodes) {
          const asset = assetMapRef.current[node.assetId]
          const nodeHeight = nodeImageHeight(node, asset) + 28
          minX = Math.min(minX, node.x)
          minY = Math.min(minY, node.y)
          maxX = Math.max(maxX, node.x + node.width)
          maxY = Math.max(maxY, node.y + nodeHeight)
        }
        const width = el.clientWidth || 500
        const height = el.clientHeight || 400
        const scale = Math.min(1, Math.max(0.15, Math.min((width - 60) / Math.max(1, maxX - minX), (height - 60) / Math.max(1, maxY - minY))))
        const x = (width - (maxX - minX) * scale) / 2 - minX * scale
        const y = (height - (maxY - minY) * scale) / 2 - minY * scale
        adoptBoard({ ...current, viewport: { x, y, scale } })
        markDirty(100)
      }

      async function uploadFile(event) {
        const file = event.target.files && event.target.files[0]
        event.target.value = ''
        if (!file) return
        if (file.size > 30 * 1024 * 1024) {
          setNotice('图片文件超过 30 MB 上限。')
          setNoticeKind('error')
          return
        }
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result || ''))
            reader.onerror = () => reject(new Error('读取本地图片失败'))
            reader.readAsDataURL(file)
          })
          const asset = await api('assets.upload', {
            sessionId,
            name: file.name,
            mime: file.type,
            data: dataUrl,
          })
          const nextAssets = Array.isArray(assets) ? [asset, ...assets] : [asset]
          updateAssetMapMap(nextAssets)
          setAssets(nextAssets)
          setPickAsset(asset.id)
          addAssetToBoard(asset.id)
        } catch (error) {
          setNotice('上传图片失败：' + messageOf(error))
          setNoticeKind('error')
        }
      }

      async function reexportSelected() {
        if (!selectedId) return
        try {
          await api('assets.reexport', { sessionId, assetId: selectedId })
          const nextAssets = await api('assets.list', { sessionId })
          updateAssetMapMap(Array.isArray(nextAssets) ? nextAssets : [])
          setNotice('已重新导出到当前输出文件夹。')
          setNoticeKind('ok')
        } catch (error) {
          setNotice('重新导出失败：' + messageOf(error))
          setNoticeKind('error')
        }
      }

      async function startEditSelected() {
        if (!selectedId || !instruction.trim() || editing) return
        setEditing(true)
        setNotice('')
        try {
          focusedTextRef.current = false
          clearTimeout(annotationTextTimerRef.current)
          await flushAnnotations()
          if (dirtyRef.current) await persistBoard()
          const started = await api('edit', {
            sessionId,
            assetId: selectedId,
            instruction: instruction.trim(),
            useAnnotations: Boolean(useAnnotations && hasAnnotations),
            requestId: randomId('ui-edit-'),
          })
          setJob(started)
          setNotice('修改任务已开始，等待供应商返回…')
          setNoticeKind('')
        } catch (error) {
          setNotice(messageOf(error))
          setNoticeKind('error')
        } finally {
          setEditing(false)
        }
      }

      async function startGenerate() {
        if (!generatePrompt.trim() || generating) return
        setGenerating(true)
        setNotice('')
        try {
          const started = await api('generate', {
            sessionId,
            prompt: generatePrompt.trim(),
            requestId: randomId('ui-gen-'),
          })
          setJob(started)
          setNotice('生成任务已开始，等待供应商返回…')
          setNoticeKind('')
        } catch (error) {
          setNotice(messageOf(error))
          setNoticeKind('error')
        } finally {
          setGenerating(false)
        }
      }

      async function cancelJob() {
        if (!job || isTerminal(job)) return
        try {
          const next = await api('jobs.cancel', { jobId: job.id })
          setJob(next)
        } catch (error) {
          setNotice('取消失败：' + messageOf(error))
          setNoticeKind('error')
        }
      }

      const imageHeight = selectedNode && selectedAsset ? nodeImageHeight(selectedNode, selectedAsset) : 0
      const waiting = job && !isTerminal(job)
      const annotationsEditable = selectedAnnotations
      const statusText = job
        ? job.status === 'queued'
          ? '排队中…'
          : job.status === 'running'
            ? '请求处理中，供应商返回前不显示百分比（' + Math.max(0, Math.round((Date.now() - new Date(job.startedAt || job.createdAt).getTime()) / 1000)) + ' 秒）'
            : job.status === 'succeeded'
              ? '已完成'
              : job.status === 'cancelled'
                ? '已取消'
                : '失败'
        : ''

      return h('div', { className: 'phimg-canvas' },
        h('style', null, CSS),
        h('div', { className: 'phimg-canvas-head' },
          h('div', { className: 'phimg-canvas-title' }, '图片画布',
            selectedAsset ? h('span', { className: 'phimg-safe' }, '· ' + selectedAsset.kind + ' ' + selectedAsset.width + '×' + selectedAsset.height) : null,
          ),
          h('div', { className: 'phimg-row' },
            h('button', { className: 'phimg-tool', type: 'button', onClick: fitView }, '适配视图'),
          ),
        ),
        !configured ? h('div', { className: 'phimg-banner warn', style: { margin: '6px 9px 0' } }, '还没有配置 new-api 服务。请到 设置 → 图片 填写服务地址、API Key 和模型。') : null,
        h('div', { className: 'phimg-toolbar' },
          h('button', { className: 'phimg-tool' + (tool === 'select' ? ' active' : ''), type: 'button', onClick: () => setTool('select'), disabled: waiting }, '选择/平移'),
          h('button', { className: 'phimg-tool' + (tool === 'rect' ? ' active' : ''), type: 'button', onClick: () => setTool('rect'), disabled: !selectedNode || waiting }, '矩形'),
          h('button', { className: 'phimg-tool' + (tool === 'ellipse' ? ' active' : ''), type: 'button', onClick: () => setTool('ellipse'), disabled: !selectedNode || waiting }, '椭圆'),
          h('button', { className: 'phimg-tool' + (tool === 'brush' ? ' active' : ''), type: 'button', onClick: () => setTool('brush'), disabled: !selectedNode || waiting }, '画笔'),
          h('label', { className: 'phimg-tool', style: { display: 'inline-flex', alignItems: 'center' } },
            '上传',
            h('input', { ref: inputRef, type: 'file', accept: 'image/png,image/jpeg,image/webp', style: { display: 'none' }, onChange: uploadFile }),
          ),
        ),
        h('div', {
          ref: viewportRef,
          className: 'phimg-viewport' + (tool !== 'select' && selectedNode ? ' drawing' : ''),
          onPointerDown: startBackgroundDrag,
          onPointerMove,
          onPointerUp: finishInteraction,
          onPointerCancel: finishInteraction,
        },
          h('div', {
            className: 'phimg-world',
            style: { transform: 'translate(' + viewport.x + 'px,' + viewport.y + 'px) scale(' + viewport.scale + ')' },
          },
            h('svg', { className: 'phimg-edges', 'aria-hidden': 'true' },
              h('defs', null,
                h('marker', { id: 'phimg-arrow', viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' },
                  h('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: 'var(--dsw-alias-border-l2)' }),
                ),
              ),
              board.edges.map(edge => {
                const from = board.nodes.find(node => node.assetId === edge.from)
                const to = board.nodes.find(node => node.assetId === edge.to)
                if (!from || !to) return null
                const fromAsset = assetMap[from.assetId]
                const toAsset = assetMap[to.assetId]
                const x1 = from.x + from.width
                const y1 = from.y + (nodeImageHeight(from, fromAsset) + 28) / 2
                const x2 = to.x
                const y2 = to.y + (nodeImageHeight(to, toAsset) + 28) / 2
                const mid = (x1 + x2) / 2
                return h('path', {
                  key: edge.id,
                  d: 'M ' + x1 + ' ' + y1 + ' C ' + mid + ' ' + y1 + ', ' + mid + ' ' + y2 + ', ' + x2 + ' ' + y2,
                  fill: 'none',
                  stroke: 'var(--dsw-alias-border-l2)',
                  strokeWidth: '2',
                  markerEnd: 'url(#phimg-arrow)',
                })
              }),
            ),
            board.nodes.map(node => {
              const asset = assetMap[node.assetId]
              const imageH = nodeImageHeight(node, asset)
              const isSelected = node.assetId === selectedId
              return h('div', {
                key: node.id,
                className: 'phimg-node' + (isSelected ? ' selected' : ''),
                style: { left: node.x, top: node.y, width: node.width },
                onPointerDown: event => startNodeDrag(event, node),
              },
                asset ? h('img', { className: 'phimg-node-image', src: asset.url, alt: asset.prompt || '图片', draggable: false, style: { minHeight: '80px' } }) : h('div', { className: 'phimg-node-image', style: { height: '160px' } }),
                isSelected && selectedAsset ? h('svg', {
                  className: 'phimg-overlay' + (tool !== 'select' ? ' drawing' : ''),
                  viewBox: '0 0 ' + node.width + ' ' + imageH,
                  preserveAspectRatio: 'none',
                  onPointerDown: startDrawing,
                },
                  annotationsEditable.map((item, index) => annotationShape(item, index, node.width, imageH, false)),
                  draft ? annotationShape(draft, 'draft', node.width, imageH, true) : null,
                ) : null,
                h('div', { className: 'phimg-node-foot' },
                  h('span', null, (asset ? asset.id : node.assetId)),
                  isSelected ? h('span', null, '已选中') : null,
                ),
              )
            }),
          ),
          !board.nodes.length && !loading ? h('div', { className: 'phimg-empty' }, '画布还是空的。\n可以在对话里生成图片、上传本地图片，或从下方素材中加入。') : null,
        ),
        h('details', { className: 'phimg-details' },
          h('summary', null, '生成新图片'),
          h('div', { className: 'phimg-details-body' },
            h('input', { className: 'phimg-input', value: generatePrompt, onChange: e => setGeneratePrompt(e.target.value), placeholder: '描述要生成的画面…', onKeyDown: e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) startGenerate() } }),
            h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: startGenerate, disabled: waiting || generating || !generatePrompt.trim() }, generating ? '开始中…' : '生成'),
          ),
        ),
        h('div', { className: 'phimg-bottom' },
          h('div', { className: 'phimg-row' },
            h('select', { className: 'phimg-select compact', value: pickAsset, onChange: e => setPickAsset(e.target.value), 'aria-label': '选择会话图片' },
              h('option', { value: '' }, assets.length ? '从素材中加入…' : '暂无素材'),
              assets.map(asset => h('option', { key: asset.id, value: asset.id }, (asset.kind === 'upload' ? '上传 ' : asset.kind === 'edited' ? '修改 ' : '生成 ') + asset.id + ' · ' + asset.width + '×' + asset.height)),
            ),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => addAssetToBoard(pickAsset), disabled: !pickAsset || waiting }, '加入画布'),
            selectedNode ? h('button', { className: 'phimg-btn phimg-btn-sm phimg-btn-danger', type: 'button', onClick: removeSelectedFromBoard, disabled: waiting }, '移出画布') : null,
            selectedAsset && selectedAsset.kind !== 'upload' && selectedAsset.exportError
              ? h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: reexportSelected, disabled: waiting }, '重新导出')
              : null,
          ),
          h('div', { className: 'phimg-status' + (noticeKind ? ' ' + noticeKind : '') }, notice || (selectedAsset ? '已选中 ' + selectedAsset.id + '；拖动节点可移动，滚轮缩放，拖动空白处平移。' : '点击图片选中；选择矩形、椭圆或画笔在图片上标注修改区域。')),
          h('div', { className: 'phimg-row' },
            h('input', {
              className: 'phimg-input',
              value: instruction,
              onChange: e => setInstruction(e.target.value),
              placeholder: selectedAsset ? '描述要怎么改这张图…' : '先选中一张图片',
              disabled: !selectedAsset || waiting,
              onKeyDown: e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) { e.preventDefault(); startEditSelected() } },
            }),
            h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: startEditSelected, disabled: !selectedAsset || !instruction.trim() || waiting || editing }, editing ? '提交中…' : '修改选中'),
            waiting ? h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: cancelJob }, '取消') : null,
          ),
          annotationsEditable.length ? h('div', null,
            h('label', { className: 'phimg-row', style: { gap: '5px', marginTop: '2px' } },
              h('input', { type: 'checkbox', checked: useAnnotations, onChange: e => setUseAnnotations(e.target.checked), disabled: waiting }),
              h('span', { className: 'phimg-safe' }, '把已画的标注区域作为蒙版一起提交（不勾选则修改整张图）'),
            ),
            annotationsEditable.map((item, index) => h('div', { key: item.id, className: 'phimg-ann-item' },
              h('span', { className: 'phimg-ann-index' }, String(index + 1)),
              h('span', { className: 'phimg-safe', style: { flex: 'none' } }, item.type === 'rect' ? '矩形' : item.type === 'ellipse' ? '椭圆' : '笔刷'),
              h('input', {
                className: 'phimg-input',
                value: item.text || '',
                placeholder: '这个区域要怎么改（可选）',
                disabled: waiting,
                onFocus: () => { focusedTextRef.current = true },
                onBlur: () => {
                  focusedTextRef.current = false
                  clearTimeout(annotationTextTimerRef.current)
                  const entry = boardRef.current.annotations[selectedId]
                  if (entry && entry.items) {
                    queueAnnotationSave(selectedId, entry.items).catch(error => {
                      setNotice('保存标注说明失败：' + messageOf(error))
                      setNoticeKind('error')
                    })
                  }
                },
                onChange: e => updateAnnotationText(item.id, e.target.value),
              }),
              h('button', { className: 'phimg-btn phimg-btn-ghost phimg-btn-sm', type: 'button', onClick: () => deleteAnnotation(item.id), disabled: waiting, title: '删除标注' }, '删除'),
            )),
          ) : null,
          job ? h('div', { className: 'phimg-status' + (job.status === 'failed' ? ' error' : job.status === 'succeeded' ? ' ok' : '') },
            statusText + (job.error && job.error.message ? '\n' + job.error.message : ''),
          ) : null,
          h('div', { className: 'phimg-safe' }, '标注蒙版由浏览器生成。模型可能仍会改动未标注区域；插件不会用本地合成来保证未选中像素完全不变。'),
        ),
      )
    }

    function OpenCanvasButton(props) {
      return h('button', {
        type: 'button',
        className: 'phimg-tool',
        title: '打开图片画布',
        onClick: props.open,
        style: { border: '1px solid var(--dsw-alias-border-l1)', background: 'transparent', color: 'var(--dsw-alias-label-secondary)', height: '26px', borderRadius: '6px', padding: '0 8px', fontSize: '11px', cursor: 'pointer', font: 'inherit' },
      }, '图片画布')
    }

    function setupSidebar(ctx) {
      try {
        const tabs = ctx.sidebarRightTabs
        const right = ctx.sidebarRight
        if (!tabs || !right) return
        const disposeType = tabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          title: () => '图片画布',
          keepMounted: true,
        })
        if (typeof disposeType === 'function') ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
        }, CanvasTab))
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'ph-dsh-image-canvas',
          order: 70,
          label: () => '图片画布',
        }, props => h(OpenCanvasButton, { ...props, open: () => right.openTab(TAB_KIND) })))
      } catch (error) {
        try {
          console.warn('[ph-dsh-image] sidebar setup skipped:', error)
        } catch {}
      }
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          ctx.slots.inject('settings.section', () => ctx.slots.register({
            name: 'settings.section',
            id: 'ph-dsh-image',
            order: 150,
            label: () => '图片',
          }, () => h(SlotBoundary, null, h(SettingsPage))))
          ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
            name: 'settings.section.icon',
            id: 'ph-dsh-image',
            order: 150,
          }, () => h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, 'aria-hidden': true },
            h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
            h('circle', { cx: 8.5, cy: 9.5, r: 1.6 }),
            h('path', { d: 'M4 17l5-5 4 4 2.5-2.5L20 18' }),
          )))
        } catch (error) {
          try {
            console.warn('[ph-dsh-image] settings setup skipped:', error)
          } catch {}
        }
        try {
          if (typeof ctx.inject === 'function') {
            ctx.inject(['sidebarRightTabs', 'sidebarRight'], sidebarCtx => setupSidebar(sidebarCtx))
          } else {
            setupSidebar(ctx)
          }
        } catch (error) {
          try {
            console.warn('[ph-dsh-image] sidebar service unavailable:', error)
          } catch {}
        }
        try {
          if (typeof ctx.inject === 'function') {
            ctx.inject(['uiWorkspace'], workspaceCtx => {
              try {
                if (workspaceCtx.uiWorkspace && typeof workspaceCtx.uiWorkspace.pickDirectory === 'function') {
                  pickDirectory = workspaceCtx.uiWorkspace.pickDirectory.bind(workspaceCtx.uiWorkspace)
                }
              } catch {}
            })
          }
        } catch (error) {
          try {
            console.warn('[ph-dsh-image] directory picker unavailable:', error)
          } catch {}
        }
      },
    }
  },
})
