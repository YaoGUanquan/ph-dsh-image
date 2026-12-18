import { promises as fs } from 'node:fs'
import { basename } from 'node:path'
import { ImageError } from './util.js'

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    message: { type: 'string' },
    outcomeUnknown: { type: 'boolean' },
    images: { type: 'array', items: { type: 'object', additionalProperties: true } },
    candidates: { type: 'array', items: { type: 'object', additionalProperties: true } },
    details: { type: 'object', additionalProperties: true },
  },
  required: ['ok', 'message'],
  additionalProperties: true,
}

function renderResult(_args, value) {
  const blocks = [{ type: 'text', text: value.message }]
  if (Array.isArray(value.images)) {
    for (const image of value.images) {
      if (image && image.attachment) blocks.push({ type: 'image', attachment: image.attachment })
    }
  }
  return blocks
}

function errorOutcome(error) {
  if (error instanceof ImageError) {
    const outcomeUnknown = error.code === 'PROVIDER_TIMEOUT' || error.code === 'PROVIDER_NETWORK' || error.code === 'CANCELLED'
    return {
      ok: false,
      message: outcomeUnknown && error.code !== 'CANCELLED'
        ? `${error.message}。不要自动重试；先让用户检查供应商记录。`
        : error.message,
      outcomeUnknown,
      details: { code: error.code },
    }
  }
  return {
    ok: false,
    message: `图片操作失败：${error instanceof Error ? error.message : String(error)}`,
    details: { code: 'INTERNAL' },
  }
}

function targetMessage(candidates) {
  if (!candidates || !candidates.length) return ''
  return '\n候选：' + candidates.map(c => `#${c.index} ${c.name} (${c.width}×${c.height})`).join('；')
}

export function registerImageTools(ctx, studio, ready = Promise.resolve()) {
  const disposers = []

  disposers.push(ctx.tools.register({
    name: 'image_generate',
    description: 'Generate new images from a text prompt using the user-configured new-api image model, save them to the configured output folder, and show them in the conversation. Use ONLY when the user asks to create a new image. Never use this tool to modify an existing image; use image_edit for any change to an existing image.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Detailed description of the image to create, preserving the user intent and language.' },
        count: { type: 'integer', description: 'How many images to request in one upstream call (1-4). Defaults to the configured preference.' },
        size: { type: 'string', enum: ['auto', '1024x1024', '1536x1024', '1024x1536'], description: 'Output size when the model supports it.' },
        quality: { type: 'string', enum: ['auto', 'low', 'medium', 'high'], description: 'Output quality when the model supports it.' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
    output: { schema: OUTPUT_SCHEMA, render: renderResult },
    async execute(args, exec) {
      await ready
      const sessionId = exec.agent?.session?.id
      if (!sessionId) return { ok: false, message: '图片工具只能在会话中调用。', details: { code: 'NO_SESSION' } }
      try {
        const job = await studio.startGeneration({
          sessionId,
          prompt: args.prompt,
          n: args.count,
          size: args.size,
          quality: args.quality,
          requestId: 'tool-' + String(exec.callId || ''),
        }, { signal: exec.signal })
        const finished = await studio.waitForJob(job.id, exec.signal)
        return await enrichJobOutcome(ctx, studio, finished)
      } catch (error) {
        return errorOutcome(error)
      }
    },
  }))

  disposers.push(ctx.tools.register({
    name: 'image_edit',
    description: 'Modify an existing image by sending the original image (and optional canvas mask) plus an instruction to the new-api image-edits endpoint. This is a real image-conditioned edit, not a fresh generation. Use this for ANY request to change, restyle, relight, clean up, remove, or add elements in an existing image. It never falls back to generation; if editing is unsupported, report the error. The original image is preserved and a new revision is created.',
    parameters: {
      type: 'object',
      properties: {
        instruction: { type: 'string', description: 'What to change in the existing image. Keep the user intent and do not silently add unrelated edits.' },
        target: { type: 'string', description: 'Which existing image to edit: an image ID returned by image_generate/image_edit/image_assets, or latest-generated, canvas-selected, last-user-upload. Ambiguous targets must be clarified with the user.' },
        useAnnotations: { type: 'boolean', description: 'Set true ONLY when the user explicitly asks to apply the current canvas annotations/marked regions to the selected image. Never include stale annotations for an ordinary text edit.' },
        attachmentIndex: { type: 'integer', description: 'With last-user-upload, the 0-based index from the candidate list when the latest user message contains multiple images.' },
      },
      required: ['instruction', 'target'],
      additionalProperties: false,
    },
    output: { schema: OUTPUT_SCHEMA, render: renderResult },
    async execute(args, exec) {
      await ready
      const sessionId = exec.agent?.session?.id
      if (!sessionId) return { ok: false, message: '图片工具只能在会话中调用。', details: { code: 'NO_SESSION' } }
      try {
        const resolved = await studio.resolveToolTarget({
          sessionId,
          target: args.target,
          attachmentIndex: args.attachmentIndex,
          agent: exec.agent,
          signal: exec.signal,
        })
        if (!resolved.ok) {
          return {
            ok: false,
            message: resolved.message + targetMessage(resolved.candidates),
            candidates: resolved.candidates || [],
            details: { code: resolved.code },
          }
        }
        const job = await studio.startEdit({
          sessionId,
          assetId: resolved.asset.id,
          instruction: args.instruction,
          useAnnotations: args.useAnnotations === true,
          requestId: 'tool-' + String(exec.callId || ''),
        }, { signal: exec.signal })
        const finished = await studio.waitForJob(job.id, exec.signal)
        return await enrichJobOutcome(ctx, studio, finished)
      } catch (error) {
        return errorOutcome(error)
      }
    },
  }))

  disposers.push(ctx.tools.register({
    name: 'image_assets',
    description: 'Read-only inspection of images in the current conversation and the image canvas. Use it to discover image IDs, see which image is selected on the canvas, and list recent revisions before editing. It does not generate, edit, or change selection.',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: 'Maximum number of recent images to list (1-30, default 12).' },
      },
      additionalProperties: false,
    },
    output: { schema: OUTPUT_SCHEMA, render: renderResult },
    async execute(args, exec) {
      await ready
      const sessionId = exec.agent?.session?.id
      if (!sessionId) return { ok: false, message: '图片工具只能在会话中调用。', details: { code: 'NO_SESSION' } }
      try {
        const limit = Math.min(30, Math.max(1, Number.isInteger(args.limit) ? args.limit : 12))
        const assets = studio.listAssets(sessionId).slice(0, limit)
        const board = await studio.getBoard(sessionId)
        const annotations = board.annotations || {}
        const lines = []
        lines.push(`画布选中：${board.selection || '无'}`)
        if (!assets.length) lines.push('当前会话还没有图片。')
        for (const asset of assets) {
          const onCanvas = board.nodes.some(node => node.assetId === asset.id)
          const selected = board.selection === asset.id ? ' [画布选中]' : ''
          const annotationCount = annotations[asset.id]?.items?.length || 0
          const annotationNote = annotationCount ? `，画布标注 ${annotationCount} 处` : ''
          const source = asset.sourceAssetId ? `，来源 ${asset.sourceAssetId}` : ''
          const prompt = (asset.prompt || asset.instruction || '').replace(/\s+/g, ' ').slice(0, 90)
          lines.push(`- ${asset.id} · ${asset.kind} · ${asset.width}×${asset.height} · ${asset.createdAt}${source}${onCanvas ? '，在画布上' : ''}${selected}${annotationNote}${prompt ? ' · ' + prompt : ''}`)
        }
        return { ok: true, message: lines.join('\n'), assets, details: { selection: board.selection || null } }
      } catch (error) {
        return errorOutcome(error)
      }
    },
  }))

  return () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose()
      } catch {}
    }
  }
}

async function enrichJobOutcome(ctx, studio, job) {
  if (!job) return { ok: false, message: '任务状态丢失，请到设置页或画布查看结果。' }
  if (job.status !== 'succeeded') {
    const outcomeUnknown = Boolean(job.outcomeUnknown)
    let message = job.error?.message || (job.status === 'cancelled' ? '请求已取消。供应商可能已经受理并计费。' : '图片操作失败。')
    if (outcomeUnknown && job.status !== 'cancelled') message += ' 不要自动重试；先让用户检查供应商记录。'
    return {
      ok: false,
      message,
      outcomeUnknown,
      details: { code: job.error?.code || job.status, jobId: job.id },
    }
  }
  const images = []
  const lines = []
  for (const assetId of job.result?.assetIds || []) {
    const asset = studio.getAsset(assetId)
    if (!asset) continue
    let attachment = null
    try {
      const data = await fs.readFile(studio.assetPath(asset))
      attachment = await ctx.attachments.saveImage({
        data,
        mediaType: asset.mime,
        name: basename(asset.exportedPath || asset.file),
      })
    } catch (error) {
      lines.push(`图片 ${asset.id} 的附件展示未创建：${error instanceof Error ? error.message : String(error)}`)
    }
    images.push({
      id: asset.id,
      width: asset.width,
      height: asset.height,
      path: asset.exportedPath || '',
      exportError: asset.exportError || '',
      ...(attachment ? { attachment } : {}),
    })
    const verb = job.type === 'edit' ? '已修改' : '已生成'
    const exportNote = asset.exportError ? `；保存到输出文件夹失败：${asset.exportError}` : asset.exportedPath ? `；文件：${asset.exportedPath}` : ''
    lines.push(`${verb}图片 ${asset.id}（${asset.width}×${asset.height}）${exportNote}`)
  }
  if (job.warnings?.length) lines.push('注意：' + job.warnings.join('；'))
  lines.push('图片已自动加入当前会话的图片画布。继续修改时使用 image_edit，并传入图片 ID 或 latest-generated。')
  return {
    ok: true,
    message: lines.join('\n'),
    images,
    details: { jobId: job.id, assetIds: job.result?.assetIds || [] },
  }
}
