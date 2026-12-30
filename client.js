window.__ModuleLoader__.load({
  id: 'ph-dsh-image',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo } = React

    const TAB_ID = 'ph-dsh-image/canvas'
    const TAB_KIND = 'ph-dsh-image-canvas'
    const VIDEO_TAB_ID = 'ph-dsh-image/video'
    const VIDEO_TAB_KIND = 'ph-dsh-video-workbench'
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
.phvid-root{display:flex;flex-direction:column;height:100%;min-height:0;min-width:0;overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:12px;line-height:1.5}
.phvid-root *{box-sizing:border-box}
.phvid-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.phvid-title{font-size:13px;font-weight:600;display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.phvid-title .phimg-muted{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
.phvid-scroll{flex:1;min-height:0;overflow:auto;padding:8px 10px 20px;display:flex;flex-direction:column;gap:8px}
.phvid-card{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:8px;padding:8px 10px}
details.phvid-card{padding:0}
details.phvid-card>summary{padding:8px 10px;cursor:pointer;user-select:none}
details.phvid-card[open]{padding-bottom:10px}
details.phvid-card[open]>summary{border-bottom:1px solid var(--dsw-alias-border-l1);margin-bottom:6px}
details.phvid-card>*:not(summary){margin-left:10px;margin-right:10px}
.phvid-summary{font-size:12px;font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.phvid-summary .phimg-muted{font-weight:400;font-size:11px}
.phvid-h{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}
.phvid-subhead{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);margin-top:8px;margin-bottom:2px}
.phvid-block{margin-top:8px}
.phvid-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.phvid-row.between{justify-content:space-between}
.phvid-row>.phimg-input,.phvid-row>.phimg-select{flex:1;min-width:110px;width:auto}
.phvid-grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px;margin-top:6px}
.phvid-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px}
.phvid-field{display:flex;flex-direction:column;gap:3px;min-width:0;margin-top:6px}
.phvid-label{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.phvid-textarea{width:100%;min-width:0;min-height:48px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:6px 8px;font:inherit;font-size:12px;line-height:1.45;outline:none;resize:vertical}
.phvid-textarea:focus{border-color:var(--dsw-alias-brand-primary)}
.phvid-textarea::placeholder{color:var(--dsw-alias-label-secondary);opacity:.75}
.phvid-alert{margin:0;padding:8px 10px;border-radius:7px;font-size:12px;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-state-error-primary)}
.phvid-notice{padding:7px 10px;border-radius:7px;font-size:12px;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.phvid-busy{font-size:11px;color:var(--dsw-alias-brand-primary)}
.phvid-warn{padding:6px 8px;border-radius:6px;font-size:11px;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);margin-top:6px}
.phvid-warn.error{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.phvid-stages{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.phvid-stage{font-size:10px;padding:2px 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.phvid-stage.done{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.phvid-stage.current{color:var(--dsw-alias-bg-base);background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);font-weight:600}
.phvid-badge{display:inline-block;font-size:10px;padding:1px 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap;font-weight:400}
.phvid-badge.ok{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.phvid-badge.error{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.phvid-badge.warn{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.phvid-copy{display:flex;flex-direction:column;gap:3px;margin-top:6px}
.phvid-copy>span{font-size:11px;color:var(--dsw-alias-label-secondary)}
.phvid-copy .phimg-input{height:28px;font-size:11px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.phvid-scene{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:8px;margin-top:8px;background:var(--dsw-alias-bg-base)}
.phvid-scene-head{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.phvid-shot{border:1px solid var(--dsw-alias-border-l1);border-radius:7px;padding:6px 8px;margin-top:6px;background:var(--dsw-alias-bg-layer-1)}
.phvid-shot>summary{cursor:pointer;user-select:none;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.phvid-shot[open]>summary{margin-bottom:4px}
.phvid-shot-actions{display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:8px}
.phvid-shot-card{border:1px solid var(--dsw-alias-border-l1);border-radius:7px;padding:8px;margin-top:6px;background:var(--dsw-alias-bg-base)}
.phvid-thumb{display:block;width:100%;max-height:220px;object-fit:contain;border-radius:6px;margin-top:6px;background:var(--dsw-alias-bg-layer-2)}
.phvid-video{display:block;width:100%;max-height:300px;border-radius:6px;background:#000;margin-top:6px}
.phvid-progress{height:5px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden;margin-top:4px;border:1px solid var(--dsw-alias-border-l1)}
.phvid-progress>div{height:100%;background:var(--dsw-alias-brand-primary);transition:width .2s}
.phvid-meta{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:3px 10px;font-size:11px;margin:6px 0 0}
.phvid-meta dt{color:var(--dsw-alias-label-secondary)}
.phvid-meta dd{margin:0;word-break:break-word}
.phvid-clip{border:1px solid var(--dsw-alias-border-l1);border-radius:7px;padding:8px;margin-top:6px;background:var(--dsw-alias-bg-base)}
.phvid-media{border-top:1px solid var(--dsw-alias-border-l1);padding:5px 0 3px;margin-top:5px}
.phvid-media:first-child{border-top:none;margin-top:0}
.phvid-list{display:flex;flex-direction:column;gap:4px;margin-top:6px}
.phvid-empty{padding:16px 12px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6}
.phvid-project-btn{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;text-align:left;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:6px 8px;cursor:pointer;font:inherit;font-size:12px}
.phvid-project-btn:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary)}
.phvid-project-btn.active{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.phvid-project-btn:disabled{opacity:.55;cursor:not-allowed}
.phvid-project-folder{font-size:10px;color:var(--dsw-alias-label-secondary);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.phvid-footer-note{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:6px;line-height:1.5}
.phvid-tl{margin-top:10px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);min-width:0}
.phvid-tl-head{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.phvid-tl-head .phvid-subhead{margin:0}
.phvid-tl-assets{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px}
.phvid-tl-notice{margin-top:6px;padding:5px 8px;border-radius:6px;font-size:11px;line-height:1.45;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.phvid-tl-preview{position:relative;margin-top:6px;border-radius:7px;overflow:hidden;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.phvid-tl-video{display:block;width:100%;max-height:260px;min-height:140px;background:#000;object-fit:contain;cursor:pointer}
.phvid-tl-preview-empty{position:absolute;left:0;right:0;top:0;bottom:0;display:flex;align-items:center;justify-content:center;padding:10px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:11px;pointer-events:none}
.phvid-tl-preview-meta{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-top:5px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.phvid-tl-preview-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;color:var(--dsw-alias-label-primary)}
.phvid-tl-controls{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:7px}
.phvid-tl-time{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;margin-left:auto;white-space:nowrap;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.phvid-tl-zoombar{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:8px}
.phvid-tl-chip{height:22px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:10px;cursor:pointer}
.phvid-tl-chip.active{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2);font-weight:600}
.phvid-tl-chip:disabled{opacity:.45;cursor:not-allowed}
.phvid-tl-frame{margin-top:5px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);overflow-x:auto;overflow-y:hidden}
.phvid-tl-inner{min-width:100%;padding:0 8px 8px;box-sizing:border-box}
.phvid-tl-ruler{position:relative;height:18px;margin:0 0 2px;border-bottom:1px solid var(--dsw-alias-border-l1);user-select:none}
.phvid-tl-tick{position:absolute;top:0;bottom:0;width:0}
.phvid-tl-tick i{position:absolute;left:0;bottom:0;width:1px;height:5px;background:var(--dsw-alias-border-l2)}
.phvid-tl-tick em{position:absolute;top:1px;font-style:normal;font-size:9px;line-height:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap;font-variant-numeric:tabular-nums}
.phvid-tl-lanes{position:relative;padding:4px 0 2px;touch-action:none}
.phvid-tl-clipline{position:relative;height:56px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);cursor:pointer;touch-action:none;overflow:visible}
.phvid-tl-clipline:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.phvid-tl-clipline-empty{position:absolute;left:0;right:0;top:0;bottom:0;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);font-size:11px;pointer-events:none}
.phvid-tl-clip{position:absolute;top:2px;bottom:2px;border-radius:5px;border:1px solid var(--dsw-alias-border-l2);overflow:visible;cursor:pointer;min-width:2px;box-sizing:border-box}
.phvid-tl-clip.selected{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary);z-index:2}
.phvid-tl-clip.dragging{z-index:3}
.phvid-tl-clip-inner{position:absolute;left:0;right:0;top:0;bottom:0;border-radius:4px;overflow:hidden;background:linear-gradient(135deg,var(--dsw-alias-bg-layer-2),var(--dsw-alias-border-l1));display:flex;flex-direction:column;justify-content:flex-end}
.phvid-tl-film{position:absolute;left:0;right:0;top:0;bottom:0;display:flex;overflow:hidden}
.phvid-tl-film img{flex:1 1 0;min-width:0;height:100%;object-fit:cover;display:block;pointer-events:none;user-select:none}
.phvid-tl-clip-wave{position:absolute;left:0;right:0;bottom:0;width:100%;height:26%;object-fit:fill;opacity:.65;pointer-events:none;user-select:none}
.phvid-tl-clip-fallback{position:relative;display:flex;flex-direction:column;justify-content:center;gap:1px;height:100%;padding:3px 5px;min-width:0;pointer-events:none}
.phvid-tl-clip-title{font-size:10px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-primary)}
.phvid-tl-clip-dur{font-size:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.phvid-tl-clip-caption{position:relative;z-index:1;display:block;padding:1px 4px;font-size:9px;line-height:13px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border-top:1px solid var(--dsw-alias-border-l1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
.phvid-tl-clip-audio{position:absolute;top:2px;right:2px;z-index:1;font-size:9px;line-height:13px;padding:0 3px;border-radius:3px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);pointer-events:none;white-space:nowrap}
.phvid-tl-handle{position:absolute;top:-3px;bottom:-3px;width:10px;padding:0;margin:0;border-radius:4px;border:1px solid var(--dsw-alias-bg-base);background:var(--dsw-alias-brand-primary);cursor:ew-resize;z-index:4;touch-action:none;box-sizing:border-box;opacity:.95}
.phvid-tl-handle.left{left:-5px}
.phvid-tl-handle.right{right:-5px}
.phvid-tl-handle:hover,.phvid-tl-handle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.phvid-tl-handle::before{content:'';position:absolute;left:3px;right:3px;top:25%;bottom:25%;border-left:1px solid var(--dsw-alias-bg-base);border-right:1px solid var(--dsw-alias-bg-base)}
.phvid-tl-audioline{position:relative;height:26px;margin-top:3px;border-radius:5px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);overflow:hidden}
.phvid-tl-audioblock{position:absolute;top:0;bottom:0;min-width:2px;border-radius:4px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);overflow:hidden}
.phvid-tl-wave{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:fill;opacity:.55;pointer-events:none;user-select:none}
.phvid-tl-audiolabel{position:relative;z-index:1;display:block;padding:4px 5px;font-size:9px;line-height:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-primary);pointer-events:none}
.phvid-tl-playhead{position:absolute;top:0;bottom:0;width:0;border-left:2px solid var(--dsw-alias-brand-primary);pointer-events:none;z-index:5;margin-left:-1px}
.phvid-tl-playhead::before{content:'';position:absolute;left:-5px;top:-3px;width:8px;height:8px;border-radius:2px;background:var(--dsw-alias-brand-primary)}
.phvid-tl-playhead-label{position:absolute;left:4px;top:-2px;font-size:9px;line-height:13px;padding:0 3px;border-radius:3px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);white-space:nowrap;font-variant-numeric:tabular-nums}
.phvid-tl-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px}
.phvid-tl-selected{margin-top:6px;padding:5px 7px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);font-size:11px;line-height:1.5;color:var(--dsw-alias-label-primary);word-break:break-word}
.phvid-tl-frames{margin-top:10px}
.phvid-tl-framegrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:6px;margin-top:5px}
.phvid-tl-framecard{margin:0;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;overflow:hidden;background:var(--dsw-alias-bg-layer-2);min-width:0}
.phvid-tl-framecard img{display:block;width:100%;height:74px;object-fit:cover;background:var(--dsw-alias-bg-layer-1)}
.phvid-tl-framecap{display:flex;flex-direction:column;gap:2px;padding:3px 5px 4px;font-size:10px;color:var(--dsw-alias-label-secondary)}
.phvid-tl-frametime{font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.phvid-tl-framelinks{display:flex;gap:8px;align-items:center}
.phvid-tl-framelinks .phimg-link{font-size:10px}
.phvid-modal{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;padding:20px}
.phvid-modal-card{max-width:min(1100px,96vw);max-height:92vh;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;overflow:hidden;box-shadow:0 18px 60px rgba(0,0,0,.45)}
.phvid-modal-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.phvid-modal-title{font-size:13px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.phvid-modal-media{display:block;max-width:100%;max-height:calc(92vh - 120px);width:auto;height:auto;object-fit:contain;background:#000;margin:0 auto}
.phvid-modal-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 10px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;flex-wrap:wrap;word-break:break-all}
.phvid-vfx{margin-top:10px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);min-width:0}
.phvid-vfx-preview{margin-top:6px;padding:6px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);font-size:11px;line-height:1.5;display:flex;flex-direction:column;gap:3px;min-width:0}
.phvid-vfx-title{font-weight:600;color:var(--dsw-alias-label-primary);word-break:break-word}
.phvid-vfx-line{color:var(--dsw-alias-label-secondary);word-break:break-word;overflow-wrap:anywhere}
.phvid-vfx-line b{color:var(--dsw-alias-label-primary);font-weight:500}
.phvid-vfx-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px}
.phvid-vfx-current{margin-top:6px;padding:5px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px dashed var(--dsw-alias-border-l1);font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary);word-break:break-word;overflow-wrap:anywhere}
.phvid-vfx-current b{color:var(--dsw-alias-label-primary);font-weight:500}
.phvid-sync{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;font-variant-numeric:tabular-nums}
.phvid-sync.error{color:var(--dsw-alias-state-error-primary)}
.phvid-project-row{display:flex;align-items:stretch;gap:4px;min-width:0}
.phvid-project-row>.phvid-project-btn{flex:1;min-width:0;width:auto}
.phvid-project-row-actions{display:flex;flex-direction:column;gap:3px;flex:none}
.phvid-feehint{margin-top:6px;padding:6px 8px;border-radius:6px;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.phvid-char-ref{display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-top:6px;padding:6px;border:1px dashed var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-2)}
.phvid-char-refthumb{display:block;width:72px;height:72px;object-fit:cover;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);flex:none}
.phvid-char-refempty{display:flex;align-items:center;justify-content:center;text-align:center;font-size:10px;color:var(--dsw-alias-label-secondary);padding:4px;width:72px;height:72px;border-radius:5px;border:1px dashed var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);box-sizing:border-box;flex:none}
.phvid-char-refbody{flex:1;min-width:150px;display:flex;flex-direction:column;gap:4px}
.phvid-char-refrow{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.phvid-char-refrow>.phimg-select{flex:1;min-width:110px;width:auto}
.phvid-addchar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;padding:6px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.phvid-addchar>.phimg-input{flex:1;min-width:100px;height:27px;font-size:11px}
.phvid-addchar>.phimg-select{flex:1;min-width:120px;width:auto;height:27px;font-size:11px}
.phvid-clip-audio{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;padding:5px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);font-size:11px}
.phvid-clip-audio>.phvid-audio-volume{width:74px;flex:none;height:26px;font-size:11px;padding:0 6px}
.phvid-clip-audio label{display:inline-flex;align-items:center;gap:3px;white-space:nowrap}
.phvid-tts{margin-top:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;padding:0 8px 8px;background:var(--dsw-alias-bg-base)}
.phvid-tts>summary{padding:7px 0;cursor:pointer;user-select:none;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.phvid-tts[open]>summary{border-bottom:1px solid var(--dsw-alias-border-l1);margin-bottom:6px}
.phvid-duration-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;padding:6px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);font-size:11px}
.phvid-duration-row>.phimg-input{width:84px;flex:none;height:26px;font-size:11px;padding:0 6px}
@media (max-width:480px){.phvid-grid3{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
@media (max-width:400px){.phvid-tl,.phvid-vfx{padding:6px}.phvid-tl-controls{gap:3px}.phvid-tl-controls .phimg-btn{padding:0 6px}.phvid-tl-time{margin-left:0;width:100%}.phvid-tl-video{max-height:180px;min-height:110px}.phvid-tl-framegrid{grid-template-columns:repeat(auto-fill,minmax(92px,1fr))}.phvid-tl-playhead-label{font-size:8px}.phvid-vfx .phvid-grid3{grid-template-columns:minmax(0,1fr)}.phvid-project-row{flex-wrap:wrap}.phvid-project-row-actions{flex-direction:row}.phvid-clip-audio>.phvid-audio-volume{width:64px}.phvid-char-refthumb,.phvid-char-refempty{width:56px;height:56px}}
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
        videoBaseUrl: view.videoBaseUrl || '',
        videoModel: view.videoModel || 'muse-video-2.0',
        videoOutputDir: view.videoOutputDir || '',
        videoDefaultDuration: String(view.videoDefaultDuration == null ? 6 : view.videoDefaultDuration),
        videoDefaultAspect: view.videoDefaultAspect || '16:9',
        videoDefaultResolution: view.videoDefaultResolution || '1080p',
        videoPricePerSecond: String(view.videoPricePerSecond == null ? 0.15 : view.videoPricePerSecond),
        ttsModel: view.ttsModel || 'tts-1',
        ttsVoice: view.ttsVoice || 'alloy',
        ffmpegPath: view.ffmpegPath || '',
        ffprobePath: view.ffprobePath || '',
        videoApiKey: '',
      }
    }

    function SettingsPage() {
      const [loaded, setLoaded] = useState(false)
      const [view, setView] = useState(null)
      const [form, setForm] = useState(null)
      const [models, setModels] = useState([])
      const [videoModels, setVideoModels] = useState([])
      const [videoStatus, setVideoStatus] = useState(null)
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const [error, setError] = useState('')
      const [update, setUpdate] = useState(null)
      const [updateChecked, setUpdateChecked] = useState(false)
      const [lastUpdate, setLastUpdate] = useState(null)
      const [installed, setInstalled] = useState(null)
      const [videoProjects, setVideoProjects] = useState([])
      const [confirmClear, setConfirmClear] = useState(false)
      const [confirmClearVideo, setConfirmClearVideo] = useState(false)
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
            setInstalled(value.installed || null)
            setVideoStatus(value.video && value.video.ffmpeg ? value.video.ffmpeg : null)
            setLoaded(true)
            if (value.settings.baseUrl && value.settings.keyConfigured) {
              api('settings.test', { baseUrl: value.settings.baseUrl }).then(testResult => {
                if (!cancelled && testResult && Array.isArray(testResult.models)) setModels(testResult.models)
              }).catch(() => {})
            }
            api('video.projects.list', { sessionId: '', all: true }).then(rows => {
              if (!cancelled && Array.isArray(rows)) setVideoProjects(rows)
            }).catch(() => {})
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
        if (!draftValid(form) || needsFreshKey(form) || needsFreshVideoKey(form)) return undefined
        const timer = setTimeout(() => {
          const current = formRef.current
          if (!current || !draftValid(current) || needsFreshKey(current) || needsFreshVideoKey(current)) return
          if (autoSignature(current) === lastAutoSavedRef.current) return
          persistSnapshot(current, { clearKey: false }).catch(() => {})
        }, 800)
        return () => clearTimeout(timer)
      }, [form, loaded, view && view.baseUrl, view && view.keyConfigured, view && view.videoBaseUrl, view && view.videoKeyConfigured, view && view.videoCredentialFallback])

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
          videoBaseUrl: String(value.videoBaseUrl || '').trim(),
          videoModel: String(value.videoModel || '').trim(),
          videoOutputDir: String(value.videoOutputDir || '').trim(),
          videoDefaultDuration: String(value.videoDefaultDuration),
          videoDefaultAspect: value.videoDefaultAspect,
          videoDefaultResolution: value.videoDefaultResolution,
          videoPricePerSecond: String(value.videoPricePerSecond),
          ttsModel: String(value.ttsModel || '').trim(),
          ttsVoice: String(value.ttsVoice || '').trim(),
          ffmpegPath: String(value.ffmpegPath || '').trim(),
          ffprobePath: String(value.ffprobePath || '').trim(),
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
        const videoBase = String(value.videoBaseUrl || '').trim()
        if (!base && !videoBase) return false
        if (base) {
          let url
          try {
            url = new URL(base)
          } catch {
            return false
          }
          if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
          if (url.username || url.password || url.search || url.hash) return false
        }
        if (!String(value.generateModel || '').trim()) return false
        if (!String(value.outputDir || '').trim()) return false
        if (videoBase) {
          let videoUrl
          try {
            videoUrl = new URL(videoBase)
          } catch {
            return false
          }
          if (videoUrl.protocol !== 'http:' && videoUrl.protocol !== 'https:') return false
          if (videoUrl.username || videoUrl.password || videoUrl.search || videoUrl.hash) return false
        }
        if (!String(value.videoModel || '').trim()) return false
        if (!String(value.videoOutputDir || '').trim()) return false
        const videoDuration = Number(value.videoDefaultDuration)
        if (!Number.isFinite(videoDuration) || videoDuration < 4 || videoDuration > 30) return false
        if (!String(value.videoDefaultAspect || '').trim()) return false
        if (!String(value.videoDefaultResolution || '').trim()) return false
        const videoPrice = Number(value.videoPricePerSecond)
        if (!Number.isFinite(videoPrice) || videoPrice <= 0 || videoPrice > 100) return false
        return true
      }

      function needsFreshKey(value) {
        if (!value || !view || !view.keyConfigured) return false
        if (String(value.apiKey || '').trim()) return false
        const nextOrigin = originOf(value.baseUrl)
        const savedOrigin = originOf(view.baseUrl)
        return Boolean(nextOrigin && savedOrigin && nextOrigin !== savedOrigin)
      }

      function needsFreshVideoKey(value) {
        if (!value || !view || !view.videoKeyConfigured || view.videoCredentialFallback) return false
        if (String(value.videoApiKey || '').trim()) return false
        const nextBase = String(value.videoBaseUrl || '').trim()
        if (!nextBase) return false
        const savedBase = String(view.videoBaseUrl || '').trim()
        if (!savedBase) return false
        const nextOrigin = originOf(nextBase)
        const savedOrigin = originOf(savedBase)
        return Boolean(nextOrigin && savedOrigin && nextOrigin !== savedOrigin)
      }

      function persistSnapshot(snapshot, options = {}) {
        const source = snapshot || formRef.current
        const typedKey = String(source.apiKey || '').trim()
        const typedVideoKey = String(source.videoApiKey || '').trim()
        const payload = {
          baseUrl: String(source.baseUrl || '').trim(),
          generateModel: String(source.generateModel || '').trim(),
          editModel: String(source.editModel || '').trim(),
          outputDir: String(source.outputDir || '').trim(),
          defaultSize: source.defaultSize,
          defaultQuality: source.defaultQuality,
          defaultCount: Number(source.defaultCount) || 1,
          videoBaseUrl: String(source.videoBaseUrl || '').trim(),
          videoModel: String(source.videoModel || '').trim(),
          videoOutputDir: String(source.videoOutputDir || '').trim(),
          videoDefaultDuration: Number(source.videoDefaultDuration) || 6,
          videoDefaultAspect: source.videoDefaultAspect || '16:9',
          videoDefaultResolution: source.videoDefaultResolution || '1080p',
          videoPricePerSecond: Number(source.videoPricePerSecond) || 0.15,
          ttsModel: String(source.ttsModel || '').trim(),
          ttsVoice: String(source.ttsVoice || '').trim(),
          ffmpegPath: String(source.ffmpegPath || '').trim(),
          ffprobePath: String(source.ffprobePath || '').trim(),
        }
        if (typedKey) payload.apiKey = typedKey
        if (typedVideoKey) payload.videoApiKey = typedVideoKey
        const run = saveChainRef.current.then(async () => {
          setSaveStatus({ state: 'saving', message: '' })
          const value = await api('settings.save', payload)
          setView(value)
          setConfirmClear(false)
          setConfirmClearVideo(false)
          if (typedKey || typedVideoKey) {
            applyForm(current => {
              let next = current
              if (options.clearKey === true && typedKey && String(current.apiKey || '').trim() === typedKey) {
                next = { ...next, apiKey: '' }
              }
              if (options.clearKey === true && typedVideoKey && String(current.videoApiKey || '').trim() === typedVideoKey) {
                next = { ...next, videoApiKey: '' }
              }
              if (next.keyOriginMismatch) next = { ...next, keyOriginMismatch: false, keyConfigured: true }
              if (next.videoKeyOriginMismatch) next = { ...next, videoKeyOriginMismatch: false, videoKeyConfigured: true }
              return next
            })
          } else if (formRef.current && (formRef.current.keyOriginMismatch || formRef.current.videoKeyOriginMismatch)) {
            applyForm(current => ({ ...current, keyOriginMismatch: false, videoKeyOriginMismatch: false }))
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
        if (!current || !draftValid(current) || needsFreshKey(current) || needsFreshVideoKey(current)) return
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

      function saveVideoApiKeyOnBlur() {
        const current = formRef.current
        if (!current) return
        if (!String(current.videoApiKey || '').trim()) return
        if (!draftValid(current) || needsFreshKey(current)) return
        persistSnapshot(current, { clearKey: true }).catch(() => {})
      }

      function saveVideoOutputDirOnBlur() {
        const current = formRef.current
        if (!current || !draftValid(current) || needsFreshKey(current) || needsFreshVideoKey(current)) return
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
          try {
            const statusValue = await api('status')
            setVideoStatus(statusValue && statusValue.video && statusValue.video.ffmpeg ? statusValue.video.ffmpeg : null)
          } catch {}
          setNotice({ kind: 'ok', text: '设置已保存。之后的图片与视频请求会使用新的地址、模型、密钥和文件夹。' })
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

      async function testVideoConnection() {
        await run('testVideo', async () => {
          setNotice(null)
          const snapshot = formRef.current || form
          const payload = {}
          const videoBase = String(snapshot.videoBaseUrl || '').trim()
          if (videoBase) payload.videoBaseUrl = videoBase
          const typedKey = String(snapshot.videoApiKey || '').trim()
          if (typedKey) payload.videoApiKey = typedKey
          const value = await api('settings.testVideo', payload)
          setVideoModels(Array.isArray(value.models) ? value.models : [])
          let saveNote = ''
          let saveFailed = false
          if (draftValid(snapshot) && !needsFreshKey(snapshot) && !needsFreshVideoKey(snapshot)) {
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

      async function chooseVideoOutputFolder() {
        if (!pickDirectory) {
          setError('当前 DSH 环境没有提供文件夹选择器，请直接在输入框填写路径。')
          return
        }
        setBusy('pickVideo')
        setError('')
        try {
          const picked = await pickDirectory()
          if (typeof picked === 'string' && picked.trim()) {
            const next = { ...(formRef.current || form), videoOutputDir: picked.trim() }
            applyForm(next)
            if (draftValid(next) && !needsFreshKey(next) && !needsFreshVideoKey(next)) {
              await persistSnapshot(next, { clearKey: false })
            }
          }
        } catch (pickError) {
          setError('选择文件夹失败：' + messageOf(pickError))
        } finally {
          setBusy('')
        }
      }

      async function refreshVideoProjectList() {
        const rows = await api('video.projects.list', { sessionId: '', all: true })
        if (Array.isArray(rows)) setVideoProjects(rows)
        return rows
      }

      async function relocateVideoProject(item, mode) {
        if (!item || !item.id || busy) return
        setError('')
        const title = item.title || item.id
        const current = String(((formRef.current || form) || {}).videoOutputDir || '').trim()
        let folder = ''
        let targetMode = 'default'
        if (mode === 'pick') {
          if (!pickDirectory) {
            setError('当前 DSH 环境没有提供文件夹选择器，可以先使用“移动到默认位置”，或在“视频工坊 → 新建项目”里指定位置。')
            return
          }
          setBusy('pickRelocate')
          try {
            const picked = await pickDirectory()
            if (typeof picked === 'string' && picked.trim()) {
              folder = picked.trim()
              targetMode = 'custom'
            }
          } catch (pickError) {
            setError('选择文件夹失败：' + messageOf(pickError))
          } finally {
            setBusy('')
          }
          if (!folder) return
        }
        if (targetMode === 'default' && !current) {
          setError('请先填写“项目默认位置（视频输出文件夹）”。')
          return
        }
        const lines = targetMode === 'default'
          ? ['将项目「' + title + '」移动到默认项目位置：', current, '', '会在其中创建独立项目文件夹，项目全部素材与成片会一起移动。进行中的视频任务需要先等待结束。']
          : ['将项目「' + title + '」移动到新文件夹：', folder, '', '项目全部素材与成片会一起移动；目标文件夹必须为空或尚未创建。进行中的视频任务需要先等待结束。']
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(lines.join('\n'))) return
        await run('relocate:' + item.id + ':' + mode, async () => {
          setNotice(null)
          const body = targetMode === 'default'
            ? { projectId: item.id, mode: 'default' }
            : { projectId: item.id, mode: 'custom', folder }
          const result = await api('video.project.relocate', body)
          await refreshVideoProjectList().catch(() => {})
          setNotice({
            kind: 'ok',
            text: '项目「' + title + '」位置已' + (result && result.relocated === false ? '保持' : '更新') + '为：' + ((result && result.folder) || folder || current),
          })
        })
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

      async function clearVideoKey() {
        if (!confirmClearVideo) {
          setConfirmClearVideo(true)
          return
        }
        await run('clearVideo', async () => {
          setNotice(null)
          const value = await api('settings.clearVideoKey')
          setView(value)
          applyForm(current => ({ ...current, videoApiKey: '', videoKeyConfigured: false, videoKeyOriginMismatch: false }))
          setConfirmClearVideo(false)
          setSaveStatus({ state: 'idle', message: '' })
          setNotice({ kind: 'ok', text: '已清除保存的视频 API Key。' })
        })
      }

      async function checkUpdate() {
        await run('check', async () => {
          setNotice(null)
          const value = await api('update.check')
          setUpdate(value)
          setUpdateChecked(true)
          if (value && value.installed) setInstalled(value.installed)
          if (value && value.lastUpdate) setLastUpdate(value.lastUpdate)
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
          try {
            const fresh = await api('status')
            if (fresh && fresh.installed) setInstalled(fresh.installed)
            if (fresh && fresh.update) setLastUpdate(fresh.update)
          } catch {}
        } catch (upgradeError) {
          setError(messageOf(upgradeError) + '\n升级过程中插件可能已被卸载重载；如果界面没有刷新，请重新打开设置查看版本。')
          try {
            const value = await api('update.state')
            if (value) setLastUpdate(value)
            const fresh = await api('status')
            if (fresh && fresh.installed) setInstalled(fresh.installed)
          } catch {}
        } finally {
          setBusy('')
        }
      }

      if (!loaded) {
        return h('div', { className: 'phimg-settings' }, h('style', null, CSS), h('p', { className: 'phimg-muted' }, '正在读取图片与视频设置…'))
      }
      if (!form || !view) {
        return h('div', { className: 'phimg-settings' }, h('style', null, CSS),
          h('h2', null, '图片与视频'),
          h(Banner, { kind: 'error', text: error || '图片与视频设置无法加载。' }),
        )
      }

      const hasStoredKey = Boolean(view.keyConfigured)
      const videoKeyStored = Boolean(view.videoKeyConfigured)
      const videoAspects = Array.isArray(view.videoAspects) && view.videoAspects.length ? view.videoAspects : ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
      const videoResolutions = Array.isArray(view.videoResolutions) && view.videoResolutions.length ? view.videoResolutions : ['720p', '1080p', 'auto']
      const ffmpegStatus = videoStatus && typeof videoStatus === 'object' ? videoStatus : null
      const ffmpegText = ffmpegStatus
        ? ffmpegStatus.available
          ? 'FFmpeg 可用' + (ffmpegStatus.version ? '：' + ffmpegStatus.version : '') + (ffmpegStatus.ffmpeg ? '\nffmpeg：' + ffmpegStatus.ffmpeg : '') + (ffmpegStatus.ffprobe ? '\nffprobe：' + ffmpegStatus.ffprobe : '')
          : 'FFmpeg / FFprobe 不可用，视频渲染和字幕烧录会失败：' + (ffmpegStatus.error || '未找到可执行文件') + '。可填写上面的 FFmpeg / FFprobe 路径后保存，再打开“视频工坊”重试。'
        : '尚未读取 FFmpeg 状态。'
      const videoKeyHint = videoKeyStored
        ? '已保存到 DSH 凭据服务；界面不会读回明文。留空表示保持不变。' + (view.videoCredentialFallback ? '当前沿用图片服务的密钥。' : '')
        : (needsFreshVideoKey(form) || form.videoKeyOriginMismatch
          ? '视频服务地址主机已变化，需要重新输入该服务的视频 API Key。'
          : '仅保存在本机 DSH 凭据中；视频服务与图片服务同地址时可留空沿用图片密钥。')
      const videoModelInList = videoModels.includes(form.videoModel)
      const latest = update && update.latest ? update.latest : null
      const installedInfo = installed && installed.installed ? installed : (update && update.installed && update.installed.installed ? update.installed : null)
      const installedVersion = installedInfo && installedInfo.version ? String(installedInfo.version) : ''
      const runningVersion = view.pluginVersion ? String(view.pluginVersion) : ''
      const versionMismatch = Boolean(installedVersion && runningVersion && installedVersion !== runningVersion)
      const installModeLabel = installedInfo && installedInfo.mode === 'git'
        ? 'GitHub（固定提交）'
        : installedInfo && installedInfo.mode === 'registry'
          ? 'npm 源'
          : (installedInfo && installedInfo.mode ? String(installedInfo.mode) : '检查后显示')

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
          h('h2', null, '图片与视频'),
          h('p', { className: 'phimg-muted' }, '连接你自己的 new-api 图片与视频服务。图片生成结果保存到图片文件夹，可在右侧“图片画布”中修改已有图片；视频项目按项目保存到视频文件夹，可在右侧“视频工坊”中完成脚本分镜、视频生成、剪辑配音与本地渲染。'),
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
          h('h3', null, '视频生成与剪辑'),
          h('p', { className: 'phimg-muted' }, '用于右侧“视频工坊”的脚本分镜、分镜图、视频片段、剪辑与配音。视频服务可以复用图片服务的地址与密钥。'),
          h(Field, { label: '视频服务地址', hint: '填到 /v1，例如 https://your-new-api.example.com/v1；填根地址时插件会自动补 /v1。留空则沿用上面的图片服务地址（' + (view.baseUrl || '尚未填写') + '）。' },
            h('input', { className: 'phimg-input', type: 'url', value: form.videoBaseUrl, onChange: setField('videoBaseUrl'), onBlur: flushAutoSaveOnBlur, placeholder: 'https://your-new-api.example.com/v1', spellCheck: false, 'aria-label': '视频服务地址' }),
          ),
          h(Field, { label: '视频 API Key', hint: videoKeyHint },
            h('input', { className: 'phimg-input', type: 'password', value: form.videoApiKey, onChange: setField('videoApiKey'), onBlur: saveVideoApiKeyOnBlur, placeholder: videoKeyStored ? '已配置（留空保持不变）' : '粘贴视频服务 API Key（可与图片共用）', autoComplete: 'off', spellCheck: false, 'aria-label': '视频 API Key' }),
          ),
          h('div', { className: 'phimg-grid' },
            h(Field, { label: '视频模型', hint: videoModels.length ? '可以直接输入，或从下方已读取的模型下拉选择。' : '可以直接输入，或点击“检测视频连接 / 获取模型”。' },
              h('input', { className: 'phimg-input', value: form.videoModel, onChange: setField('videoModel'), onBlur: flushAutoSaveOnBlur, placeholder: '例如 muse-video-2.0', spellCheck: false, 'aria-label': '视频模型' }),
              videoModels.length
                ? h('select', {
                  className: 'phimg-select',
                  style: { marginTop: '6px' },
                  value: videoModelInList ? form.videoModel : '',
                  'aria-label': '视频模型：从已读取的模型中选择',
                  onChange: event => {
                    if (event.target.value) applyForm(current => ({ ...current, videoModel: event.target.value }))
                  },
                  onBlur: flushAutoSaveOnBlur,
                },
                  videoModelInList ? null : h('option', { value: '' }, '从已读取的模型中选择…'),
                  videoModels.map(id => h('option', { key: id, value: id }, id)),
                )
                : null,
            ),
            h('div', { className: 'phimg-field' },
              h('span', null, '项目默认位置（视频输出文件夹）'),
              h('div', { className: 'phimg-pick-row' },
                h('input', { className: 'phimg-input', value: form.videoOutputDir, onChange: setField('videoOutputDir'), onBlur: saveVideoOutputDirOnBlur, placeholder: '例如 D:\\Videos\\ph-dsh-image', spellCheck: false, 'aria-label': '视频输出文件夹' }),
                h('button', { className: 'phimg-btn', type: 'button', onClick: chooseVideoOutputFolder, disabled: Boolean(busy) }, busy === 'pickVideo' ? '选择中…' : '选择文件夹'),
              ),
              h('span', { className: 'phimg-muted' }, '这是新建项目时的默认保存位置（每个项目会在其中自动建立独立子文件夹；也可在“新建项目”里指定其他文件夹）。修改这里只影响之后新建的项目，不会自动移动已有项目——已有项目可在下方逐个移动。每个项目的全部素材与成片都保存在各自项目文件夹的 images（分镜图）/ clips（视频片段）/ audio（音频）/ inputs（上传素材）/ frames（缩略图、波形、抽帧）/ renders / final（成片）子目录中。'),
            ),
          ),
          h('div', { className: 'phimg-field', style: { marginTop: '12px' } },
            h('span', null, '项目位置管理（已有项目）'),
            h('span', { className: 'phimg-muted' }, '可以在这里把已有视频项目移动到默认项目位置，或选择一个新的空文件夹作为项目的新位置。移动时项目文件夹里的全部素材与成片会一起移动，工程记录和输出路径会自动更新；项目还有正在进行的视频任务时需要等任务结束后再移动。'),
            h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '6px' } },
              h('button', {
                className: 'phimg-btn phimg-btn-sm',
                type: 'button',
                disabled: Boolean(busy),
                onClick: () => { run('refreshProjects', async () => { await refreshVideoProjectList() }) },
              }, busy === 'refreshProjects' ? '刷新中…' : '刷新项目列表'),
              h('span', { className: 'phimg-muted' }, videoProjects.length ? '共 ' + videoProjects.length + ' 个项目（包含其他对话中创建的项目）' : '还没有视频项目'),
            ),
            videoProjects.length
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' } },
                  videoProjects.map(item => {
                    const relocatingDefault = busy === 'relocate:' + item.id + ':default'
                    const relocatingPick = busy === 'relocate:' + item.id + ':pick'
                    return h('div', { key: item.id, style: { border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '7px', padding: '8px 10px' } },
                      h('div', { style: { fontWeight: 600, fontSize: '12px' } }, item.title || '未命名视频'),
                      h('div', { className: 'phimg-muted', style: { fontSize: '11px', wordBreak: 'break-all', margin: '2px 0 6px' } }, item.folder || ''),
                      h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                        h('button', {
                          className: 'phimg-btn phimg-btn-sm',
                          type: 'button',
                          onClick: () => relocateVideoProject(item, 'default'),
                          disabled: Boolean(busy),
                          title: '移动到上面设置的“项目默认位置（视频输出文件夹）”下，自动建立独立子文件夹',
                        }, relocatingDefault ? '移动中…' : '移动到默认位置'),
                        h('button', {
                          className: 'phimg-btn phimg-btn-sm',
                          type: 'button',
                          onClick: () => relocateVideoProject(item, 'pick'),
                          disabled: Boolean(busy),
                          title: '选择一个新的空文件夹作为该项目的新位置',
                        }, relocatingPick ? '移动中…' : '选择新文件夹…'),
                      ),
                    )
                  }),
                )
              : null,
          ),
          h('div', { className: 'phimg-grid-3' },
            h(Field, { label: '默认时长（秒）' },
              h('input', { className: 'phimg-input', type: 'number', min: 4, max: 30, step: 1, value: form.videoDefaultDuration, onChange: setField('videoDefaultDuration'), onBlur: flushAutoSaveOnBlur, 'aria-label': '默认时长（秒）' }),
            ),
            h(Field, { label: '默认画幅' },
              h('select', { className: 'phimg-select', value: form.videoDefaultAspect, onChange: setField('videoDefaultAspect'), onBlur: flushAutoSaveOnBlur, 'aria-label': '默认画幅' },
                videoAspects.map(item => h('option', { key: item, value: item }, item)),
              ),
            ),
            h(Field, { label: '默认清晰度' },
              h('select', { className: 'phimg-select', value: form.videoDefaultResolution, onChange: setField('videoDefaultResolution'), onBlur: flushAutoSaveOnBlur, 'aria-label': '默认清晰度' },
                videoResolutions.map(item => h('option', { key: item, value: item }, item)),
              ),
            ),
          ),
          h(Field, { label: '每秒单价（美元）', hint: '用于估算视频费用，默认 0.15 美元/秒；实际以 new-api 账单为准。' },
            h('input', { className: 'phimg-input', type: 'number', min: 0.00001, max: 100, step: 0.01, value: form.videoPricePerSecond, onChange: setField('videoPricePerSecond'), onBlur: flushAutoSaveOnBlur, 'aria-label': '每秒单价（美元）' }),
          ),
          h('div', { className: 'phimg-grid' },
            h(Field, { label: 'TTS 配音模型', hint: '用于 /audio/speech 配音，可留默认。需要情绪/语气说明（instructions）时请使用支持该字段的模型，例如 gpt-4o-mini-tts。' },
              h('input', { className: 'phimg-input', value: form.ttsModel, onChange: setField('ttsModel'), onBlur: flushAutoSaveOnBlur, placeholder: 'tts-1 或 gpt-4o-mini-tts', spellCheck: false, 'aria-label': 'TTS 配音模型' }),
            ),
            h(Field, { label: 'TTS 音色', hint: '默认音色，例如 alloy、echo、nova、shimmer、coral；旁白与不同角色可在视频工坊的配音里分别选择不同音色与情绪。' },
              h('input', { className: 'phimg-input', value: form.ttsVoice, onChange: setField('ttsVoice'), onBlur: flushAutoSaveOnBlur, placeholder: 'alloy', spellCheck: false, 'aria-label': 'TTS 音色' }),
            ),
          ),
          h('div', { className: 'phimg-grid' },
            h(Field, { label: 'FFmpeg 路径', hint: '可选；留空使用插件自带的 ffmpeg。' },
              h('input', { className: 'phimg-input', value: form.ffmpegPath, onChange: setField('ffmpegPath'), onBlur: flushAutoSaveOnBlur, placeholder: '留空使用内置 ffmpeg', spellCheck: false, 'aria-label': 'FFmpeg 路径' }),
            ),
            h(Field, { label: 'FFprobe 路径', hint: '可选；留空使用插件自带的 ffprobe。' },
              h('input', { className: 'phimg-input', value: form.ffprobePath, onChange: setField('ffprobePath'), onBlur: flushAutoSaveOnBlur, placeholder: '留空使用内置 ffprobe', spellCheck: false, 'aria-label': 'FFprobe 路径' }),
            ),
          ),
          h('div', { className: 'phimg-actions' },
            h('button', { className: 'phimg-btn', type: 'button', onClick: testVideoConnection, disabled: Boolean(busy) }, busy === 'testVideo' ? '检测中…' : '检测视频连接 / 获取模型'),
            videoKeyStored || view.videoKeyOriginMismatch || form.videoKeyOriginMismatch || needsFreshVideoKey(form)
              ? h('button', { className: 'phimg-btn phimg-btn-danger', type: 'button', onClick: clearVideoKey, disabled: Boolean(busy) }, confirmClearVideo ? '再次点击确认清除' : '清除已保存的视频密钥')
              : null,
            videoModels.length ? h('span', { className: 'phimg-muted' }, '已读取 ' + videoModels.length + ' 个模型') : null,
            h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: save, disabled: Boolean(busy) }, busy === 'save' ? '保存中…' : '保存设置'),
          ),
          h(Banner, {
            kind: 'warn',
            text: view.videoKeyOriginMismatch
              ? '视频服务地址主机与保存视频密钥时不同，需要重新输入视频 API Key 或清除旧密钥。'
              : (needsFreshVideoKey(form) ? '视频服务地址主机已变化，需要重新输入视频 API Key 后才会保存。' : ''),
          }),
          h(Banner, { kind: ffmpegStatus ? (ffmpegStatus.available ? 'ok' : 'warn') : 'warn', text: ffmpegText }),
          h('p', { className: 'phimg-muted', style: { marginTop: '8px' } }, '视频 API Key：' + (videoKeyStored ? '已配置' : '未配置') + (view.videoCredentialFallback ? '（当前沿用图片服务的密钥）' : '') + '；界面不会读回明文。修改会自动保存；视频片段生成、TTS 配音与图片生成会调用 new-api 接口，由你配置的 new-api 账户按量计费（实际以 new-api 账单为准），插件本身不收费；只有明确点击并确认后才会提交。'),
        ),

        h('section', { className: 'phimg-card' },
          h('h3', null, '插件更新'),
          h('dl', { className: 'phimg-meta' },
            h('dt', null, '插件版本'), h('dd', null,
              installedVersion
                ? (versionMismatch
                    ? installedVersion + '（当前运行 ' + (runningVersion || '未知') + '，刷新页面或重启 DSH 后生效）'
                    : installedVersion)
                : (view.pluginVersion || '未知'),
            ),
            h('dt', null, '当前 DSH'), h('dd', null, view.dshVersion || '未能识别'),
            h('dt', null, '安装方式'), h('dd', null, installModeLabel),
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
          update && update.reason && updateChecked && (!latest || latest.newer) ? h(Banner, { kind: 'warn', text: update.reason }) : null,
          lastUpdate ? h(Banner, {
            kind: lastUpdate.status === 'failed' ? 'error' : lastUpdate.status === 'applied' ? 'ok' : 'warn',
            text: '上次更新状态：' + lastUpdate.status + (lastUpdate.targetVersion ? ' → ' + lastUpdate.targetVersion : '') + (lastUpdate.result && lastUpdate.result.message ? '\n' + lastUpdate.result.message : ''),
          }) : null,
          h('div', { className: 'phimg-actions' },
            h('button', { className: 'phimg-btn', type: 'button', onClick: checkUpdate, disabled: Boolean(busy), title: '向 GitHub 查询最新发布；网络较慢时可能需要几十秒' }, busy === 'check' ? '检查中…' : '检查更新'),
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
          const label = this.props && this.props.label ? this.props.label : '图片'
          return h('div', { className: 'phimg-fallback', role: 'alert' },
            label + '插件界面出错：' + messageOf(this.state.error) + '。请刷新页面或在设置中查看插件状态。',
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

    const VIDEO_STAGE_DEFS = [
      ['draft', '草稿'],
      ['script_approved', '脚本已确认'],
      ['images_ready', '图片待确认'],
      ['images_approved', '图片已确认'],
      ['clips_in_progress', '视频生成中'],
      ['clips_ready', '片段就绪'],
      ['rendered', '已出片'],
    ]
    const SYNC_POLL_MS = 1750
    const SYNC_LIST_EVERY = 4
    const VIDEO_MODE_DEFS = [
      ['image_to_video', '图生视频（默认，以分镜图为首帧）'],
      ['text_to_video', '文生视频（仅使用提示词）'],
      ['first_last', '首尾帧（需要尾帧图片）'],
      ['reference', '参考视频（需要参考视频素材）'],
      ['edit', '定向编辑视频（需要源视频素材）'],
      ['extend', '延长视频（需要源视频素材）'],
    ]
    const VIDEO_ASPECT_OPTIONS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
    const VIDEO_RESOLUTION_OPTIONS = ['720p', '1080p', 'auto']
    const VIDEO_REASON_TEXT = {
      'existing-ready': '已有就绪片段，跳过',
      'active-task': '已有进行中的任务，跳过',
      'image-not-ready': '分镜图未就绪或已过期',
      'last-frame-required': '需要选择尾帧图片',
      'reference-video-required': '需要选择参考/源视频',
    }

    function cloneJson(value) {
      return value === null || value === undefined ? value : JSON.parse(JSON.stringify(value))
    }

    function formatBytes(bytes) {
      const n = Number(bytes) || 0
      if (n < 1024) return n + ' B'
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
      return (n / 1024 / 1024).toFixed(1) + ' MB'
    }

    function formatSeconds(value) {
      const n = Number(value)
      if (!Number.isFinite(n)) return '0'
      return String(Math.round(n * 100) / 100)
    }

    function phLocalClock(date) {
      const d = date instanceof Date ? date : new Date()
      const pad = value => String(value).padStart(2, '0')
      return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds())
    }

    const PLUGIN_FEE_HINT = '插件本身不收费；视频生成与 TTS 的费用由你配置的 new-api 账户产生，实际以 new-api 账单为准。'
    const PARALLEL_SHOTS_HINT = '多个镜头的视频会并行提交生成，完成后在本机按时间线合并/渲染成片。'
    const NATIVE_AUDIO_HINT = '视频片段自带原声会被保留并可调音量/静音；只有需要额外旁白/配音时才使用 TTS 或上传音频。'

    function phClamp(value, min, max) {
      const n = Number(value)
      if (!Number.isFinite(n)) return min
      return Math.min(max, Math.max(min, n))
    }

    function phFormatClock(value, decimals) {
      const n = Number(value)
      const safe = Number.isFinite(n) && n > 0 ? n : 0
      const digits = decimals == null ? 2 : Math.max(0, Math.min(3, Math.round(decimals)))
      const scale = Math.pow(10, digits)
      const units = Math.round(safe * scale)
      const whole = Math.floor(units / scale)
      const frac = units - whole * scale
      const minutes = Math.floor(whole / 60)
      const seconds = whole % 60
      const fracText = digits > 0 ? '.' + String(frac).padStart(digits, '0') : ''
      return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0') + fracText
    }

    function phTimelineDuration(timeline) {
      const n = timeline ? Number(timeline.duration) : 0
      return Number.isFinite(n) && n > 0 ? n : 0
    }

    function phFindClipAt(clips, time, total) {
      const list = Array.isArray(clips) ? clips : []
      if (!list.length) return null
      const last = list[list.length - 1]
      const fallbackTotal = (Number(last.offset) || 0) + (Number(last.duration) || 0)
      const limit = total == null ? fallbackTotal : total
      const t = phClamp(time, 0, Math.max(0, limit))
      for (const clip of list) {
        const offset = Number(clip.offset) || 0
        const duration = Math.max(0, Number(clip.duration) || 0)
        if (t >= offset && t < offset + duration) return clip
      }
      let candidate = null
      for (const clip of list) {
        if ((Number(clip.offset) || 0) <= t) candidate = clip
      }
      return candidate || last
    }

    function phTimelineSignature(timeline) {
      if (!timeline) return ''
      const clips = Array.isArray(timeline.clips) ? timeline.clips : []
      const tracks = Array.isArray(timeline.audioTracks) ? timeline.audioTracks : []
      return [
        'c:' + clips.map(clip => [clip.id, clip.mediaId, clip.url, clip.offset, clip.duration, clip.speed, clip.sourceStart, clip.sourceDuration, clip.kind, clip.volume == null ? 1 : clip.volume, clip.muted ? 1 : 0].join(':')).join(','),
        'a:' + tracks.map(track => [track.id, track.mediaId, track.url, track.start, track.duration, track.volume, track.loop ? 1 : 0].join(':')).join(','),
        't:' + (Number(timeline.duration) || 0) + ':' + (Number(timeline.fps) || 0),
      ].join('|')
    }

    function phTimelineAssetStatus(timeline) {
      const clips = timeline && Array.isArray(timeline.clips) ? timeline.clips : []
      const tracks = timeline && Array.isArray(timeline.audioTracks) ? timeline.audioTracks : []
      const waveReady = new Set()
      for (const clip of clips) if (clip.waveformUrl) waveReady.add(clip.mediaId)
      for (const track of tracks) if (track.waveformUrl) waveReady.add(track.mediaId)
      const videoClips = []
      const seenVideo = new Set()
      for (const clip of clips) {
        if (clip.kind !== 'video') continue
        if (!(Number(clip.mediaDuration) > 0.1)) continue
        if (seenVideo.has(clip.mediaId)) continue
        seenVideo.add(clip.mediaId)
        videoClips.push(clip)
      }
      const missingThumbs = videoClips.filter(clip => !(Array.isArray(clip.thumbnailUrls) && clip.thumbnailUrls.length))
      const missingWaves = new Set()
      for (const clip of videoClips) {
        if (!clip.hasAudio) continue
        if (!(Number(clip.mediaDuration) > 0.05)) continue
        if (!waveReady.has(clip.mediaId)) missingWaves.add(clip.mediaId)
      }
      let audioTargets = 0
      for (const track of tracks) {
        if (!(Number(track.duration) > 0.05)) continue
        audioTargets += 1
        if (!waveReady.has(track.mediaId)) missingWaves.add(track.mediaId)
      }
      const hasTargets = videoClips.length > 0 || audioTargets > 0
      const requestKey = [
        videoClips.map(clip => clip.mediaId + '@' + Math.round(Number(clip.mediaDuration || 0) * 100)).join(','),
        clips.filter(clip => clip.kind === 'video').map(clip => clip.mediaId + '#' + (clip.hasAudio ? 1 : 0)).join(','),
        tracks.map(track => track.mediaId + '@' + Math.round(Number(track.duration || 0) * 100)).join(','),
      ].join('|')
      return {
        hasTargets,
        missing: missingThumbs.length + missingWaves.size,
        missingThumbs: missingThumbs.length,
        missingWaves: missingWaves.size,
        thumbTargets: videoClips.length,
        audioTargets,
        requestKey,
      }
    }

    function phRulerTicks(total, zoom) {
      const span = Number(total)
      if (!(span > 0)) return []
      const z = Math.max(1, Number(zoom) || 1)
      const maxTicks = Math.max(4, Math.min(40, Math.round(6 * z)))
      const steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200]
      let step = steps[steps.length - 1]
      for (const candidate of steps) {
        if (span / candidate <= maxTicks) {
          step = candidate
          break
        }
      }
      const ticks = []
      const count = Math.floor(span / step + 1e-6)
      for (let index = 0; index <= count && ticks.length < 80; index += 1) {
        const at = index * step
        ticks.push({ at, label: phFormatClock(at, step < 0.1 ? 2 : step < 1 ? 1 : 0) })
      }
      if (!ticks.length || span - ticks[ticks.length - 1].at > step * 0.25) {
        ticks.push({ at: span, label: phFormatClock(span, 0) })
      }
      return ticks
    }

    function phTrimDragResult(clip, edge, deltaOutput) {
      const speed = Number(clip.speed) > 0 ? Number(clip.speed) : 1
      const oldStart = Number(clip.sourceStart) || 0
      const oldDuration = Number(clip.sourceDuration) || 0
      const mediaDuration = Number(clip.mediaDuration) || 0
      const minSource = Math.max(0.2, 0.1 * speed)
      const end = oldStart + oldDuration
      if (edge === 'left') {
        const minDur = Math.min(minSource, oldDuration)
        const maxStart = Math.max(0, end - Math.max(0.01, minDur))
        const newStart = phClamp(oldStart + deltaOutput * speed, 0, maxStart)
        return { start: newStart, duration: Math.max(0.01, end - newStart) }
      }
      const upper = mediaDuration > 0 ? Math.max(0.01, mediaDuration - oldStart) : Math.max(minSource, oldDuration) + Math.abs(deltaOutput * speed)
      const lower = Math.min(minSource, upper)
      const newDuration = phClamp(oldDuration + deltaOutput * speed, lower, upper)
      return { start: oldStart, duration: newDuration }
    }

    function phApplyTrimPreview(timeline, drag) {
      if (!timeline || !drag || !drag.clipId) return timeline
      const clips = Array.isArray(timeline.clips) ? timeline.clips : []
      const target = clips.find(clip => clip.id === drag.clipId)
      if (!target) return timeline
      const speed = Number(target.speed) > 0 ? Number(target.speed) : 1
      const trimmed = phTrimDragResult(target, drag.edge, Number(drag.deltaOutput) || 0)
      let offset = 0
      const nextClips = clips.map(clip => {
        if (clip.id !== target.id) {
          const copy = Object.assign({}, clip, { offset })
          offset += Math.max(0, Number(clip.duration) || 0)
          return copy
        }
        const duration = trimmed.duration / speed
        const copy = Object.assign({}, clip, {
          offset,
          duration,
          sourceStart: trimmed.start,
          sourceDuration: trimmed.duration,
          sourceEnd: trimmed.start + trimmed.duration,
        })
        offset += duration
        return copy
      })
      return Object.assign({}, timeline, { clips: nextClips, duration: offset })
    }

    function phRequestFrame(callback) {
      if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback)
      return setTimeout(() => callback(Date.now()), 16)
    }

    function phCancelFrame(id) {
      if (id === null || id === undefined) return
      if (typeof cancelAnimationFrame === 'function') {
        try { cancelAnimationFrame(id); return } catch {}
      }
      if (typeof clearTimeout === 'function') {
        try { clearTimeout(id) } catch {}
      }
    }

    function videoStageLabel(key) {
      const found = VIDEO_STAGE_DEFS.find(item => item[0] === key)
      return found ? found[1] : (key || '未知')
    }

    function isProjectBusy(project) {
      if (!project) return false
      const tasks = Array.isArray(project.tasks) ? project.tasks : []
      if (tasks.some(task => ['creating', 'queued', 'in_progress'].includes(task.status) || (task.status === 'completed' && !task.outputFile))) return true
      const shots = Array.isArray(project.shots) ? project.shots : []
      return shots.some(shot => shot.image && (shot.image.status === 'queued' || shot.image.status === 'running'))
    }

    function shotClipTask(project, shot) {
      const tasks = project && Array.isArray(project.tasks) ? project.tasks : []
      const clip = shot.clip || {}
      if (clip.taskRecordId) {
        const found = tasks.find(task => task.id === clip.taskRecordId)
        if (found) return found
      }
      const rows = tasks.filter(task => task.shotId === shot.id)
      return rows.length ? rows[rows.length - 1] : null
    }

    function shotImageUrl(project, shot) {
      const image = shot.image || {}
      if (image.status !== 'ready') return ''
      if (image.assetId) return '/ph-image/file/' + image.assetId
      if (image.mediaId && project && project.id) return '/ph-image/video-file/' + project.id + '/' + image.mediaId
      return ''
    }

    function imageStatusLabel(image) {
      const status = image && image.status ? image.status : 'none'
      if (status === 'ready') return '已就绪'
      if (status === 'queued') return '排队中'
      if (status === 'running') return '生成中'
      if (status === 'failed') return '失败'
      if (status === 'cancelled') return '已取消'
      return '未生成'
    }

    function clipStatusLabel(status) {
      if (status === 'ready') return '已就绪'
      if (status === 'creating') return '创建中'
      if (status === 'queued') return '排队中'
      if (status === 'in_progress') return '生成中'
      if (status === 'completed') return '已完成（等待下载）'
      if (status === 'failed') return '失败'
      if (status === 'create_unknown' || status === 'unknown') return '结果未知'
      if (status === 'cancelled') return '已取消'
      return '未生成'
    }

    function busyLabelOf(key) {
      switch (key) {
        case 'create': return '正在创建项目并生成脚本草稿…'
        case 'load': return '正在读取项目…'
        case 'saveScript': return '正在保存脚本…'
        case 'compile': return '正在重新编译提示词…'
        case 'approveScript': return '正在更新脚本确认状态…'
        case 'images': return '正在生成分镜图（等待图片任务结束，可能需要几分钟）…'
        case 'approveImages': return '正在更新分镜图确认状态…'
        case 'preview': return '正在预估视频费用…'
        case 'previewForPay': return '正在预估视频费用…'
        case 'clips': return '正在调用视频模型创建生成任务（按 new-api 计费）…'
        case 'waitClips': return '正在等待视频任务完成（最长 30 分钟）…'
        case 'edit': return '正在应用时间线修改…'
        case 'split': return '正在播放头处分割片段…'
        case 'extractFrame': return '正在抽取当前帧…'
        case 'trim': return '正在保存片段裁剪…'
        case 'timelineAssets': return '正在生成缩略图/波形…'
        case 'voiceover': return '正在生成 TTS 配音（调用 new-api /audio/speech）…'
        case 'videoType': return '正在套用视频类型风格并重新编译提示词…'
        case 'render': return '正在本地渲染成片（可能需要几分钟）…'
        case 'refresh': return '正在刷新项目…'
        case 'setShotImage': return '正在替换分镜图…'
        case 'rename': return '正在重命名项目…'
        case 'delete': return '正在删除项目…'
        case 'setDuration': return '正在按总时长重新拆分镜头…'
        case 'addCharacter': return '正在保存角色 / 参考图…'
        case 'clipAudio': return '正在保存片段原声设置…'
        case 'pickProjectFolder': return '正在选择项目文件夹…'
        default: return '处理中…'
      }
    }

    function vField(label, control, hint) {
      return h('div', { className: 'phvid-field' },
        h('span', { className: 'phvid-label' }, label),
        control,
        hint ? h('span', { className: 'phimg-muted' }, hint) : null,
      )
    }

    function vText(label, value, onChange, extra) {
      return vField(label, h('input', Object.assign({
        className: 'phimg-input',
        value: value === null || value === undefined ? '' : String(value),
        onChange: event => onChange(event.target.value),
        'aria-label': label,
        spellCheck: false,
      }, extra || {})))
    }

    function vArea(label, value, onChange, extra) {
      return vField(label, h('textarea', Object.assign({
        className: 'phvid-textarea',
        value: value === null || value === undefined ? '' : String(value),
        onChange: event => onChange(event.target.value),
        'aria-label': label,
        rows: 2,
        spellCheck: false,
      }, extra || {})))
    }

    function vSelect(label, value, options, onChange, extra) {
      return vField(label, h('select', Object.assign({
        className: 'phimg-select',
        value: value === null || value === undefined ? '' : String(value),
        onChange: event => onChange(event.target.value),
        'aria-label': label,
      }, extra || {}), options.map(option => h('option', { key: String(option[0]), value: String(option[0]) }, option[1]))))
    }

    function vReadonly(label, value, placeholder) {
      return h('div', { className: 'phvid-copy' },
        h('span', null, label),
        h('input', {
          className: 'phimg-input',
          readOnly: true,
          value: value || '',
          placeholder: placeholder || '',
          'aria-label': label,
          onFocus: event => { try { event.target.select() } catch {} },
        }),
      )
    }

    function VideoKnowledge({ project, onDraft, blocked }) {
      const [library, setLibrary] = useState(null)
      const [working, setWorking] = useState(false)
      const [message, setMessage] = useState('')
      const [query, setQuery] = useState('')
      const [filter, setFilter] = useState('all')
      const [page, setPage] = useState(0)
      const [raw, setRaw] = useState('')
      const [product, setProduct] = useState('')
      const [dirty, setDirty] = useState(false)
      const k = project && project.knowledge
      const settings = library && library.settings
      const button = (text, action, disabled) => h('button', { type: 'button', className: 'phimg-btn phimg-btn-sm', onClick: action, disabled: Boolean(working || disabled) }, text)
      const prose = text => h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '6px 0' } }, text)
      async function sync(action) {
        if (working) return
        setWorking(true)
        setMessage('')
        try {
          const body = action === 'load' ? {} : { settings }
          if (action === 'import') {
            const parsed = JSON.parse(raw)
            body.importCards = Array.isArray(parsed) ? parsed : parsed && parsed.cards
            if (!Array.isArray(body.importCards) || !body.importCards.length) throw new Error('需要非空案例数组或含 cards 数组的对象。')
          }
          const result = await api(action === 'load' ? 'video.knowledge.get' : 'video.knowledge.save', body)
          setLibrary(result)
          setDirty(false)
          setPage(0)
          if (action === 'import') setRaw('')
          if (action !== 'load') setMessage(action === 'import' ? '已更新本地案例库并保存设置。' : '设置已保存。')
        } catch (e) { setMessage(e.message || String(e)) }
        finally { setWorking(false) }
      }
      function update(patch) {
        setLibrary({ ...library, settings: { ...settings, ...patch } })
        setDirty(true)
        setMessage('')
      }
      function toggle(key, id) {
        const ids = settings[key] || []
        update({ [key]: ids.includes(id) ? ids.filter(x => x !== id) : ids.concat(id) })
        setPage(0)
      }
      function preview(card, editable) {
        return h('details', { key: card.id, className: 'phvid-card' },
          h('summary', null, card.title, ' · ', card.category, editable && settings.favorites.includes(card.id) ? ' ★' : '', editable && settings.disabled.includes(card.id) ? ' · 已禁用' : ''),
          h('div', { className: 'phimg-muted' }, [card.model, ...(card.tags || []), card.source].filter(Boolean).join(' · ')),
          prose(card.script), prose(card.prompt),
          editable ? h('div', { className: 'phvid-row' },
            button(settings.favorites.includes(card.id) ? '取消收藏' : '收藏', () => toggle('favorites', card.id)),
            button(settings.disabled.includes(card.id) ? '启用' : '禁用', () => toggle('disabled', card.id)),
            button('用脚本新建', () => onDraft(card.script, ''), blocked || !card.script || settings.disabled.includes(card.id))) : null)
      }
      function management() {
        if (!settings) return button('读取知识库', () => sync('load'))
        const term = query.trim().toLowerCase()
        const cards = library.cards.filter(c => (filter === 'all' || settings[filter].includes(c.id)) && (!term || [c.title, c.category, c.script, c.prompt, c.model, ...(c.tags || [])].join(' ').toLowerCase().includes(term)))
        return h('fieldset', { disabled: working, style: { border: 0, minWidth: 0, padding: 0, margin: 0 } },
          h('div', { className: 'phvid-grid2' },
            [['enabled', '自动匹配案例'], ['preferMuse', '优先 Muse'], ['skills', '专业技能'], ['crossModel', '跨模型借鉴'], ['dedupe', '历史去重']].map(([key, label]) => h('label', { key }, h('input', { type: 'checkbox', checked: !!settings[key], onChange: e => update({ [key]: e.target.checked }) }), ' ', label)),
            vSelect('创意模式', settings.mode, [['faithful','忠实还原'], ['pro','专业优化'], ['smart','智能创作'], ['bold','大胆创新'], ['free','导演自由发挥']], mode => update({ mode })),
            vText('检索条数', settings.limit, value => update({ limit: Number(value) }), { type: 'number', min: 1, max: 20 }),
            vText('注入上限', settings.inject, value => update({ inject: Number(value) }), { type: 'number', min: 0, max: Math.min(10, settings.limit) })),
          vText('创意多样性 · ' + settings.diversity + '%', settings.diversity, value => update({ diversity: Number(value) }), { type: 'range', min: 0, max: 100 }),
          h('div', { className: 'phvid-row' }, button(dirty ? '保存设置与收藏 *' : '已保存', () => sync('save'), !dirty), button('重新读取', () => sync('load'), dirty)),
          h('details', null, h('summary', null, '导入 / 增量更新本地案例'),
            h('div', { className: 'phimg-muted' }, '仅导入有权使用的 JSON 案例，按 ID 更新。提交时同时保存上方设置。'),
            h('input', { type: 'file', accept: '.json,application/json', 'aria-label': '选择本地案例包', onChange: async e => {
              const file = e.target.files[0]
              e.target.value = ''
              if (!file) return
              setRaw('')
              setWorking(true)
              try {
                if (file.size > 2 * 1024 * 1024) throw new Error('请拆分为不超过 2 MB 的案例包。')
                setRaw(await file.text())
                setMessage('')
              } catch (err) { setMessage(err.message) } finally { setWorking(false) }
            } }),
            vArea('预览或粘贴 JSON 数组', raw, setRaw, { rows: 4, placeholder: '[{"id":"my-demo","title":"示例","category":"通用","tags":[],"model":"general","script":"脚本","prompt":"提示词","source":"原创"}]' }),
            button('确认导入并保存', () => sync('import'), !raw.trim())),
          h('div', { className: 'phvid-grid2' }, vText('搜索标题、标签或提示词', query, value => { setQuery(value); setPage(0) }), vSelect('案例范围', filter, [['all','全部'], ['favorites','已收藏'], ['disabled','已禁用']], value => { setFilter(value); setPage(0) })),
          h('div', { className: 'phvid-row' }, `共 ${cards.length} 条 · 第 ${page + 1} 页`, button('上一页', () => setPage(page - 1), !page), button('下一页', () => setPage(page + 1), (page + 1) * 8 >= cards.length)),
          cards.slice(page * 8, page * 8 + 8).map(c => preview(c, true)))
      }
      return h('details', { className: 'phvid-card', onToggle: e => { if (e.target === e.currentTarget && e.currentTarget.open && !library && !working) sync('load') } },
        h('summary', null, '视频创作知识库', dirty ? ' · 未保存' : '', k ? ` · 当前项目 ${(k.matches || []).length} 条匹配` : ''),
        k ? h('details', null, h('summary', null, '本项目参考与候选脚本'), prose(k.brief), prose(k.prompt),
          (k.candidates || []).map((text, i) => h('div', { key: i }, prose(text), button('采用方案 ' + (i + 1) + ' 新建', () => onDraft(text, project.videoType || ''), blocked))),
          (k.matches || []).map(card => preview(card, false))) : null,
        h('details', null, h('summary', null, '商品资料 → 带货草稿'), vArea('粘贴商品名、规格、真实卖点与使用场景', product, setProduct, { rows: 4 }),
          button('填入新建项目', () => onDraft('通过真实使用动作展示商品，只采用以下资料，不虚构功效、折扣或用户评价。\n' + product.trim(), 'ecommerce'), blocked || !product.trim())),
        working || message ? h('div', { role: 'status', className: 'phvid-notice' }, working ? '处理中…' : message) : null,
        management())
    }

    function VideoTab(props) {
      const sessionId = props.sessionId
      const [status, setStatus] = useState(null)
      const [projects, setProjects] = useState([])
      const [project, setProject] = useState(null)
      const [draft, setDraft] = useState(null)
      const [draftDirty, setDraftDirty] = useState(false)
      const [loaded, setLoaded] = useState(false)
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [showNew, setShowNew] = useState(false)
      const [newTitle, setNewTitle] = useState('')
      const [newSource, setNewSource] = useState('')
      const [shotPlan, setShotPlan] = useState('auto')
      const [newVideoType, setNewVideoType] = useState('')
      const [newAspect, setNewAspect] = useState('')
      const [newResolution, setNewResolution] = useState('')
      const [clipMode, setClipMode] = useState('image_to_video')
      const [referenceVideoMediaId, setReferenceVideoMediaId] = useState('')
      const [lastFrameMediaId, setLastFrameMediaId] = useState('')
      const [clipPreview, setClipPreview] = useState(null)
      const [mediaViewer, setMediaViewer] = useState(null)
      const [clipEdits, setClipEdits] = useState({})
      const [addClipMediaId, setAddClipMediaId] = useState('')
      const [transitionType, setTransitionType] = useState('none')
      const [transitionDuration, setTransitionDuration] = useState('0.5')
      const [audioEdits, setAudioEdits] = useState({})
      const [addAudioMediaId, setAddAudioMediaId] = useState('')
      const [voText, setVoText] = useState('')
      const [voVoice, setVoVoice] = useState('')
      const [voModel, setVoModel] = useState('')
      const [voSpeaker, setVoSpeaker] = useState('')
      const [voInstructions, setVoInstructions] = useState('')
      const [voSpeed, setVoSpeed] = useState('')
      const [voStart, setVoStart] = useState('0')
      const [replaceShotId, setReplaceShotId] = useState('')
      const [replaceMediaId, setReplaceMediaId] = useState('')
      const [uploading, setUploading] = useState(false)
      const [newFolder, setNewFolder] = useState('')
      const [newTargetDuration, setNewTargetDuration] = useState('')
      const [rebuildDuration, setRebuildDuration] = useState('')
      const [syncAt, setSyncAt] = useState('')
      const [syncError, setSyncError] = useState('')
      const [charRefEdits, setCharRefEdits] = useState({})
      const [newCharName, setNewCharName] = useState('')
      const [newCharRefMediaId, setNewCharRefMediaId] = useState('')
      const [useReferenceImages, setUseReferenceImages] = useState(true)
      const [imageReferenceMediaId, setImageReferenceMediaId] = useState('')
      const [clipAudioEdits, setClipAudioEdits] = useState({})

      const projectRef = useRef(null)
      const draftRef = useRef(null)
      const draftDirtyRef = useRef(false)
      const draftProjectRef = useRef('')
      const clipPreviewSigRef = useRef('')
      const [playhead, setPlayhead] = useState(0)
      const [playing, setPlaying] = useState(false)
      const [selectedClipId, setSelectedClipId] = useState('')
      const [timelineZoom, setTimelineZoom] = useState(1)
      const [trimDrag, setTrimDrag] = useState(null)
      const [timelineNotice, setTimelineNotice] = useState('')
      const [timelineError, setTimelineError] = useState('')
      const [assetWarnings, setAssetWarnings] = useState([])
      const [assetsBusy, setAssetsBusy] = useState(false)
      const [audit, setAudit] = useState(null)
      const syncBlocked = useRef(false)
      syncBlocked.current = Boolean(busy || uploading || assetsBusy)
      const [vfxCatalog, setVfxCatalog] = useState(null)
      const [vfxUnavailable, setVfxUnavailable] = useState(false)
      const [vfxCategory, setVfxCategory] = useState('')
      const [vfxPresetId, setVfxPresetId] = useState('')
      const [vfxShotId, setVfxShotId] = useState('')
      const [vfxNotice, setVfxNotice] = useState('')

      const playheadRef = useRef(0)
      const playingRef = useRef(false)
      const videoRef = useRef(null)
      const clipLaneRef = useRef(null)
      const videoKeyRef = useRef('')
      const pendingSeekRef = useRef(null)
      const pendingPlayRef = useRef(false)
      const rafRef = useRef(null)
      const lastFrameTimeRef = useRef(null)
      const lastPlayheadUiRef = useRef(0)
      const frameHandlerRef = useRef(null)
      const trimRef = useRef(null)
      const scrubRef = useRef(false)
      const audioElsRef = useRef(new Map())
      const audioRefCacheRef = useRef(new Map())
      const assetAttemptRef = useRef('')
      const timelineProjectIdRef = useRef('')
      const assetsBusyRef = useRef(false)

      const assetTimeline = project && project.timeline ? project.timeline : null
      const assetStatus = phTimelineAssetStatus(assetTimeline)
      const assetProjectId = project && project.id ? project.id : ''
      const timelineSignature = phTimelineSignature(assetTimeline)

      function clipStateSignature(source) {
        if (!source) return ''
        const shots = Array.isArray(source.shots) ? source.shots : []
        const tasks = Array.isArray(source.tasks) ? source.tasks : []
        return JSON.stringify({
          id: source.id || '',
          shots: shots.map(shot => [shot.id, shot.clip && shot.clip.status, shot.clip && shot.clip.mediaId, shot.clip && shot.clip.stale, shot.clip && shot.clip.taskRecordId]),
          tasks: tasks.map(task => [task.id, task.status, task.progress, task.outputFile || '']),
        })
      }

      function applyProject(next, options) {
        if (!next || typeof next !== 'object') return
        const opts = options || {}
        projectRef.current = next
        setProject(next)
        const nextClipSig = clipStateSignature(next)
        if (clipPreviewSigRef.current && clipPreviewSigRef.current !== nextClipSig) {
          clipPreviewSigRef.current = ''
          setClipPreview(null)
        }
        if (!opts.force && draftProjectRef.current === next.id && draftDirtyRef.current) return
        const nextDraft = next.script ? cloneJson(next.script) : null
        if (!nextDraft) {
          draftRef.current = null
          draftDirtyRef.current = false
          draftProjectRef.current = next.id || ''
          setDraft(null)
          setDraftDirty(false)
          return
        }
        const sameProject = draftProjectRef.current === next.id
        if (opts.force === true || !sameProject || !draftDirtyRef.current) {
          draftRef.current = nextDraft
          draftDirtyRef.current = false
          draftProjectRef.current = next.id || ''
          setDraft(nextDraft)
          setDraftDirty(false)
        }
      }

      function changeDraft(updater) {
        const current = draftRef.current
        const next = typeof updater === 'function' ? updater(current || {}) : updater
        if (!next) return
        draftRef.current = next
        draftDirtyRef.current = true
        draftProjectRef.current = projectRef.current ? projectRef.current.id : ''
        setDraft(next)
        setDraftDirty(true)
      }

      // ---- Visual timeline, preview player, frame extraction & timeline assets ----
      function currentTimeline() {
        const current = projectRef.current
        return current && current.timeline ? current.timeline : null
      }

      function audioRefFor(trackId) {
        const cache = audioRefCacheRef.current
        let callback = cache.get(trackId)
        if (!callback) {
          callback = element => {
            if (element) audioElsRef.current.set(trackId, element)
            else audioElsRef.current.delete(trackId)
          }
          cache.set(trackId, callback)
        }
        return callback
      }

      function pauseExternalAudio() {
        audioElsRef.current.forEach(element => {
          if (element && typeof element.pause === 'function') {
            try { element.pause() } catch {}
          }
        })
      }

      function syncExternalAudio(time, isPlaying) {
        const timeline = currentTimeline()
        if (!timeline) return
        const tracks = Array.isArray(timeline.audioTracks) ? timeline.audioTracks : []
        const total = phTimelineDuration(timeline)
        const liveIds = new Set(tracks.map(track => track.id))
        audioElsRef.current.forEach((element, id) => {
          if (liveIds.has(id)) return
          if (element && typeof element.pause === 'function') {
            try { element.pause() } catch {}
          }
        })
        for (const track of tracks) {
          const element = audioElsRef.current.get(track.id)
          if (!element) continue
          const volume = phClamp(track.volume == null ? 1 : track.volume, 0, 1)
          try { element.volume = volume } catch {}
          const start = Number(track.start) || 0
          const duration = Number(track.duration) || 0
          const relative = time - start
          let active = relative >= -0.001
          let local = Math.max(0, relative)
          if (active && duration > 0) {
            if (track.loop === true) {
              active = total > 0 ? time <= total + 0.05 : true
              local = ((relative % duration) + duration) % duration
            } else {
              active = relative < duration
              local = Math.min(relative, duration)
            }
          }
          if (active) {
            if (isPlaying) {
              const shouldLoop = track.loop === true
              if (element.loop !== shouldLoop) {
                try { element.loop = shouldLoop } catch {}
              }
              const currentTime = Number(element.currentTime) || 0
              if (element.paused !== false) {
                if (Math.abs(currentTime - local) > 0.15) {
                  try { element.currentTime = local } catch {}
                }
                if (typeof element.play === 'function') {
                  const promise = element.play()
                  if (promise && typeof promise.catch === 'function') promise.catch(() => {})
                }
              } else if (Math.abs(currentTime - local) > 0.35) {
                try { element.currentTime = local } catch {}
              }
            } else {
              if (element.paused === false && typeof element.pause === 'function') {
                try { element.pause() } catch {}
              }
              if (Math.abs((Number(element.currentTime) || 0) - local) > 0.08) {
                try { element.currentTime = local } catch {}
              }
            }
          } else {
            if (element.paused === false && typeof element.pause === 'function') {
              try { element.pause() } catch {}
            }
            if ((Number(element.currentTime) || 0) > 0.08) {
              try { element.currentTime = 0 } catch {}
            }
          }
        }
      }

      function syncPreviewVideo(clip, time, autoplay) {
        const video = videoRef.current
        if (!video) return
        if (!clip) {
          videoKeyRef.current = ''
          pendingSeekRef.current = null
          pendingPlayRef.current = false
          try { if (typeof video.pause === 'function') video.pause() } catch {}
          try {
            if (typeof video.removeAttribute === 'function') video.removeAttribute('src')
            if (typeof video.load === 'function') video.load()
          } catch {}
          return
        }
        try { video.muted = clip.muted === true } catch {}
        try { video.volume = phClamp(clip.volume == null ? 1 : clip.volume, 0, 1) } catch {}
        const speed = Number(clip.speed) > 0 ? Number(clip.speed) : 1
        const local = phClamp(time - (Number(clip.offset) || 0), 0, Math.max(0, Number(clip.duration) || 0))
        const mediaDuration = Number(clip.mediaDuration) || 0
        const maxSource = mediaDuration > 0 ? Math.max(0, mediaDuration - 0.05) : null
        let sourceTime = (Number(clip.sourceStart) || 0) + local * speed
        if (maxSource !== null) sourceTime = Math.min(sourceTime, maxSource)
        sourceTime = Math.max(0, sourceTime)
        const key = String(clip.id) + '|' + String(clip.mediaId || '') + '|' + String(clip.url || '')
        if (videoKeyRef.current !== key) {
          videoKeyRef.current = key
          pendingSeekRef.current = sourceTime
          pendingPlayRef.current = Boolean(autoplay)
          try { video.src = clip.url || '' } catch {}
          try { if (typeof video.load === 'function') video.load() } catch {}
          try { video.playbackRate = speed } catch {}
          return
        }
        try { video.playbackRate = speed } catch {}
        if (video.readyState == null || video.readyState >= 1) {
          try { video.currentTime = sourceTime } catch { pendingSeekRef.current = sourceTime }
        } else {
          pendingSeekRef.current = sourceTime
        }
        if (autoplay) {
          pendingPlayRef.current = true
          if (typeof video.play === 'function') {
            const promise = video.play()
            if (promise && typeof promise.catch === 'function') promise.catch(() => {})
          }
        } else {
          pendingPlayRef.current = false
          try { if (typeof video.pause === 'function') video.pause() } catch {}
        }
      }

      function handlePreviewReady() {
        const video = videoRef.current
        if (!video) return
        if (pendingSeekRef.current != null && (video.readyState == null || video.readyState >= 1)) {
          const target = pendingSeekRef.current
          pendingSeekRef.current = null
          try { video.currentTime = target } catch {}
        }
        const timeline = currentTimeline()
        const clip = timeline ? phFindClipAt(timeline.clips, playheadRef.current, phTimelineDuration(timeline)) : null
        if (clip) {
          const speed = Number(clip.speed) > 0 ? Number(clip.speed) : 1
          try { video.playbackRate = speed } catch {}
        }
        if ((pendingPlayRef.current || playingRef.current) && typeof video.play === 'function') {
          pendingPlayRef.current = false
          const promise = video.play()
          if (promise && typeof promise.catch === 'function') promise.catch(() => {})
        }
      }

      function handlePreviewEnded() {
        if (!playingRef.current) return
        const timeline = currentTimeline()
        if (!timeline) {
          stopPlayback()
          return
        }
        const total = phTimelineDuration(timeline)
        const clips = Array.isArray(timeline.clips) ? timeline.clips : []
        const time = playheadRef.current
        const clip = phFindClipAt(clips, time, total)
        const video = videoRef.current
        if (!clip || !video) {
          stopPlayback()
          return
        }
        const expectedKey = String(clip.id) + '|' + String(clip.mediaId || '') + '|' + String(clip.url || '')
        if (video.ended !== true || videoKeyRef.current !== expectedKey) return
        const clipEnd = (Number(clip.offset) || 0) + (Number(clip.duration) || 0)
        if (clipEnd < total - 0.01) {
          const nextTime = Math.min(total, Math.max(time, clipEnd))
          playheadRef.current = nextTime
          setPlayhead(nextTime)
          const nextClip = phFindClipAt(clips, nextTime, total)
          if (nextClip) syncPreviewVideo(nextClip, nextTime, true)
          syncExternalAudio(nextTime, true)
        } else {
          playheadRef.current = total
          setPlayhead(total)
          stopPlayback()
        }
      }

      function stopPlayback() {
        playingRef.current = false
        setPlaying(false)
        pendingPlayRef.current = false
        if (rafRef.current != null) {
          phCancelFrame(rafRef.current)
          rafRef.current = null
        }
        lastFrameTimeRef.current = null
        const video = videoRef.current
        if (video && typeof video.pause === 'function') {
          try { video.pause() } catch {}
        }
        pauseExternalAudio()
      }

      function seekTimeline(time, options) {
        const opts = options || {}
        const timeline = currentTimeline()
        if (!timeline) return
        const total = phTimelineDuration(timeline)
        const clips = Array.isArray(timeline.clips) ? timeline.clips : []
        const target = phClamp(time, 0, total)
        playheadRef.current = target
        setPlayhead(target)
        const clip = phFindClipAt(clips, target, total)
        if (opts.select === true && clip) setSelectedClipId(clip.id)
        const keepPlaying = opts.keepPlaying === true && playingRef.current
        syncPreviewVideo(clip, target, keepPlaying)
        syncExternalAudio(target, keepPlaying)
      }

      function frameTick(now) {
        if (!playingRef.current) return
        const timeline = currentTimeline()
        if (!timeline) {
          stopPlayback()
          return
        }
        const total = phTimelineDuration(timeline)
        const clips = Array.isArray(timeline.clips) ? timeline.clips : []
        if (!(total > 0) || !clips.length) {
          stopPlayback()
          return
        }
        const stamp = typeof now === 'number' ? now : Date.now()
        const last = lastFrameTimeRef.current == null ? stamp : lastFrameTimeRef.current
        lastFrameTimeRef.current = stamp
        const delta = Math.max(0, Math.min(0.25, (stamp - last) / 1000))
        const previous = playheadRef.current
        const next = Math.min(total, Math.max(0, previous + delta))
        if (next >= total - 0.0005) {
          playheadRef.current = total
          setPlayhead(total)
          lastPlayheadUiRef.current = stamp
          stopPlayback()
          return
        }
        playheadRef.current = next
        const previousClip = phFindClipAt(clips, previous, total)
        const nextClip = phFindClipAt(clips, next, total)
        if (nextClip) {
          const expectedKey = String(nextClip.id) + '|' + String(nextClip.mediaId || '') + '|' + String(nextClip.url || '')
          if (!previousClip || previousClip.id !== nextClip.id || videoKeyRef.current !== expectedKey) {
            syncPreviewVideo(nextClip, next, true)
            setPlayhead(next)
            lastPlayheadUiRef.current = stamp
          } else {
            if (pendingSeekRef.current != null) {
              const speed = Number(nextClip.speed) > 0 ? Number(nextClip.speed) : 1
              const local = phClamp(next - (Number(nextClip.offset) || 0), 0, Math.max(0, Number(nextClip.duration) || 0))
              const mediaDuration = Number(nextClip.mediaDuration) || 0
              let sourceTime = (Number(nextClip.sourceStart) || 0) + local * speed
              if (mediaDuration > 0) sourceTime = Math.min(sourceTime, Math.max(0, mediaDuration - 0.05))
              pendingSeekRef.current = Math.max(0, sourceTime)
            }
            const video = videoRef.current
            if (video && video.paused === true && pendingPlayRef.current !== true && typeof video.play === 'function') {
              const promise = video.play()
              if (promise && typeof promise.catch === 'function') promise.catch(() => {})
            }
            if (stamp - lastPlayheadUiRef.current >= 32) {
              setPlayhead(next)
              lastPlayheadUiRef.current = stamp
            }
          }
        }
        syncExternalAudio(next, true)
        rafRef.current = phRequestFrame(tick => {
          if (frameHandlerRef.current) frameHandlerRef.current(tick)
        })
      }

      function startPlayback() {
        const timeline = currentTimeline()
        const total = timeline ? phTimelineDuration(timeline) : 0
        const clips = timeline && Array.isArray(timeline.clips) ? timeline.clips : []
        if (!timeline || !(total > 0) || !clips.length) return
        let startAt = Number(playheadRef.current) || 0
        if (!(startAt >= 0) || startAt >= total - 0.02) startAt = 0
        playingRef.current = true
        setPlaying(true)
        if (rafRef.current != null) phCancelFrame(rafRef.current)
        lastFrameTimeRef.current = null
        seekTimeline(startAt, { keepPlaying: true, select: false })
        syncExternalAudio(startAt, true)
        rafRef.current = phRequestFrame(tick => {
          if (frameHandlerRef.current) frameHandlerRef.current(tick)
        })
      }

      function togglePlayback() {
        if (playingRef.current) stopPlayback()
        else startPlayback()
      }

      function stepPlayhead(deltaSeconds, snapFrames) {
        const timeline = currentTimeline()
        if (!timeline) return
        if (playingRef.current) stopPlayback()
        const total = phTimelineDuration(timeline)
        const fps = Number(timeline.fps) > 0 ? Number(timeline.fps) : 30
        let target = (Number(playheadRef.current) || 0) + deltaSeconds
        if (snapFrames === true) target = Math.round(target * fps) / fps
        target = phClamp(target, 0, total)
        seekTimeline(target, { select: true, keepPlaying: false })
      }

      function timeFromPointer(event, laneElement) {
        const timeline = currentTimeline()
        const total = timeline ? phTimelineDuration(timeline) : 0
        if (!laneElement || typeof laneElement.getBoundingClientRect !== 'function' || !(total > 0)) return null
        const rect = laneElement.getBoundingClientRect()
        if (!rect || !(rect.width > 0)) return null
        return phClamp((event.clientX - rect.left) / rect.width, 0, 1) * total
      }

      function handleLanePointerDown(event) {
        if (event.button != null && event.button !== 0) return
        const target = timeFromPointer(event, event.currentTarget)
        if (target == null) return
        scrubRef.current = true
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
        seekTimeline(target, { select: true, keepPlaying: true })
      }

      function handleLanePointerMove(event) {
        if (!scrubRef.current) return
        const target = timeFromPointer(event, event.currentTarget)
        if (target == null) return
        seekTimeline(target, { select: true, keepPlaying: true })
      }

      function handleLanePointerUp(event) {
        if (!scrubRef.current) return
        scrubRef.current = false
        try {
          if (event.currentTarget && typeof event.currentTarget.releasePointerCapture === 'function') {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        } catch {}
      }

      function handleLaneKeyDown(event) {
        const timeline = currentTimeline()
        if (!timeline) return
        const fps = Number(timeline.fps) > 0 ? Number(timeline.fps) : 30
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          stepPlayhead(event.shiftKey ? -1 : -1 / fps, !event.shiftKey)
        } else if (event.key === 'ArrowRight') {
          event.preventDefault()
          stepPlayhead(event.shiftKey ? 1 : 1 / fps, !event.shiftKey)
        } else if (event.key === 'Home') {
          event.preventDefault()
          if (playingRef.current) stopPlayback()
          seekTimeline(0, { select: true, keepPlaying: false })
        } else if (event.key === 'End') {
          event.preventDefault()
          if (playingRef.current) stopPlayback()
          seekTimeline(phTimelineDuration(timeline), { select: true, keepPlaying: false })
        } else if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault()
          togglePlayback()
        }
      }

      function startTrimDrag(event, clip, edge) {
        if (event.button != null && event.button !== 0) return
        if (trimRef.current || busy) return
        event.stopPropagation()
        event.preventDefault()
        const lane = clipLaneRef.current
        const rect = lane && typeof lane.getBoundingClientRect === 'function' ? lane.getBoundingClientRect() : null
        if (!rect || !(rect.width > 0)) return
        const timeline = currentTimeline()
        const total = timeline ? phTimelineDuration(timeline) : 0
        const drag = {
          clipId: clip.id,
          edge,
          pointerId: event.pointerId,
          startX: event.clientX,
          pixelsPerSecond: rect.width / (total > 0 ? total : 1),
          deltaOutput: 0,
          baseClip: {
            id: clip.id,
            sourceStart: Number(clip.sourceStart) || 0,
            sourceDuration: Number(clip.sourceDuration) || 0,
            speed: Number(clip.speed) > 0 ? Number(clip.speed) : 1,
            mediaDuration: Number(clip.mediaDuration) || 0,
          },
        }
        trimRef.current = drag
        setSelectedClipId(clip.id)
        setTrimDrag({ clipId: clip.id, edge, deltaOutput: 0 })
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
      }

      function handleTrimPointerMove(event) {
        const drag = trimRef.current
        if (!drag) return
        if (drag.pointerId != null && event.pointerId != null && drag.pointerId !== event.pointerId) return
        event.stopPropagation()
        const pixelsPerSecond = drag.pixelsPerSecond > 0 ? drag.pixelsPerSecond : 1
        drag.deltaOutput = (event.clientX - drag.startX) / pixelsPerSecond
        setTrimDrag({ clipId: drag.clipId, edge: drag.edge, deltaOutput: drag.deltaOutput })
      }

      function cancelTrimDrag(event) {
        if (!trimRef.current) return
        if (event && event.stopPropagation) event.stopPropagation()
        trimRef.current = null
        setTrimDrag(null)
        try {
          if (event && event.currentTarget && typeof event.currentTarget.releasePointerCapture === 'function') {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        } catch {}
      }

      function finishTrimDrag(event) {
        const drag = trimRef.current
        if (!drag) return
        if (drag.pointerId != null && event.pointerId != null && drag.pointerId !== event.pointerId) return
        event.stopPropagation()
        trimRef.current = null
        try {
          if (event.currentTarget && typeof event.currentTarget.releasePointerCapture === 'function') {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        } catch {}
        const deltaOutput = drag.deltaOutput
        setTrimDrag(null)
        if (Math.abs(deltaOutput) < 0.0005) return
        const base = drag.baseClip
        const result = phTrimDragResult(base, drag.edge, deltaOutput)
        const start = Math.round(result.start * 1000) / 1000
        const duration = Math.round(result.duration * 1000) / 1000
        if (Math.abs(start - base.sourceStart) < 0.001 && Math.abs(duration - base.sourceDuration) < 0.001) return
        commitTrim(drag.clipId, start, Math.max(0.2, duration))
      }

      function handleTrimKeyDown(event, clip, edge) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        event.stopPropagation()
        if (busy || trimRef.current) return
        const step = event.shiftKey ? 0.5 : 0.1
        const deltaOutput = (event.key === 'ArrowRight' ? 1 : -1) * step
        const result = phTrimDragResult(clip, edge, deltaOutput)
        const start = Math.round(result.start * 1000) / 1000
        const duration = Math.round(result.duration * 1000) / 1000
        if (Math.abs(start - (Number(clip.sourceStart) || 0)) < 0.001 && Math.abs(duration - (Number(clip.sourceDuration) || 0)) < 0.001) return
        commitTrim(clip.id, start, Math.max(0.2, duration))
      }

      function commitTrim(clipId, start, duration) {
        run('trim', async () => {
          setTimelineError('')
          setTimelineNotice('')
          try {
            const current = projectRef.current
            if (!current || !current.id) return
            const result = await api('video.project.edit', {
              projectId: current.id,
              operations: [{ op: 'trim', clipId, start, duration }],
              render: false,
            })
            if (projectRef.current && projectRef.current.id === current.id && result && result.project) applyProject(result.project)
            setTimelineNotice('已保存裁剪：素材起点 ' + formatSeconds(start) + ' 秒，素材时长 ' + formatSeconds(duration) + ' 秒（尚未渲染成片）。')
          } catch (trimError) {
            setTimelineError('裁剪未保存：' + messageOf(trimError))
          }
        })
      }

      function handleSplitAtPlayhead() {
        const timeline = currentTimeline()
        if (!timeline) return
        const total = phTimelineDuration(timeline)
        const clips = Array.isArray(timeline.clips) ? timeline.clips : []
        const time = phClamp(playheadRef.current, 0, total)
        const clip = phFindClipAt(clips, time, total)
        if (!clip) return
        const local = time - (Number(clip.offset) || 0)
        const duration = Number(clip.duration) || 0
        const speed = Number(clip.speed) > 0 ? Number(clip.speed) : 1
        if (!(local >= 0.05 && duration - local >= 0.05 && local * speed >= 0.06 && (duration - local) * speed >= 0.06)) {
          setTimelineError('播放头离片段边缘太近，无法分割（需距两端至少 0.05 秒）。')
          return
        }
        run('split', async () => {
          setTimelineError('')
          setTimelineNotice('')
          try {
            const current = projectRef.current
            if (!current || !current.id) return
            const result = await api('video.project.edit', {
              projectId: current.id,
              operations: [{ op: 'split_clip', clipId: clip.id, at: local }],
              render: false,
            })
            const nextProject = result && result.project ? result.project : null
            if (nextProject) applyProject(nextProject)
            const nextClips = nextProject && nextProject.timeline && Array.isArray(nextProject.timeline.clips) ? nextProject.timeline.clips : []
            const index = nextClips.findIndex(item => item.id === clip.id)
            const inserted = index >= 0 ? nextClips[index + 1] : null
            if (inserted) setSelectedClipId(inserted.id)
            playheadRef.current = time
            setPlayhead(time)
            setTimelineNotice('已在播放头处（' + phFormatClock(time, 2) + '）分割片段' + (inserted ? '，已选中后半段“' + (inserted.title || inserted.id) + '”' : '') + '。')
          } catch (splitError) {
            setTimelineError('分割失败：' + messageOf(splitError))
          }
        })
      }

      function handleExtractFrame() {
        const timeline = currentTimeline()
        if (!timeline) return
        const total = phTimelineDuration(timeline)
        const clips = Array.isArray(timeline.clips) ? timeline.clips : []
        const time = phClamp(playheadRef.current, 0, total)
        const clip = phFindClipAt(clips, time, total)
        if (!clip || clip.kind !== 'video') return
        const local = phClamp(time - (Number(clip.offset) || 0), 0, Math.max(0, Number(clip.duration) || 0))
        run('extractFrame', async () => {
          setTimelineError('')
          setTimelineNotice('')
          try {
            const current = projectRef.current
            if (!current || !current.id) return
            const result = await api('video.project.extractFrame', { projectId: current.id, clipId: clip.id, at: local })
            if (projectRef.current && projectRef.current.id === current.id && result && result.project) applyProject(result.project)
            const media = result && result.media ? result.media : null
            setTimelineNotice(media
              ? '已抽取当前帧（源时间 ' + formatSeconds(media.sourceTime) + ' 秒，' + (media.width || '?') + '×' + (media.height || '?') + '），已加入“已抽取的帧”。'
              : '已抽取当前帧。')
          } catch (extractError) {
            setTimelineError('抽帧失败：' + messageOf(extractError))
          }
        })
      }

      function vfxCategoryOptions() {
        const catalog = vfxCatalog
        if (!catalog) return []
        const rows = []
        for (const item of Array.isArray(catalog.categories) ? catalog.categories : []) {
          if (typeof item === 'string') {
            if (item) rows.push({ value: item, label: item })
          } else if (item && typeof item === 'object') {
            const value = String(item.id || item.key || item.name || '').trim()
            if (value) rows.push({ value, label: String(item.name || item.label || value) })
          }
        }
        if (!rows.length) {
          const seen = new Set()
          for (const preset of catalog.presets || []) {
            const value = String(preset.category || '').trim()
            if (value && !seen.has(value)) {
              seen.add(value)
              rows.push({ value, label: value })
            }
          }
        }
        return rows
      }

      function vfxPresetsFor(categoryValue, categoryLabel) {
        const list = vfxCatalog && Array.isArray(vfxCatalog.presets) ? vfxCatalog.presets : []
        if (!categoryValue) return list
        return list.filter(preset => {
          const value = String(preset.category == null ? '' : preset.category)
          return value === String(categoryValue) || (categoryLabel != null && value === String(categoryLabel))
        })
      }

      function activeVfxPreset() {
        const options = vfxCategoryOptions()
        const option = options.find(item => item.value === vfxCategory) || null
        const list = vfxPresetsFor(vfxCategory, option ? option.label : null)
        return list.find(item => item.id === vfxPresetId) || list[0] || null
      }

      function changeVfxCategory(value) {
        setVfxCategory(value)
        setVfxNotice('')
        const options = vfxCategoryOptions()
        const option = options.find(item => item.value === value) || null
        const list = vfxPresetsFor(value, option ? option.label : null)
        setVfxPresetId(prev => (list.some(item => item.id === prev) ? prev : (list[0] ? list[0].id : '')))
      }

      function changeVfxPreset(value) {
        setVfxPresetId(value)
        setVfxNotice('')
      }

      function findDraftShot(shotId) {
        const currentDraft = draftRef.current
        const scenes = currentDraft && Array.isArray(currentDraft.scenes) ? currentDraft.scenes : []
        for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex += 1) {
          const sceneShots = scenes[sceneIndex] && Array.isArray(scenes[sceneIndex].shots) ? scenes[sceneIndex].shots : []
          for (let shotIndex = 0; shotIndex < sceneShots.length; shotIndex += 1) {
            const shot = sceneShots[shotIndex]
            if (shot && shot.id === shotId) return { sceneIndex, shotIndex, shot }
          }
        }
        return null
      }

      function vfxTargetShotId() {
        const current = projectRef.current
        const rows = current && Array.isArray(current.shots) ? current.shots : []
        if (vfxShotId && rows.some(shot => shot.id === vfxShotId)) return vfxShotId
        return rows.length && rows[0].id ? rows[0].id : ''
      }

      function vfxCameraFragment(preset) {
        const direct = String(preset && preset.camera != null ? preset.camera : '').trim()
        if (direct) return direct
        const alternate = preset && (preset.cameraFragment || preset.cameraMovement)
        if (alternate && String(alternate).trim()) return String(alternate).trim()
        const source = String((preset && (preset.vfx || preset.summary)) || '')
        if (!source) return ''
        const parts = source.split(/[，。；;,.\n]+/).map(part => part.trim()).filter(Boolean)
        const cameraTerms = /(推轨|推镜头|推进|拉远|拉镜头|环绕|升降|移镜|跟拍|手持|航拍|俯拍|仰拍|特写|过肩|主观视角|焦点转移|变焦|摇镜|俯仰|倾斜|固定机位|dolly|orbit|crane|tracking|handheld|zoom|pan|tilt|pov|macro|rack|drone)/i
        const found = parts.find(part => cameraTerms.test(part))
        return found || ''
      }

      function applyVfxToShot(kind) {
        if (!projectRef.current || !draftRef.current) {
          setVfxNotice('项目还没有脚本草稿，无法应用预设。')
          return
        }
        const preset = activeVfxPreset()
        if (!preset) {
          setVfxNotice('请先选择一个预设。')
          return
        }
        const targetShotId = vfxTargetShotId()
        const location = targetShotId ? findDraftShot(targetShotId) : null
        if (!location) {
          setVfxNotice('找不到目标镜头（脚本草稿中可能还没有该镜头）；请先保存脚本或重新选择镜头。')
          return
        }
        const presetLabel = String(preset.name || preset.id || '预设')
        const shotLabel = String(location.shot.id || targetShotId)
        if (kind === 'vfx') {
          const base = String(preset.vfx || '').trim()
          if (!base) {
            setVfxNotice('预设“' + presetLabel + '”没有特效描述，可改用“应用到运镜”。')
            return
          }
          const nextVfx = preset.name && base.indexOf(presetLabel) < 0 ? base + '（' + presetLabel + '）' : base
          updateShot(location.sceneIndex, location.shotIndex, 'vfx', nextVfx)
          setVfxNotice('已把预设“' + presetLabel + '”的特效写入镜头 ' + shotLabel + ' 的脚本草稿（尚未保存）。请到“① 脚本与分镜规划”点击“保存脚本”。')
        } else {
          const camera = vfxCameraFragment(preset)
          if (!camera) {
            setVfxNotice('预设“' + presetLabel + '”未提供运镜描述。')
            return
          }
          updateShot(location.sceneIndex, location.shotIndex, 'cameraMovement', camera)
          setVfxNotice('已把预设“' + presetLabel + '”的运镜写入镜头 ' + shotLabel + ' 的脚本草稿（尚未保存）。请到“① 脚本与分镜规划”点击“保存脚本”。')
        }
      }

      async function generateTimelineAssets(force) {
        const current = projectRef.current
        if (!current || !current.id || !current.timeline) return
        if (assetsBusyRef.current) return
        const info = phTimelineAssetStatus(current.timeline)
        assetAttemptRef.current = String(current.id) + '::' + info.requestKey
        assetsBusyRef.current = true
        setAssetsBusy(true)
        setTimelineError('')
        setAssetWarnings([])
        try {
          const result = await api('video.project.timelineAssets', force === true ? { projectId: current.id, force: true } : { projectId: current.id })
          if (projectRef.current && projectRef.current.id === current.id) {
            if (result && result.project) {
              const resultRevision = result.project.edit && Number(result.project.edit.revision) ? Number(result.project.edit.revision) : 0
              const latest = projectRef.current
              const latestRevision = latest.edit && Number(latest.edit.revision) ? Number(latest.edit.revision) : 0
              if (resultRevision >= latestRevision) applyProject(result.project)
            }
            const warnings = result && Array.isArray(result.warnings) ? result.warnings.slice() : []
            setAssetWarnings(warnings)
            setTimelineNotice(force === true ? '已重建缩略图/波形。' : '缩略图/波形已生成。')
          }
        } catch (assetsError) {
          if (projectRef.current && projectRef.current.id === current.id) {
            setTimelineError('生成缩略图/波形失败：' + messageOf(assetsError))
          }
        } finally {
          assetsBusyRef.current = false
          setAssetsBusy(false)
        }
      }

      useEffect(() => () => {
        playingRef.current = false
        if (rafRef.current != null) {
          phCancelFrame(rafRef.current)
          rafRef.current = null
        }
        const video = videoRef.current
        if (video && typeof video.pause === 'function') {
          try { video.pause() } catch {}
        }
        audioElsRef.current.forEach(element => {
          if (element && typeof element.pause === 'function') {
            try { element.pause() } catch {}
          }
        })
      }, [])

      useEffect(() => {
        const nextId = assetProjectId
        if (timelineProjectIdRef.current === nextId) return
        timelineProjectIdRef.current = nextId
        playingRef.current = false
        setPlaying(false)
        if (rafRef.current != null) {
          phCancelFrame(rafRef.current)
          rafRef.current = null
        }
        lastFrameTimeRef.current = null
        lastPlayheadUiRef.current = 0
        playheadRef.current = 0
        setPlayhead(0)
        setSelectedClipId('')
        trimRef.current = null
        setTrimDrag(null)
        scrubRef.current = false
        videoKeyRef.current = ''
        pendingSeekRef.current = null
        pendingPlayRef.current = false
        assetAttemptRef.current = ''
        setAssetWarnings([])
        setTimelineNotice('')
        setTimelineError('')
        setTimelineZoom(1)
        const video = videoRef.current
        if (video) {
          try { if (typeof video.pause === 'function') video.pause() } catch {}
          try {
            if (typeof video.removeAttribute === 'function') video.removeAttribute('src')
            if (typeof video.load === 'function') video.load()
          } catch {}
        }
        pauseExternalAudio()
      }, [assetProjectId])

      useEffect(() => {
        if (!assetProjectId) return
        const timeline = currentTimeline()
        const clips = timeline && Array.isArray(timeline.clips) ? timeline.clips : []
        const total = phTimelineDuration(timeline)
        let time = Number(playheadRef.current) || 0
        if (time < 0) time = 0
        if (time > total) time = total
        if (time !== playheadRef.current) {
          playheadRef.current = time
          setPlayhead(time)
        }
        setSelectedClipId(prev => {
          if (prev && clips.some(clip => clip.id === prev)) return prev
          const active = phFindClipAt(clips, time, total)
          return active ? active.id : ''
        })
        if (!timeline || !clips.length) {
          if (playingRef.current) stopPlayback()
          videoKeyRef.current = ''
          pendingSeekRef.current = null
          return
        }
        const clip = phFindClipAt(clips, time, total)
        const isPlaying = playingRef.current
        if (clip) syncPreviewVideo(clip, time, isPlaying)
        else syncPreviewVideo(null, time, false)
        syncExternalAudio(time, isPlaying)
      }, [assetProjectId, timelineSignature])

      useEffect(() => {
        frameHandlerRef.current = frameTick
      })

      useEffect(() => {
        if (!assetProjectId || !assetTimeline) return
        if (!assetStatus.missing) return
        if (assetsBusy) return
        const key = String(assetProjectId) + '::' + assetStatus.requestKey
        if (assetAttemptRef.current === key) return
        if (typeof fetch !== 'function') return
        generateTimelineAssets(false)
      }, [assetProjectId, assetStatus.requestKey, assetStatus.missing, assetsBusy])

      useEffect(() => {
        let cancelled = false
        async function loadVfxCatalog() {
          try {
            const value = await api('video.vfxCatalog', {})
            if (cancelled) return
            const rows = value && Array.isArray(value.presets) ? value.presets.filter(item => item && item.id) : []
            const categoryRows = value && Array.isArray(value.categories) ? value.categories : []
            if (!rows.length && !categoryRows.length) {
              setVfxCatalog(null)
              setVfxUnavailable(true)
              return
            }
            setVfxCatalog({ categories: categoryRows, presets: rows })
            setVfxUnavailable(false)
            setVfxPresetId(prev => (prev && rows.some(item => item.id === prev)) ? prev : (rows[0] ? rows[0].id : ''))
          } catch (vfxError) {
            if (!cancelled) {
              setVfxCatalog(null)
              setVfxUnavailable(true)
            }
          }
        }
        loadVfxCatalog()
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        if (!mediaViewer) return undefined
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        function onKeyDown(event) {
          if (event && (event.key === 'Escape' || event.key === 'Esc')) setMediaViewer(null)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [mediaViewer])

      useEffect(() => {
        if (!sessionId) {
          setLoaded(true)
          return undefined
        }
        let cancelled = false
        async function boot() {
          try {
            const statusPromise = api('status').catch(() => null)
            statusPromise.then(statusValue => {
              if (!cancelled && statusValue) setStatus(statusValue)
            })
            const rows = await api('video.projects.list', { sessionId, all: true })
            if (cancelled) return
            const list = Array.isArray(rows) ? rows : []
            setProjects(list)
            if (list.length) {
              // 项目列表展示所有对话的项目；启动时优先打开当前对话最近的项目，没有时再打开全部项目中最近的一个。
              const preferred = list.find(row => row && row.sessionId === sessionId) || list[0]
              const full = await api('video.project.get', { projectId: preferred.id, sync: false })
              if (cancelled) return
              applyProject(full, { force: true })
            } else {
              setShowNew(true)
            }
          } catch (bootError) {
            if (!cancelled) setError(messageOf(bootError))
          } finally {
            if (!cancelled) setLoaded(true)
          }
        }
        boot()
        return () => { cancelled = true }
      }, [sessionId])

      // A single timer owns the next refresh. Hidden tabs do not wake up.
      useEffect(() => {
        if (!sessionId || !loaded) return undefined
        let cancelled = false
        let timer = null
        let ticks = 0
        let polling = false
        const page = typeof document !== 'undefined' ? document : null
        const live = () => !cancelled && !page?.hidden
        const available = () => live() && !syncBlocked.current && !trimRef.current
        function schedule(delay) {
          clearTimeout(timer)
          if (live() && !polling) timer = setTimeout(tick, delay)
        }
        const visibility = () => schedule(0)
        async function tick() {
          if (!available() || polling) return schedule(SYNC_POLL_MS)
          polling = true
          ticks += 1
          try {
            const before = projectRef.current
            const currentId = before?.id
            if (currentId) {
              try {
                const next = await api('video.project.get', { projectId: currentId })
                if (available() && projectRef.current === before) {
                  if (!next.updatedAt || next.updatedAt !== before.updatedAt || next.stage !== before.stage || next.summary?.pricePerSecond !== before.summary?.pricePerSecond) applyProject(next)
                  setSyncAt(phLocalClock())
                  setSyncError('')
                }
              } catch (pollError) {
                if (available() && projectRef.current === before) {
                  const code = pollError && pollError.code ? String(pollError.code) : ''
                  if (code === 'VIDEO_PROJECT_NOT_FOUND' || code === 'NOT_FOUND') {
                    if (draftDirtyRef.current) setSyncError('项目已不存在，未保存的脚本暂留在本地，请复制备份。')
                    else clearCurrentProjectState('当前视频项目已不存在（可能已被删除），已停止同步。')
                  } else {
                    setSyncError('同步失败：' + messageOf(pollError))
                  }
                }
              }
            }
            const hasProject = Boolean(projectRef.current && projectRef.current.id)
            if (available() && (!hasProject || ticks % SYNC_LIST_EVERY === 0)) {
              const list = await api('video.projects.list', { sessionId, all: true }).catch(() => null)
              if (available() && Array.isArray(list)) {
                setProjects(list)
                if (!projectRef.current) await autoSelectLatestIfNone(list, available)
              }
            }
          } finally {
            polling = false
            schedule(SYNC_POLL_MS)
          }
        }
        page?.addEventListener('visibilitychange', visibility)
        schedule(SYNC_POLL_MS)
        return () => {
          cancelled = true
          page?.removeEventListener('visibilitychange', visibility)
          clearTimeout(timer)
        }
      }, [sessionId, loaded])

      useEffect(() => {
        if (!sessionId || !project || !project.id) return undefined
        let cancelled = false
        api('video.projects.list', { sessionId, all: true }).then(rows => {
          if (!cancelled && Array.isArray(rows)) setProjects(rows)
        }).catch(() => {})
        return () => { cancelled = true }
      }, [sessionId, project && project.id, project && project.stage, project && project.title])

      const editRevision = project && project.edit ? project.edit.revision : null
      useEffect(() => {
        const edit = project && project.edit ? project.edit : null
        const nextClips = {}
        const nextAudio = {}
        if (edit) {
          for (const clip of edit.clips || []) {
            nextClips[clip.id] = {
              start: String(clip.start == null ? 0 : clip.start),
              duration: clip.duration === null || clip.duration === undefined ? '' : String(clip.duration),
              speed: String(clip.speed == null ? 1 : clip.speed),
            }
          }
          for (const track of edit.audioTracks || []) {
            nextAudio[track.id] = {
              start: String(track.start == null ? 0 : track.start),
              volume: String(track.volume == null ? 1 : track.volume),
            }
          }
          setTransitionType(edit.transition && edit.transition.type === 'fade' ? 'fade' : edit.transition && edit.transition.type === 'dissolve' ? 'dissolve' : 'none')
          setTransitionDuration(String(edit.transition && edit.transition.duration != null ? edit.transition.duration : 0.5))
        }
        setClipEdits(nextClips)
        setAudioEdits(nextAudio)
      }, [project && project.id, editRevision])

      useEffect(() => {
        const timeline = project && project.timeline ? project.timeline : null
        const clips = timeline && Array.isArray(timeline.clips) ? timeline.clips : []
        const nextClipAudio = {}
        for (const clip of clips) {
          nextClipAudio[clip.id] = {
            volume: String(clip.volume == null ? 1 : clip.volume),
            muted: clip.muted === true,
          }
        }
        setClipAudioEdits(nextClipAudio)
      }, [project && project.id, timelineSignature])

      async function run(label, fn) {
        if (busy) return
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

      async function fetchProjectList(sid) {
        const rows = await api('video.projects.list', { sessionId: sid || sessionId, all: true })
        const list = Array.isArray(rows) ? rows : []
        setProjects(list)
        return list
      }

      async function autoSelectLatestIfNone(list, available = () => true) {
        if (projectRef.current && projectRef.current.id) return false
        const rows = Array.isArray(list) ? list : []
        if (!rows.length) return false
        const preferred = rows.find(row => row && row.sessionId === sessionId) || rows[0]
        try {
          const full = await api('video.project.get', { projectId: preferred.id, sync: false })
          if (!available() || projectRef.current?.id) return false
          applyProject(full, { force: true })
          setClipPreview(null)
          setShowNew(false)
          setSyncAt(phLocalClock())
          setSyncError('')
          return true
        } catch {
          return false
        }
      }

      function clearCurrentProjectState(message) {
        projectRef.current = null
        setProject(null)
        draftRef.current = null
        draftDirtyRef.current = false
        draftProjectRef.current = ''
        setDraft(null)
        setDraftDirty(false)
        setClipPreview(null)
        setRebuildDuration('')
        setCharRefEdits({})
        setNewCharName('')
        setNewCharRefMediaId('')
        setImageReferenceMediaId('')
        setPlaying(false)
        playingRef.current = false
        if (rafRef.current != null) {
          phCancelFrame(rafRef.current)
          rafRef.current = null
        }
        pendingPlayRef.current = false
        const video = videoRef.current
        if (video) {
          try { if (typeof video.pause === 'function') video.pause() } catch {}
        }
        pauseExternalAudio()
        if (message) setNotice(message)
      }

      async function refreshProject() {
        const current = projectRef.current
        if (!current || !current.id) return
        setBusy('refresh')
        setError('')
        try {
          const next = await api('video.project.get', { projectId: current.id })
          if (projectRef.current && projectRef.current.id === current.id) {
            applyProject(next)
            setSyncAt(phLocalClock())
            setSyncError('')
          }
          await fetchProjectList(sessionId).catch(() => {})
        } catch (refreshError) {
          setError(messageOf(refreshError))
        } finally {
          setBusy('')
        }
      }

      async function loadProject(id) {
        await run('load', async () => {
          setNotice('')
          stopPlayback()
          setPlayhead(0)
          setSelectedClipId('')
          setTrimDrag(null)
          const next = await api('video.project.get', { projectId: id, sync: false })
          applyProject(next, { force: true })
          setShowNew(false)
          setClipPreview(null)
          clipPreviewSigRef.current = ''
          setRebuildDuration('')
          setCharRefEdits({})
          setNewCharName('')
          setNewCharRefMediaId('')
          setImageReferenceMediaId('')
          setSyncAt(phLocalClock())
          setSyncError('')
        })
      }

      function requestLoadProject(id) {
        if (!id || id === (projectRef.current && projectRef.current.id)) return
        if (draftDirtyRef.current && typeof window !== 'undefined' && !window.confirm('当前脚本有未保存的修改，切换项目会丢弃这些修改。继续？')) return
        loadProject(id)
      }

      async function chooseNewProjectFolder() {
        if (!pickDirectory) {
          setError('当前环境没有提供文件夹选择器，请直接在输入框填写项目文件夹路径。')
          return
        }
        setBusy('pickProjectFolder')
        setError('')
        try {
          const picked = await pickDirectory()
          if (typeof picked === 'string' && picked.trim()) setNewFolder(picked.trim())
        } catch (pickError) {
          setError('选择文件夹失败：' + messageOf(pickError))
        } finally {
          setBusy('')
        }
      }

      async function createProject() {
        const folder = newFolder.trim()
        const targetRaw = newTargetDuration === '' || newTargetDuration == null ? NaN : Number(newTargetDuration)
        if (newTargetDuration !== '' && (!Number.isFinite(targetRaw) || targetRaw < 4 || targetRaw > 900)) {
          setError('目标总时长必须是 4–900 秒之间的数字（可留空使用默认）。')
          return
        }
        await run('create', async () => {
          setNotice('')
          const settings = status && status.settings ? status.settings : {}
          const body = {
            sessionId,
            title: newTitle.trim(),
            sourceText: newSource,
            shotPlan,
            aspectRatio: newAspect || settings.videoDefaultAspect || '16:9',
            resolution: newResolution || settings.videoDefaultResolution || '1080p',
          }
          if (newVideoType) body.videoType = newVideoType
          if (folder) body.folder = folder
          if (Number.isFinite(targetRaw)) body.targetDuration = Math.round(targetRaw)
          const created = await api('video.project.create', body)
          applyProject(created, { force: true })
          setShowNew(false)
          setNewTitle('')
          setNewSource('')
          setNewVideoType('')
          setNewAspect('')
          setNewResolution('')
          setNewFolder('')
          setNewTargetDuration('')
          setClipPreview(null)
          setSyncAt(phLocalClock())
          setSyncError('')
          setRebuildDuration('')
          setCharRefEdits({})
          setNewCharName('')
          setNewCharRefMediaId('')
          setImageReferenceMediaId('')
          setNotice('已创建新视频项目（视频类型：' + ((created && created.videoTypeLabel) || '通用') + '），并建立独立的项目文件夹。')
          await fetchProjectList(sessionId).catch(() => {})
        })
      }

      async function handleRebuildDuration() {
        const current = projectRef.current
        if (!current || !current.id) return
        const shotTotal = Array.isArray(current.shots)
          ? current.shots.reduce((sum, shot) => sum + (Number(shot.duration) || 0), 0)
          : 0
        const fallback = Number(current.targetDuration) || Math.round(shotTotal) || 30
        const raw = rebuildDuration === '' || rebuildDuration == null ? fallback : Number(rebuildDuration)
        if (!Number.isFinite(raw) || raw < 4 || raw > 900) {
          setError('总时长必须是 4–900 秒之间的数字')
          return
        }
        const targetDuration = Math.round(raw)
        const ok = typeof window !== 'undefined' && window.confirm('按总时长 ' + targetDuration + ' 秒重新拆分镜头？\n会调整脚本的镜头数量与时长，并重置脚本确认与分镜图确认；未保存的脚本草稿修改会被覆盖。确定继续？')
        if (!ok) return
        await run('setDuration', async () => {
          setNotice('')
          const next = await api('video.project.setDuration', { projectId: current.id, targetDuration })
          if (projectRef.current && projectRef.current.id === current.id) {
            applyProject(next, { force: true })
            setRebuildDuration('')
            setImageReferenceMediaId('')
          }
          setNotice('已按总时长 ' + targetDuration + ' 秒重新拆分镜头；请检查脚本并重新确认脚本与分镜图。')
        })
      }

      async function handleRenameProject(item) {
        if (!item || !item.id) return
        const currentTitle = item.title || ''
        const input = typeof window !== 'undefined' && typeof window.prompt === 'function'
          ? window.prompt('输入新的项目名称：', currentTitle)
          : null
        if (input === null || input === undefined) return
        const title = String(input).trim()
        if (!title) {
          setError('项目名称不能为空')
          return
        }
        if (title === currentTitle) return
        await run('rename', async () => {
          setNotice('')
          const next = await api('video.project.rename', { projectId: item.id, title })
          if (projectRef.current && projectRef.current.id === item.id) {
            applyProject(next)
            if (draftDirtyRef.current && draftRef.current) {
              changeDraft(draftNow => Object.assign({}, draftNow, { title }))
            }
          }
          await fetchProjectList(sessionId).catch(() => {})
          setNotice('项目已重命名为“' + title + '”。')
        })
      }

      async function handleDeleteProject(item) {
        if (!item || !item.id) return
        const label = item.title || item.id
        const ok = typeof window !== 'undefined' && window.confirm('确认删除视频项目“' + label + '”？\n\n将同时删除项目文件夹中的全部内容（images / clips / audio / inputs / frames / renders / final 与脚本），删除后无法恢复！')
        if (!ok) return
        await run('delete', async () => {
          setNotice('')
          const deletedWasCurrent = Boolean(projectRef.current && projectRef.current.id === item.id)
          await api('video.project.delete', { projectId: item.id, confirmDelete: true, deleteFiles: true })
          let list = null
          try {
            list = await fetchProjectList(sessionId)
          } catch {
            list = null
          }
          const remaining = (Array.isArray(list) ? list : []).filter(row => row.id !== item.id)
          if (list === null) setProjects(prev => (Array.isArray(prev) ? prev.filter(row => row.id !== item.id) : prev))
          if (deletedWasCurrent) {
            clearCurrentProjectState('')
            if (remaining.length) {
              try {
                const full = await api('video.project.get', { projectId: remaining[0].id, sync: false })
                applyProject(full, { force: true })
                setClipPreview(null)
                setSyncAt(phLocalClock())
                setSyncError('')
              } catch {}
            }
          }
          setNotice('已删除项目“' + label + '”及其项目文件夹。')
        })
      }

      function setDraftProp(key, value) {
        changeDraft(current => Object.assign({}, current, { [key]: value }))
      }

      function setStyleProp(key, value) {
        changeDraft(current => Object.assign({}, current, { style: Object.assign({}, current.style || {}, { [key]: value }) }))
      }

      function updateCharacter(index, key, value) {
        changeDraft(current => {
          const list = (current.characters || []).slice()
          list[index] = Object.assign({}, list[index] || {}, { [key]: value })
          return Object.assign({}, current, { characters: list })
        })
      }

      function addCharacter() {
        changeDraft(current => Object.assign({}, current, {
          characters: (current.characters || []).concat([{
            id: 'char-' + Math.random().toString(36).slice(2, 8),
            name: '新角色',
            description: '',
            wardrobe: '',
          }]),
        }))
      }

      function removeCharacter(index) {
        changeDraft(current => Object.assign({}, current, { characters: (current.characters || []).filter((_, i) => i !== index) }))
      }

      function mergeServerCharacter(character) {
        if (!character || !character.id) return
        if (!draftDirtyRef.current) return
        changeDraft(current => {
          const list = Array.isArray(current.characters) ? current.characters.slice() : []
          const index = list.findIndex(item => item && item.id === character.id)
          const patch = {
            name: character.name || (index >= 0 && list[index].name) || '新角色',
            description: character.description != null ? character.description : (index >= 0 ? list[index].description || '' : ''),
            wardrobe: character.wardrobe != null ? character.wardrobe : (index >= 0 ? list[index].wardrobe || '' : ''),
            referenceMediaId: character.referenceMediaId || null,
            referenceAssetId: character.referenceAssetId || null,
            referenceStudioAssetId: character.referenceStudioAssetId || null,
          }
          if (index >= 0) list[index] = Object.assign({}, list[index], patch)
          else list.push(Object.assign({ id: character.id }, patch))
          return Object.assign({}, current, { characters: list })
        })
      }

      async function handleSetCharacterReference(character) {
        const current = projectRef.current
        if (!current || !current.id || !character) return
        const mediaId = charRefEdits[character.id] || ''
        if (!mediaId) {
          setError('请先为该角色选择一张项目图片素材（角色/上传）作为参考图。')
          return
        }
        await run('addCharacter', async () => {
          setNotice('')
          const next = await api('video.project.addCharacter', {
            projectId: current.id,
            characterId: character.id,
            name: character.name || '',
            description: character.description || '',
            wardrobe: character.wardrobe || '',
            referenceMediaId: mediaId,
          })
          const serverCharacter = next && next.character
            ? next.character
            : (next && next.script && Array.isArray(next.script.characters) ? next.script.characters.find(item => item.id === character.id) : null)
          if (projectRef.current && projectRef.current.id === current.id) {
            if (next) applyProject(next)
            if (draftDirtyRef.current) mergeServerCharacter(serverCharacter)
            setCharRefEdits(prev => {
              const copy = Object.assign({}, prev)
              delete copy[character.id]
              return copy
            })
          }
          setNotice('已把所选图片设为角色“' + (character.name || character.id) + '”的参考图；脚本确认与分镜图确认已重置，请保存脚本并重新确认。')
        })
      }

      async function handleAddCharacterWithRef() {
        const current = projectRef.current
        if (!current || !current.id) return
        if (!draftRef.current) {
          setError('项目还没有脚本，无法添加角色。')
          return
        }
        const name = newCharName.trim() || '新角色'
        const referenceMediaId = newCharRefMediaId || ''
        const newCharacterId = 'char-' + Math.random().toString(36).slice(2, 8)
        await run('addCharacter', async () => {
          setNotice('')
          const body = { projectId: current.id, characterId: newCharacterId, name, description: '', wardrobe: '' }
          if (referenceMediaId) body.referenceMediaId = referenceMediaId
          const next = await api('video.project.addCharacter', body)
          const serverCharacter = next && next.character
            ? next.character
            : (next && next.script && Array.isArray(next.script.characters) ? next.script.characters.find(item => item.id === newCharacterId) || next.script.characters.find(item => item.name === name) : null)
          if (projectRef.current && projectRef.current.id === current.id) {
            if (next) applyProject(next)
            if (draftDirtyRef.current) {
              if (serverCharacter) mergeServerCharacter(serverCharacter)
              else {
                changeDraft(draftNow => Object.assign({}, draftNow, {
                  characters: (draftNow.characters || []).concat([{
                    id: newCharacterId,
                    name,
                    description: '',
                    wardrobe: '',
                    referenceMediaId: referenceMediaId || null,
                  }]),
                }))
              }
            }
            setNewCharName('')
            setNewCharRefMediaId('')
          }
          setNotice('已添加角色“' + name + '”' + (referenceMediaId ? '并绑定参考图' : '') + '；脚本确认与分镜图确认已重置，请保存脚本并重新确认。')
        })
      }

      function setClipAudioEdit(clipId, key, value) {
        setClipAudioEdits(prev => {
          const current = prev[clipId] || {}
          return Object.assign({}, prev, { [clipId]: Object.assign({}, current, { [key]: value }) })
        })
      }

      function clipAudioValues(clip, overrides) {
        const edits = overrides || clipAudioEdits[clip.id] || {}
        const volumeRaw = edits.volume === '' || edits.volume == null
          ? Number(clip.volume == null ? 1 : clip.volume)
          : Number(edits.volume)
        const volume = Number.isFinite(volumeRaw) ? Math.min(4, Math.max(0, volumeRaw)) : null
        const muted = edits.muted === undefined ? clip.muted === true : edits.muted === true
        return { volume, muted }
      }

      function commitClipAudio(clip, values) {
        if (!clip || !clip.id) return
        const volume = values && values.volume != null ? values.volume : null
        if (volume === null) {
          setError('原声音量必须是 0–4 之间的数字')
          return
        }
        const muted = values.muted === true
        const currentVolume = Number(clip.volume == null ? 1 : clip.volume)
        const currentMuted = clip.muted === true
        if (Math.abs(volume - currentVolume) < 1e-6 && muted === currentMuted) return
        run('clipAudio', async () => {
          setNotice('')
          await runEdit([{ op: 'set_clip_audio', clipId: clip.id, volume, muted }], '已更新片段“' + (clip.title || clip.id) + '”的原声音量 / 静音设置（尚未渲染成片）。')
        })
      }

      function handleClipAudioMuted(clip, checked) {
        const edits = clipAudioEdits[clip.id] || {}
        setClipAudioEdit(clip.id, 'muted', checked === true)
        const merged = Object.assign({}, edits, { muted: checked === true })
        commitClipAudio(clip, clipAudioValues(clip, merged))
      }

      function handleApplyClipAudio(clip) {
        const values = clipAudioValues(clip)
        if (values.volume === null) {
          setError('原声音量必须是 0–4 之间的数字')
          return
        }
        commitClipAudio(clip, values)
      }

      function handleClipAudioBlur(clip) {
        if (!clip || busy) return
        const values = clipAudioValues(clip)
        if (values.volume === null) return
        commitClipAudio(clip, values)
      }

      function updateScene(index, key, value) {
        changeDraft(current => {
          const scenes = (current.scenes || []).slice()
          scenes[index] = Object.assign({}, scenes[index] || {}, { [key]: value })
          return Object.assign({}, current, { scenes })
        })
      }

      function makeBlankShot(draftLike, index) {
        const style = (draftLike && draftLike.style) || {}
        const settings = status && status.settings ? status.settings : {}
        return {
          id: 'shot-' + Math.random().toString(36).slice(2, 10),
          title: '镜头 ' + (index + 1),
          summary: '',
          duration: Number(settings.videoDefaultDuration) || 6,
          shotSize: '中景',
          cameraMovement: '固定机位',
          lens: style.lens || '',
          subjectAction: '',
          performance: '',
          lighting: style.lighting || '',
          vfx: '',
          sound: '',
          dialogue: '',
          transition: '硬切',
          imagePrompt: '',
          videoPrompt: '',
        }
      }

      function addScene() {
        changeDraft(current => {
          const scenes = (current.scenes || []).concat([{
            id: 'scene-' + Math.random().toString(36).slice(2, 8),
            title: '场景 ' + ((current.scenes || []).length + 1),
            location: '',
            timeOfDay: '',
            summary: '',
            shots: [makeBlankShot(current, 0)],
          }])
          return Object.assign({}, current, { scenes })
        })
      }

      function removeScene(sceneIndex) {
        const current = draftRef.current
        const scenes = current && Array.isArray(current.scenes) ? current.scenes : []
        const scene = scenes[sceneIndex]
        if (!scene) return
        const count = Array.isArray(scene.shots) ? scene.shots.length : 0
        if (count && typeof window !== 'undefined' && !window.confirm('移除场景会同时移除其中的 ' + count + ' 个镜头，确定继续？')) return
        changeDraft(draftNow => Object.assign({}, draftNow, { scenes: (draftNow.scenes || []).filter((_, i) => i !== sceneIndex) }))
      }

      function addShot(sceneIndex) {
        changeDraft(current => {
          const scenes = (current.scenes || []).slice()
          const scene = Object.assign({}, scenes[sceneIndex] || {})
          const shots = (scene.shots || []).slice()
          shots.push(makeBlankShot(current, shots.length))
          scene.shots = shots
          scenes[sceneIndex] = scene
          return Object.assign({}, current, { scenes })
        })
      }

      function removeShot(sceneIndex, shotIndex) {
        changeDraft(current => {
          const scenes = (current.scenes || []).slice()
          const scene = Object.assign({}, scenes[sceneIndex] || {})
          scene.shots = (scene.shots || []).filter((_, i) => i !== shotIndex)
          scenes[sceneIndex] = scene
          return Object.assign({}, current, { scenes })
        })
      }

      function moveShot(sceneIndex, shotIndex, delta) {
        changeDraft(current => {
          const scenes = (current.scenes || []).slice()
          const scene = Object.assign({}, scenes[sceneIndex] || {})
          const shots = (scene.shots || []).slice()
          const target = shotIndex + delta
          if (target < 0 || target >= shots.length) return current
          const swap = shots[shotIndex]
          shots[shotIndex] = shots[target]
          shots[target] = swap
          scene.shots = shots
          scenes[sceneIndex] = scene
          return Object.assign({}, current, { scenes })
        })
      }

      function updateShot(sceneIndex, shotIndex, key, value) {
        changeDraft(current => {
          const scenes = (current.scenes || []).slice()
          const scene = Object.assign({}, scenes[sceneIndex] || {})
          const shots = (scene.shots || []).slice()
          shots[shotIndex] = Object.assign({}, shots[shotIndex] || {}, { [key]: value })
          scene.shots = shots
          scenes[sceneIndex] = scene
          return Object.assign({}, current, { scenes })
        })
      }

      async function saveScriptOnly() {
        const current = projectRef.current
        const currentDraft = draftRef.current
        const saved = await api('video.project.saveScript', {
          projectId: current.id,
          title: String((currentDraft && currentDraft.title) || '').trim() || current.title || '',
          script: currentDraft,
        })
        applyProject(saved, { force: true })
        return saved
      }

      async function handleSaveScript() {
        if (!projectRef.current || !draftRef.current) return
        await run('saveScript', async () => {
          setNotice('')
          await saveScriptOnly()
          setNotice('脚本已保存。脚本确认与分镜图确认已重置，需要重新确认后才能继续生成。')
        })
      }

      async function handleCompilePrompts() {
        if (!projectRef.current || !draftRef.current) return
        const ok = typeof window !== 'undefined' && window.confirm('重新编译提示词会先保存脚本，再覆盖所有镜头当前的手工提示词（imagePrompt / videoPrompt），并重置确认状态。确定继续？')
        if (!ok) return
        await run('compile', async () => {
          setNotice('')
          await saveScriptOnly()
          const compiled = await api('video.project.compilePrompts', { projectId: projectRef.current.id })
          applyProject(compiled, { force: true })
          setNotice('已按当前结构化脚本重新编译全部提示词；请重新确认脚本。')
        })
      }

      async function handleApproveScript(approved) {
        if (!projectRef.current) return
        await run('approveScript', async () => {
          setNotice('')
          const next = await api('video.project.approveScript', { projectId: projectRef.current.id, approved: approved === true })
          applyProject(next)
          setNotice(approved ? '脚本已确认。下一步：生成分镜图。' : '已撤销脚本确认（分镜图确认同时失效）。')
        })
      }

      async function runGenerateImages(shotIds, force) {
        const projectId = projectRef.current.id
        const body = { projectId, wait: true }
        if (Array.isArray(shotIds) && shotIds.length) body.shotIds = shotIds
        if (force) body.force = true
        body.useReference = useReferenceImages === true
        if (useReferenceImages === true && imageReferenceMediaId) body.referenceMediaId = imageReferenceMediaId
        const started = await api('video.project.generateImages', body)
        applyProject(started)
        if (isProjectBusy(started)) {
          const waited = await api('video.project.waitImages', { projectId, timeoutSeconds: 900 })
          if (waited && waited.project) applyProject(waited.project)
          if (waited && waited.timedOut) return '部分分镜图仍在生成中（等待超时），可稍后点击“刷新”查看进度。'
        }
        return ''
      }

      async function handleGenerateImages() {
        await run('images', async () => {
          setNotice('')
          const warn = await runGenerateImages(null, false)
          setNotice(warn || '分镜图生成任务已结束，请检查每张图后确认分镜图。')
        })
      }

      async function handleRegenerateShot(shotId) {
        await run('images', async () => {
          setNotice('')
          const warn = await runGenerateImages([shotId], true)
          setNotice(warn || '已重新生成该镜头的分镜图；请重新确认分镜图。')
        })
      }

      async function handleApproveImages(approved) {
        await run('approveImages', async () => {
          setNotice('')
          const next = await api('video.project.approveImages', { projectId: projectRef.current.id, approved: approved === true })
          applyProject(next)
          setNotice(approved ? '分镜图已确认。下一步：在“③ 视频片段（调用视频模型，按 new-api 计费）”预估费用并生成视频。' : '已撤销分镜图确认。')
        })
      }

      async function handleSetShotImage() {
        const current = projectRef.current
        if (!current) return
        const shotId = replaceShotId || (Array.isArray(current.shots) && current.shots[0] ? current.shots[0].id : '')
        if (!shotId || !replaceMediaId) return
        await run('setShotImage', async () => {
          setNotice('')
          const next = await api('video.project.setShotImage', { projectId: current.id, shotId, mediaId: replaceMediaId })
          applyProject(next)
          setNotice('已把所选图片设为镜头 ' + shotId + ' 的分镜图；请重新确认分镜图。')
        })
      }

      async function handleUpload(event) {
        const file = event.target.files && event.target.files[0]
        event.target.value = ''
        if (!file) return
        if (!projectRef.current) {
          setError('请先创建或选择视频项目')
          return
        }
        if (file.size > 40 * 1024 * 1024) {
          setError('单个素材不能超过 40 MB：' + file.name)
          return
        }
        const mime = String(file.type || '')
        const kind = mime.indexOf('video/') === 0 ? 'video' : mime.indexOf('audio/') === 0 ? 'audio' : mime.indexOf('image/') === 0 ? 'image' : ''
        if (!kind) {
          setError('无法识别素材类型（仅支持 video/audio/image）：' + file.name)
          return
        }
        if (uploading || busy) return
        setUploading(true)
        setError('')
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result || ''))
            reader.onerror = () => reject(new Error('读取本地素材失败'))
            reader.readAsDataURL(file)
          })
          const comma = dataUrl.indexOf(',')
          const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
          const result = await api('video.project.uploadMedia', {
            projectId: projectRef.current.id,
            kind,
            name: file.name,
            data: base64,
          })
          if (result && result.project) applyProject(result.project)
          setNotice('已上传素材 ' + file.name + '（' + kind + '）。')
        } catch (uploadError) {
          setError('上传素材失败：' + messageOf(uploadError))
        } finally {
          setUploading(false)
        }
      }

      function clipRequestParams() {
        const params = { projectId: projectRef.current.id, mode: clipMode }
        if (clipMode === 'first_last') params.lastFrameMediaId = lastFrameMediaId
        if (clipMode === 'reference' || clipMode === 'edit' || clipMode === 'extend') params.referenceVideoMediaId = referenceVideoMediaId
        return params
      }

      function changeClipMode(value) {
        setClipMode(value)
        clipPreviewSigRef.current = ''
        setClipPreview(null)
      }

      function changeReferenceVideo(value) {
        setReferenceVideoMediaId(value)
        clipPreviewSigRef.current = ''
        setClipPreview(null)
      }

      function changeLastFrame(value) {
        setLastFrameMediaId(value)
        clipPreviewSigRef.current = ''
        setClipPreview(null)
      }

      async function handlePreviewClips() {
        await run('preview', async () => {
          setNotice('')
          const value = await api('video.project.previewClips', clipRequestParams())
          clipPreviewSigRef.current = clipStateSignature(projectRef.current)
          setClipPreview(value)
          if (value.blockers && value.blockers.length) {
            setNotice('预估完成，但存在阻塞项：' + value.blockers.join('；'))
          } else if (!(value.items || []).some(item => item.action === 'generate')) {
            setNotice('预估完成：没有需要新生成的镜头（可能已就绪、生成中，或缺少模式所需素材）。')
          } else {
            setNotice('预估完成：预计生成 ' + formatSeconds(value.totalDuration) + ' 秒，约 $' + Number(value.totalEstimatedCostUsd || 0).toFixed(2) + '（按每秒单价估算，实际以 new-api 账单为准；插件本身不收费）。确认后才会调用视频模型（按 new-api 计费）。' + PARALLEL_SHOTS_HINT)
          }
        })
      }

      async function handleGenerateClips(onlyShotIds) {
        if (busy) return
        setError('')
        const targetShotIds = Array.isArray(onlyShotIds) && onlyShotIds.length ? onlyShotIds : null
        const params = Object.assign({}, clipRequestParams(), targetShotIds ? { shotIds: targetShotIds } : {})
        let preview
        setBusy('previewForPay')
        try {
          // Always recompute before payment confirmation so a failed/expired/active
          // shot state change can never reuse a stale preview or stale count.
          preview = await api('video.project.previewClips', params)
          clipPreviewSigRef.current = clipStateSignature(projectRef.current)
          setClipPreview(preview)
        } catch (previewError) {
          setBusy('')
          setError(messageOf(previewError))
          return
        }
        setBusy('')
        if (preview.blockers && preview.blockers.length) {
          setError('无法生成视频：' + preview.blockers.join('；'))
          return
        }
        if (!(preview.items || []).some(item => item.action === 'generate')) {
          setNotice('没有需要重新生成的镜头：已就绪、正在生成或等待下载的镜头会自动跳过；只有失败、已过期或未生成的镜头会重新提交。')
          return
        }
        const cost = Number(preview.totalEstimatedCostUsd || 0).toFixed(2)
        const generateCount = (preview.items || []).filter(item => item.action === 'generate').length
        const ok = typeof window !== 'undefined' && window.confirm('确认调用视频模型生成视频片段（会调用 new-api 并计费）？\n预计 ' + generateCount + ' 个镜头并行提交，合计 ' + formatSeconds(preview.totalDuration) + ' 秒，约 $' + cost + '（按 $' + preview.pricePerSecond + '/秒估算，实际以 new-api 账单为准；插件本身不收费）。\n确认后会立即创建供应商任务；创建失败不会自动重试。完成后在本机按时间线合并/渲染成片。')
        if (!ok) return
        await run('clips', async () => {
          setNotice('')
          const next = await api('video.project.generateClips', Object.assign({}, params, { confirmPaid: true, wait: false }))
          applyProject(next)
          clipPreviewSigRef.current = ''
          setClipPreview(null)
          setNotice('已调用视频模型并创建生成任务（按 new-api 计费）；多个镜头会并行提交，可点击“等待全部完成”或稍等自动同步查看进度，完成后在本机按时间线合并/渲染成片。')
        })
      }

      async function handleWaitClips() {
        await run('waitClips', async () => {
          setNotice('')
          const result = await api('video.project.waitClips', { projectId: projectRef.current.id, timeoutSeconds: 1800 })
          if (result && result.project) applyProject(result.project)
          setNotice(result && result.timedOut
            ? '等待超时：仍有任务未完成，可稍后继续等待或刷新查看。'
            : '等待结束：所有视频任务已结束，请查看各镜头结果与下载状态。')
        })
      }

      async function runEdit(operations, noticeText) {
        const result = await api('video.project.edit', { projectId: projectRef.current.id, operations, render: false })
        if (result && result.project) applyProject(result.project)
        if (noticeText) setNotice(noticeText)
        return result
      }

      async function handleResetTimeline() {
        const ok = typeof window !== 'undefined' && window.confirm('从已生成片段重建时间线会覆盖当前时间线片段的顺序、裁剪与速度设置（音轨与转场保留）。确定继续？')
        if (!ok) return
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'reset_timeline' }], '已按已生成的就绪片段重建时间线（尚未渲染成片）。')
        })
      }

      async function handleRender() {
        await run('render', async () => {
          setNotice('')
          const result = await api('video.project.render', { projectId: projectRef.current.id })
          if (result && result.project) applyProject(result.project)
          const output = result && result.render ? result.render.outputPath : ''
          setNotice('成片已渲染并保存' + (output ? '：' + output : '。'))
        })
      }

      function setClipEdit(clipId, key, value) {
        setClipEdits(prev => {
          const current = prev[clipId] || {}
          return Object.assign({}, prev, { [clipId]: Object.assign({}, current, { [key]: value }) })
        })
      }

      async function handleApplyClip(clip) {
        const edits = clipEdits[clip.id] || {}
        const startRaw = edits.start === '' || edits.start == null ? 0 : Number(edits.start)
        if (!Number.isFinite(startRaw) || startRaw < 0) {
          setError('片段起点必须是不小于 0 的数字')
          return
        }
        let durationNum = null
        if (edits.duration != null && String(edits.duration).trim() !== '') {
          durationNum = Number(edits.duration)
          if (!Number.isFinite(durationNum) || durationNum < 0.2) {
            setError('片段时长必须留空（使用完整素材）或不小于 0.2 秒')
            return
          }
        }
        const speedRaw = edits.speed === '' || edits.speed == null ? 1 : Number(edits.speed)
        if (!Number.isFinite(speedRaw) || speedRaw < 0.25 || speedRaw > 4) {
          setError('片段速度必须在 0.25 到 4 之间')
          return
        }
        await run('edit', async () => {
          setNotice('')
          await runEdit([
            { op: 'trim', clipId: clip.id, start: startRaw, duration: durationNum },
            { op: 'speed', clipId: clip.id, rate: speedRaw },
          ], '已应用片段“' + (clip.title || clip.id) + '”的裁剪与速度设置（尚未渲染成片）。')
        })
      }

      async function handleMoveClip(clipId, delta) {
        const current = projectRef.current
        const editNow = current && current.edit ? current.edit : null
        const clips = editNow && Array.isArray(editNow.clips) ? editNow.clips : []
        const index = clips.findIndex(item => item.id === clipId)
        const target = index + delta
        if (index < 0 || target < 0 || target >= clips.length) return
        const ids = clips.map(item => item.id)
        const swap = ids[index]
        ids[index] = ids[target]
        ids[target] = swap
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'reorder_clips', clipIds: ids }], '已调整时间线片段顺序（尚未渲染成片）。')
        })
      }

      async function handleRemoveClip(clip) {
        const ok = typeof window !== 'undefined' && window.confirm('从时间线移除片段“' + (clip.title || clip.id) + '”？素材文件不会被删除。')
        if (!ok) return
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'remove_clip', clipId: clip.id }], '已从时间线移除片段（尚未渲染成片）。')
        })
      }

      async function handleAddClip() {
        if (!addClipMediaId) return
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'add_clip', mediaId: addClipMediaId }], '已把所选视频加入时间线末尾（尚未渲染成片）。')
          setAddClipMediaId('')
        })
      }

      async function handleApplyTransition() {
        const durationNum = Number(transitionDuration === '' ? 0.5 : transitionDuration)
        if (!Number.isFinite(durationNum) || durationNum < 0 || durationNum > 2) {
          setError('转场时长必须在 0 到 2 秒之间')
          return
        }
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'set_transition', type: transitionType, duration: durationNum }], '已应用转场设置（尚未渲染成片）。')
        })
      }

      async function handleUseScriptTransition() {
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'set_transition', useScript: true }], '已恢复按脚本各镜头的转场设置逐镜头渲染（尚未渲染成片）。')
        })
      }

      async function handleToggleSubtitles(checked) {
        await run('edit', async () => {
          setNotice('')
          await runEdit(checked
            ? [{ op: 'set_subtitles', fromScript: true }]
            : [{ op: 'set_subtitles', enabled: false }],
          checked ? '已启用脚本对白字幕烧录（重新渲染后生效）。' : '已关闭字幕烧录（重新渲染后生效）。')
        })
      }

      function setAudioEdit(trackId, key, value) {
        setAudioEdits(prev => {
          const current = prev[trackId] || {}
          return Object.assign({}, prev, { [trackId]: Object.assign({}, current, { [key]: value }) })
        })
      }

      async function handleApplyAudio(track) {
        const edits = audioEdits[track.id] || {}
        const startNum = edits.start === '' || edits.start == null ? 0 : Number(edits.start)
        const volumeNum = edits.volume === '' || edits.volume == null ? 1 : Number(edits.volume)
        if (!Number.isFinite(startNum) || startNum < 0) {
          setError('音轨起点必须是不小于 0 的数字')
          return
        }
        if (!Number.isFinite(volumeNum) || volumeNum < 0 || volumeNum > 4) {
          setError('音轨音量必须在 0 到 4 之间')
          return
        }
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'update_audio', trackId: track.id, start: startNum, volume: volumeNum }], '已更新音轨“' + (track.title || track.id) + '”（尚未渲染成片）。')
        })
      }

      async function handleRemoveAudio(track) {
        const ok = typeof window !== 'undefined' && window.confirm('移除音轨“' + (track.title || track.id) + '”？素材文件不会被删除。')
        if (!ok) return
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'remove_audio', trackId: track.id }], '已移除音轨（尚未渲染成片）。')
        })
      }

      async function handleAddAudio() {
        if (!addAudioMediaId) return
        await run('edit', async () => {
          setNotice('')
          await runEdit([{ op: 'add_audio', mediaId: addAudioMediaId, kind: 'bgm' }], '已添加音轨（尚未渲染成片）。')
          setAddAudioMediaId('')
        })
      }

      async function handleVoiceover() {
        const text = voText.trim()
        if (!text) {
          setError('请填写要配音的文本')
          return
        }
        const settings = status && status.settings ? status.settings : {}
        const voice = voVoice.trim() || settings.ttsVoice || 'alloy'
        const model = voModel.trim() || settings.ttsModel || 'tts-1'
        const speaker = voSpeaker.trim()
        const instructions = voInstructions.trim()
        const speedRaw = voSpeed === '' ? null : Number(voSpeed)
        if (speedRaw !== null && (!Number.isFinite(speedRaw) || speedRaw < 0.25 || speedRaw > 4)) {
          setError('语速必须是 0.25–4 之间的数字（可留空使用默认语速）')
          return
        }
        const startRaw = Number(voStart === '' ? 0 : voStart)
        const start = Number.isFinite(startRaw) && startRaw >= 0 ? startRaw : 0
        const ok = typeof window !== 'undefined' && window.confirm('确认生成 TTS 配音（可选）？\n将调用 new-api 的 /audio/speech 接口（模型 ' + model + '，音色 ' + voice + (speaker ? '，角色 ' + speaker : '') + (instructions ? '，情绪/语气：' + instructions : '') + (speedRaw !== null ? '，语速 ' + speedRaw : '') + '），费用由你配置的 new-api 账户产生，实际以 new-api 账单为准；插件本身不收费。\n视频片段自带原声会被保留，只有需要额外旁白/配音时才需要 TTS；旁白和不同角色建议使用不同音色与情绪说明。\n若服务不支持 TTS 或 instructions，可改用支持该字段的模型（如 gpt-4o-mini-tts），或上传已有音频并加入音轨。')
        if (!ok) return
        await run('voiceover', async () => {
          setNotice('')
          const result = await api('video.project.voiceover', {
            projectId: projectRef.current.id,
            text,
            voice,
            model,
            start,
            ...(speaker ? { speaker } : {}),
            ...(instructions ? { instructions } : {}),
            ...(speedRaw !== null ? { speed: speedRaw } : {}),
            confirmPaid: true,
          })
          if (result && result.project) applyProject(result.project)
          setVoText('')
          setNotice('配音已生成并加入音轨' + (result && result.media && result.media.name ? '：' + result.media.name : '') + (result && result.trackId ? '（音轨 ' + result.trackId + '）' : '') + '。')
        })
      }

      function renderSceneEditor(scene, sceneIndex) {
        const shotsInScene = Array.isArray(scene.shots) ? scene.shots : []
        return h('div', { key: scene.id || ('scene-' + sceneIndex), className: 'phvid-scene' },
          h('div', { className: 'phvid-scene-head' },
            h('span', { className: 'phvid-h' }, '场景 ' + (sceneIndex + 1) + (scene.title ? ' · ' + scene.title : '')),
            h('div', { className: 'phvid-row' },
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => addShot(sceneIndex), disabled: Boolean(busy) }, '添加镜头'),
              h('button', { className: 'phimg-btn phimg-btn-sm phimg-btn-danger', type: 'button', onClick: () => removeScene(sceneIndex), disabled: Boolean(busy) }, '移除场景'),
            ),
          ),
          vText('场景标题', scene.title || '', value => updateScene(sceneIndex, 'title', value)),
          h('div', { className: 'phvid-grid2' },
            vText('地点', scene.location || '', value => updateScene(sceneIndex, 'location', value)),
            vText('时间', scene.timeOfDay || '', value => updateScene(sceneIndex, 'timeOfDay', value)),
          ),
          vArea('场景概述', scene.summary || '', value => updateScene(sceneIndex, 'summary', value), { rows: 2 }),
          shotsInScene.map((shot, shotIndex) => renderShotEditor(shot, sceneIndex, shotIndex, shotsInScene.length)),
          shotsInScene.length ? null : h('div', { className: 'phvid-warn' }, '该场景还没有镜头；建议至少添加一个镜头（保存后服务器会自动补一个默认镜头）。'),
        )
      }

      function renderShotEditor(shot, sceneIndex, shotIndex, totalShots) {
        const sid = shot.id || ('shot-' + shotIndex)
        return h('details', { key: sid, className: 'phvid-shot' },
          h('summary', null,
            h('span', { className: 'phvid-h' }, '镜头 ' + (shotIndex + 1) + ' · ' + (shot.title || sid)),
            h('span', { className: 'phimg-muted' }, '约 ' + (shot.duration == null || shot.duration === '' ? '?' : shot.duration) + ' 秒'),
          ),
          vText('镜头标题', shot.title || '', value => updateShot(sceneIndex, shotIndex, 'title', value)),
          vArea('画面概述', shot.summary || '', value => updateShot(sceneIndex, shotIndex, 'summary', value), { rows: 2 }),
          h('div', { className: 'phvid-grid3' },
            vText('时长（4-30 秒）', shot.duration == null ? '' : shot.duration, value => updateShot(sceneIndex, shotIndex, 'duration', value), { type: 'number', min: 4, max: 30, step: 1 }),
            vText('景别', shot.shotSize || '', value => updateShot(sceneIndex, shotIndex, 'shotSize', value), { placeholder: '中景' }),
            vText('运镜', shot.cameraMovement || '', value => updateShot(sceneIndex, shotIndex, 'cameraMovement', value), { placeholder: '缓慢推轨 dolly in' }),
          ),
          vText('镜头/焦距', shot.lens || '', value => updateShot(sceneIndex, shotIndex, 'lens', value)),
          vArea('主体动作（subjectAction）', shot.subjectAction || '', value => updateShot(sceneIndex, shotIndex, 'subjectAction', value), { rows: 2 }),
          vArea('表演 / 情绪（performance）', shot.performance || '', value => updateShot(sceneIndex, shotIndex, 'performance', value), { rows: 2 }),
          h('div', { className: 'phvid-grid2' },
            vText('光影（lighting）', shot.lighting || '', value => updateShot(sceneIndex, shotIndex, 'lighting', value)),
            vText('转场（transition）', shot.transition || '', value => updateShot(sceneIndex, shotIndex, 'transition', value)),
          ),
          vText('特效与粒子（vfx）', shot.vfx || '', value => updateShot(sceneIndex, shotIndex, 'vfx', value)),
          vText('声音设计（sound）', shot.sound || '', value => updateShot(sceneIndex, shotIndex, 'sound', value)),
          vText('对白（dialogue）', shot.dialogue || '', value => updateShot(sceneIndex, shotIndex, 'dialogue', value)),
          vArea('分镜图提示词（imagePrompt）', shot.imagePrompt || '', value => updateShot(sceneIndex, shotIndex, 'imagePrompt', value), { rows: 3 }),
          vArea('视频提示词（videoPrompt）', shot.videoPrompt || '', value => updateShot(sceneIndex, shotIndex, 'videoPrompt', value), { rows: 4 }),
          h('div', { className: 'phvid-shot-actions' },
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => moveShot(sceneIndex, shotIndex, -1), disabled: Boolean(busy) || shotIndex === 0 }, '上移'),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => moveShot(sceneIndex, shotIndex, 1), disabled: Boolean(busy) || shotIndex >= totalShots - 1 }, '下移'),
            h('button', { className: 'phimg-btn phimg-btn-sm phimg-btn-danger', type: 'button', onClick: () => removeShot(sceneIndex, shotIndex), disabled: Boolean(busy) }, '移除镜头'),
          ),
        )
      }

      const currentProject = project
      const approvals = currentProject && currentProject.approvals ? currentProject.approvals : {}
      const stageKey = currentProject ? currentProject.stage : ''
      const stageIndex = Math.max(0, VIDEO_STAGE_DEFS.findIndex(item => item[0] === stageKey))
      const summary = currentProject && currentProject.summary ? currentProject.summary : null
      const shots = currentProject && Array.isArray(currentProject.shots) ? currentProject.shots : []
      const mediaList = currentProject && Array.isArray(currentProject.media) ? currentProject.media : []
      const imageMedia = mediaList.filter(item => item.kind === 'image')
      const videoMedia = mediaList.filter(item => item.kind === 'video')
      const audioMedia = mediaList.filter(item => item.kind === 'audio' || item.hasAudio)
      const allTasks = currentProject && Array.isArray(currentProject.tasks) ? currentProject.tasks : []
      const edit = currentProject && currentProject.edit
        ? currentProject.edit
        : { clips: [], transition: { type: 'none', duration: 0.5 }, audioTracks: [], subtitles: { enabled: false }, render: {}, revision: 0 }
      const timelineClips = Array.isArray(edit.clips) ? edit.clips : []
      const audioTracks = Array.isArray(edit.audioTracks) ? edit.audioTracks : []
      const tlTimeline = currentProject && currentProject.timeline ? currentProject.timeline : null
      const tlBaseTotal = phTimelineDuration(tlTimeline)
      const tlViewTimeline = trimDrag && tlTimeline ? phApplyTrimPreview(tlTimeline, trimDrag) : tlTimeline
      const tlViewTotal = phTimelineDuration(tlViewTimeline)
      const tlClips = tlViewTimeline && Array.isArray(tlViewTimeline.clips) ? tlViewTimeline.clips : []
      const tlAudioTracks = tlViewTimeline && Array.isArray(tlViewTimeline.audioTracks) ? tlViewTimeline.audioTracks : []
      const tlPlayhead = phClamp(playhead, 0, tlViewTotal)
      const tlActiveClip = tlTimeline ? phFindClipAt(tlTimeline.clips || [], phClamp(playhead, 0, tlBaseTotal), tlBaseTotal) : null
      const tlFps = tlTimeline && Number(tlTimeline.fps) > 0 ? Number(tlTimeline.fps) : 30
      const tlAssetStatus = phTimelineAssetStatus(tlTimeline)
      const tlFrames = mediaList.filter(item => item.role === 'frame').slice().reverse()
      const tlRulerTicks = phRulerTicks(tlViewTotal, timelineZoom)
      const tlPlayPercent = tlViewTotal > 0 ? phClamp(tlPlayhead / tlViewTotal * 100, 0, 100) : 0
      const tlActiveIndex = tlActiveClip ? tlClips.findIndex(clip => clip.id === tlActiveClip.id) : -1
      const tlLocalInfo = (function () {
        if (!tlActiveClip) return null
        const offset = Number(tlActiveClip.offset) || 0
        const duration = Math.max(0, Number(tlActiveClip.duration) || 0)
        const local = tlPlayhead - offset
        const speed = Number(tlActiveClip.speed) > 0 ? Number(tlActiveClip.speed) : 1
        const inside = local >= -1e-6 && local <= duration + 1e-6
        return { local: phClamp(local, 0, duration), duration, speed, inside, kind: tlActiveClip.kind }
      })()
      const tlBusyOrDragging = Boolean(busy) || Boolean(trimDrag)
      const tlCanSplit = Boolean(tlLocalInfo && tlLocalInfo.inside && tlLocalInfo.kind === 'video' && !tlBusyOrDragging
        && tlLocalInfo.local >= 0.05 && tlLocalInfo.duration - tlLocalInfo.local >= 0.05
        && tlLocalInfo.local * tlLocalInfo.speed >= 0.06 && (tlLocalInfo.duration - tlLocalInfo.local) * tlLocalInfo.speed >= 0.06)
      const tlCanExtract = Boolean(tlLocalInfo && tlLocalInfo.inside && tlLocalInfo.kind === 'video' && !tlBusyOrDragging)
      const tlSelectedClip = tlClips.find(clip => clip.id === selectedClipId) || null
      const tlSelectedIndex = tlClips.findIndex(clip => clip.id === selectedClipId)
      const renders = currentProject && Array.isArray(currentProject.renders) ? currentProject.renders : []
      const latestRender = renders.find(item => item.id === (currentProject && currentProject.latestRenderId)) || (renders.length ? renders[renders.length - 1] : null)
      const settings = status && status.settings ? status.settings : {}
      const ttsModelDefault = settings.ttsModel || 'tts-1'
      const ttsVoiceDefault = settings.ttsVoice || 'alloy'
      const newAspectDefault = settings.videoDefaultAspect || '16:9'
      const newResolutionDefault = settings.videoDefaultResolution || '1080p'
      const aspectOptions = Array.isArray(settings.videoAspects) && settings.videoAspects.length ? settings.videoAspects : VIDEO_ASPECT_OPTIONS
      const resolutionOptions = Array.isArray(settings.videoResolutions) && settings.videoResolutions.length ? settings.videoResolutions : VIDEO_RESOLUTION_OPTIONS
      const videoInfo = status && status.video ? status.video : null
      const ffmpeg = videoInfo && videoInfo.ffmpeg ? videoInfo.ffmpeg : null
      const ffmpegBlock = ffmpeg && !ffmpeg.available
        ? h('div', { className: 'phvid-warn error', role: 'alert' }, 'FFmpeg / FFprobe 不可用，视频渲染与字幕烧录会失败：' + (ffmpeg.error || '未找到可执行文件') + '。请到 设置 → 图片与视频 检查 FFmpeg / FFprobe 路径。')
        : null
      const videoTypeOptions = videoInfo && Array.isArray(videoInfo.videoTypes) ? videoInfo.videoTypes : []
      const videoTypeSelectOptions = [['', '通用（默认电影风格）']].concat(videoTypeOptions.map(item => [item.id, item.label]))

      function videoTypeById(id) {
        return videoTypeOptions.find(item => item && item.id === id) || null
      }

      function changeNewVideoType(value) {
        setNewVideoType(value || '')
        const found = videoTypeById(value)
        if (found) {
          if (found.aspectRatio) setNewAspect(found.aspectRatio)
          if (found.resolution) setNewResolution(found.resolution)
        } else {
          setNewAspect('')
          setNewResolution('')
        }
      }

      async function handleSetVideoType(nextType) {
        const current = projectRef.current
        if (!current || !current.id) return
        const nextId = nextType || ''
        if ((current.videoType || '') === nextId) return
        const found = videoTypeById(nextId)
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          const message = found
            ? '将项目视频类型设为「' + found.label + '」并套用其风格模板？\n\n这会覆盖脚本里的视觉风格、色彩、光影、镜头、胶片质感、避免内容与连续性等风格字段，并重新编译全部提示词；脚本确认与分镜图确认会被重置，提示词变化的分镜图/视频片段会标记为已过期。\n\n类型说明：' + found.description + '\n配音建议：' + found.voiceGuide
            : '将视频类型设为“通用”？\n\n会移除视频类型标记并重新编译提示词（保留当前风格字段）；脚本确认与分镜图确认会被重置，提示词变化的分镜图/视频片段会标记为已过期。'
          if (!window.confirm(message)) return
        }
        await run('videoType', async () => {
          setNotice('')
          const next = await api('video.project.setType', { projectId: current.id, videoType: nextId, applyStyle: true })
          if (projectRef.current && projectRef.current.id === current.id) {
            applyProject(next, { force: true })
            setClipPreview(null)
            clipPreviewSigRef.current = ''
            await fetchProjectList(sessionId).catch(() => {})
          }
          setNotice('已' + (next && next.videoTypeInfo ? '套用视频类型「' + next.videoTypeInfo.label + '」的风格模板' : '移除视频类型标记') + '并重新编译提示词；请检查脚本并重新确认脚本与分镜图。')
        })
      }

      function renderScriptCard() {
        if (!currentProject) return null
        if (!draft) {
          return h('div', { className: 'phvid-card' },
            h('div', { className: 'phvid-h' }, '① 脚本与分镜规划'),
            h('p', { className: 'phimg-muted' }, '项目还没有脚本草稿，请刷新或新建项目。'),
          )
        }
        const style = draft.style || {}
        const characters = Array.isArray(draft.characters) ? draft.characters : []
        const scenes = Array.isArray(draft.scenes) ? draft.scenes : []
        const scriptApproved = Boolean(approvals.scriptAt)
        const projectType = currentProject.videoTypeInfo || null
        const projectTypeId = currentProject.videoType || ''
        const characterImages = mediaList.filter(item => item.kind === 'image' && (item.role === 'character' || item.role === 'upload'))
        const totalShotDuration = shots.reduce((sum, shot) => sum + (Number(shot.duration) || 0), 0)
        return h('details', { className: 'phvid-card', open: !scriptApproved || draftDirty },
          h('summary', { className: 'phvid-summary' }, '① 脚本与分镜规划',
            projectType ? h('span', { className: 'phvid-badge' }, projectType.label) : null,
            scriptApproved ? h('span', { className: 'phvid-badge ok' }, '脚本已确认') : h('span', { className: 'phvid-badge warn' }, '待确认'),
            draftDirty ? h('span', { className: 'phvid-badge warn' }, '草稿未保存') : null,
          ),
          draftDirty ? h('div', { className: 'phvid-warn' }, '脚本草稿有未保存的修改；请先点击“保存脚本”。保存脚本或重新编译提示词会重置脚本与分镜图确认。') : null,
          h('div', { className: 'phvid-duration-row' },
            h('span', null, '当前镜头合计约 ' + formatSeconds(totalShotDuration) + ' 秒' + (currentProject.targetDuration ? ' · 目标总时长 ' + currentProject.targetDuration + ' 秒' : ' · 未设置目标总时长')),
            h('span', { className: 'phvid-label' }, '按总时长重新拆分'),
            h('input', {
              className: 'phimg-input',
              type: 'number',
              min: 4,
              max: 900,
              step: 1,
              value: rebuildDuration,
              placeholder: String(currentProject.targetDuration || Math.round(totalShotDuration) || 30),
              onChange: event => setRebuildDuration(event.target.value),
              'aria-label': '重新拆分的目标总时长（秒，4-900）',
              disabled: Boolean(busy),
            }),
            h('span', { className: 'phimg-muted' }, '秒（4–900）'),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: handleRebuildDuration, disabled: Boolean(busy), title: '按目标总时长重新拆分镜头数量与时长（会重置脚本与分镜图确认）' }, busy === 'setDuration' ? '拆分中…' : '按总时长重新拆分'),
          ),
          h('div', { className: 'phvid-grid2' },
            vText('脚本标题', draft.title || '', value => setDraftProp('title', value)),
            vText('一句话梗概', draft.logline || '', value => setDraftProp('logline', value)),
          ),
          h('div', { className: 'phvid-subhead' }, '视频类型（决定风格模板）'),
          h('div', { className: 'phvid-row' },
            h('select', {
              className: 'phimg-select',
              value: projectTypeId,
              'aria-label': '视频类型',
              disabled: Boolean(busy),
              onChange: event => handleSetVideoType(event.target.value),
            }, videoTypeSelectOptions.map(item => h('option', { key: item[0], value: item[0] }, item[1]))),
            h('span', { className: 'phimg-muted' }, '选择后套用该类型的风格模板并重编译提示词；切换会重置脚本与分镜图确认'),
          ),
          h('div', { className: 'phvid-footer-note' }, projectType
            ? '类型「' + projectType.label + '」：' + projectType.description + ' 默认画幅 ' + projectType.aspectRatio + ' · 建议总时长 ' + projectType.suggestedDuration + ' 秒。配音建议：' + projectType.voiceGuide
            : '当前未选择视频类型，沿用通用电影风格；选择内置类型（如 带货视频 / 真人带货视频 / 短剧 / 搞怪短视频）后会自动套用对应的画面风格、光影、镜头、节奏、画幅、建议总时长与提示词约束。'),
          h('div', { className: 'phvid-subhead' }, '视觉风格（写入提示词）'),
          h('div', { className: 'phvid-grid2' },
            vText('视觉风格', style.visualStyle || '', value => setStyleProp('visualStyle', value)),
            vText('色彩基调', style.colorPalette || '', value => setStyleProp('colorPalette', value)),
            vText('光影', style.lighting || '', value => setStyleProp('lighting', value)),
            vText('镜头/焦距', style.lens || '', value => setStyleProp('lens', value)),
            vText('胶片与运动质感', style.film || '', value => setStyleProp('film', value)),
            vSelect('画幅', style.aspectRatio || '16:9', aspectOptions.map(item => [item, item]), value => setStyleProp('aspectRatio', value)),
            vSelect('清晰度', style.resolution || '1080p', resolutionOptions.map(item => [item, item]), value => setStyleProp('resolution', value)),
          ),
          vArea('避免内容（negative）', style.negative || '', value => setStyleProp('negative', value), { rows: 2 }),
          vArea('连续性约束（continuity）', style.continuity || '', value => setStyleProp('continuity', value), { rows: 2 }),

          h('div', { className: 'phvid-subhead' }, '角色（' + characters.length + '）'),
          characters.length
            ? characters.map((character, index) => {
              const refMedia = character.referenceMediaId ? mediaList.find(item => item.id === character.referenceMediaId) : null
              const refUrl = refMedia ? (refMedia.url || ('/ph-image/video-file/' + currentProject.id + '/' + refMedia.id)) : ''
              const pickedRef = charRefEdits[character.id] || ''
              return h('div', { key: character.id || ('char-' + index), className: 'phvid-scene' },
                h('div', { className: 'phvid-scene-head' },
                  h('span', { className: 'phvid-h' }, '角色 ' + (index + 1) + (character.name ? ' · ' + character.name : '') + (character.id === 'char-main' ? '（主角）' : '')),
                  h('button', { className: 'phimg-btn phimg-btn-sm phimg-btn-danger', type: 'button', onClick: () => removeCharacter(index), disabled: Boolean(busy) }, '移除角色'),
                ),
                h('div', { className: 'phvid-char-ref' },
                  refUrl
                    ? h('img', { className: 'phvid-char-refthumb', src: refUrl, alt: '角色 ' + (character.name || character.id) + ' 的参考图', loading: 'lazy', title: '点击查看大图', style: { cursor: 'zoom-in' }, onClick: () => setMediaViewer({ kind: 'image', url: refUrl, title: '角色参考图 · ' + (character.name || character.id) }) })
                    : h('div', { className: 'phvid-char-refempty' }, '尚未绑定参考图'),
                  h('div', { className: 'phvid-char-refbody' },
                    h('div', { className: 'phimg-muted' }, refUrl
                      ? '参考图：' + (refMedia.name || refMedia.id)
                      : (character.referenceAssetId
                        ? '尚未绑定参考图（已有图片素材引用 ' + character.referenceAssetId + '，可重新选择项目图片）'
                        : '尚未绑定参考图')),
                    h('div', { className: 'phvid-char-refrow' },
                      h('select', {
                        className: 'phimg-select',
                        value: pickedRef,
                        onChange: event => setCharRefEdits(prev => Object.assign({}, prev, { [character.id]: event.target.value })),
                        'aria-label': '为角色 ' + (character.name || character.id) + ' 选择参考图图片素材',
                        disabled: Boolean(busy) || !characterImages.length,
                      },
                        h('option', { value: '' }, characterImages.length ? '选择图片素材（角色/上传）…' : '暂无可选图片素材（请先上传）'),
                        characterImages.map(item => h('option', { key: item.id, value: item.id }, (item.name || item.id) + ' · ' + item.id + (item.width ? ' · ' + item.width + '×' + item.height : ''))),
                      ),
                      h('button', {
                        className: 'phimg-btn phimg-btn-sm',
                        type: 'button',
                        onClick: () => handleSetCharacterReference(character),
                        disabled: Boolean(busy) || !pickedRef,
                        title: pickedRef ? '把所选图片素材绑定为该角色的参考图（会保存脚本并重置确认状态）' : '请先选择一张项目图片素材',
                      }, busy === 'addCharacter' ? '保存中…' : '设为角色参考图'),
                    ),
                  ),
                ),
                vText('角色名', character.name || '', value => updateCharacter(index, 'name', value)),
                vArea('角色描述', character.description || '', value => updateCharacter(index, 'description', value), { rows: 2 }),
                vText('服装 / 造型', character.wardrobe || '', value => updateCharacter(index, 'wardrobe', value)),
              )
            })
            : h('p', { className: 'phimg-muted' }, '暂无角色；角色设定会写入分镜图与视频提示词。'),
          h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: addCharacter, disabled: Boolean(busy) }, '添加角色'),
          ),
          h('div', { className: 'phvid-addchar' },
            h('input', {
              className: 'phimg-input',
              value: newCharName,
              onChange: event => setNewCharName(event.target.value),
              placeholder: '新角色名称（默认：新角色）',
              'aria-label': '新角色名称',
              spellCheck: false,
              disabled: Boolean(busy),
            }),
            h('select', {
              className: 'phimg-select',
              value: newCharRefMediaId,
              onChange: event => setNewCharRefMediaId(event.target.value),
              'aria-label': '新角色的参考图图片素材',
              disabled: Boolean(busy) || !characterImages.length,
            },
              h('option', { value: '' }, characterImages.length ? '参考图（可选，角色/上传图片）…' : '暂无可选参考图'),
              characterImages.map(item => h('option', { key: item.id, value: item.id }, (item.name || item.id) + ' · ' + item.id)),
            ),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: handleAddCharacterWithRef, disabled: Boolean(busy) || !draft }, busy === 'addCharacter' ? '保存中…' : '添加角色并绑定参考图'),
          ),
          h('div', { className: 'phvid-footer-note' }, '“添加角色”只加入本地草稿；“设为角色参考图”/“添加角色并绑定参考图”会立即调用 video.project.addCharacter 写入项目（含角色名、描述、造型与参考图），并重置脚本与分镜图确认，请随后保存脚本。'),

          h('div', { className: 'phvid-subhead' }, '场景与镜头（' + scenes.length + ' 个场景）'),
          scenes.map((scene, sceneIndex) => renderSceneEditor(scene, sceneIndex)),
          h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: addScene, disabled: Boolean(busy) }, '添加场景'),
          ),

          h('div', { className: 'phvid-shot-actions' },
            h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: handleSaveScript, disabled: Boolean(busy) || !draftDirty, title: draftDirty ? '保存脚本草稿' : '没有未保存的修改' }, busy === 'saveScript' ? '保存中…' : '保存脚本'),
            h('button', { className: 'phimg-btn', type: 'button', onClick: handleCompilePrompts, disabled: Boolean(busy) }, busy === 'compile' ? '重编译中…' : '重编译提示词'),
            scriptApproved
              ? h('button', { className: 'phimg-btn phimg-btn-danger', type: 'button', onClick: () => handleApproveScript(false), disabled: Boolean(busy) }, '撤销脚本确认')
              : h('button', { className: 'phimg-btn', type: 'button', onClick: () => handleApproveScript(true), disabled: Boolean(busy) || draftDirty || !draft }, '确认脚本（进入分镜阶段）'),
          ),
          h('div', { className: 'phvid-footer-note' }, '保存脚本会重置脚本确认与分镜图确认；“重编译提示词”会先保存脚本再覆盖所有镜头的手工提示词（imagePrompt / videoPrompt）。脚本变化后已生成的图片/视频会标记为“已过期”，需要重新生成。'),
        )
      }

      function renderStoryboardShot(shot) {
        const image = shot.image || {}
        const url = shotImageUrl(currentProject, shot)
        const ready = image.status === 'ready' && !image.stale
        const bad = image.status === 'failed' || image.status === 'cancelled' || image.status === 'unknown'
        const refIds = Array.isArray(image.referenceMediaIds) && image.referenceMediaIds.length
          ? image.referenceMediaIds
          : (image.referenceMediaId ? [image.referenceMediaId] : [])
        return h('div', { key: shot.id, className: 'phvid-shot-card' },
          h('div', { className: 'phvid-row between' },
            h('div', null,
              h('div', { className: 'phvid-h' }, shot.id + ' · ' + (shot.title || '镜头')),
              h('div', { className: 'phimg-muted' }, (shot.duration || '?') + ' 秒' + (shot.sceneTitle ? ' · ' + shot.sceneTitle : '') + (shot.shotSize ? ' · ' + shot.shotSize : '') + (shot.cameraMovement ? ' · ' + shot.cameraMovement : '')),
            ),
            h('span', { className: 'phvid-badge' + (ready ? ' ok' : bad ? ' error' : image.stale ? ' warn' : '') }, imageStatusLabel(image) + (image.stale ? ' · 已过期' : '')),
          ),
          url ? h('img', { className: 'phvid-thumb', src: url, alt: '镜头 ' + shot.id + ' 的分镜图', loading: 'lazy', title: '点击查看大图', style: { cursor: 'zoom-in' }, onClick: () => setMediaViewer({ kind: 'image', url, title: '分镜图 · ' + shot.id + ' ' + (shot.title || '') }) }) : null,
          image.stale ? h('div', { className: 'phvid-warn' }, '已过期：脚本/提示词已修改，请重生成该镜头后才能用于视频生成。') : null,
          image.error ? h('div', { className: 'phvid-warn error' }, '图片任务错误：' + image.error) : null,
          image.mediaId && !image.assetId ? h('div', { className: 'phimg-muted' }, '分镜图来源：上传素材 ' + image.mediaId) : null,
          refIds.length ? h('div', { className: 'phimg-muted' }, '生成时使用的参考源（' + refIds.length + '）：' + refIds.map(id => {
            const media = mediaList.find(item => item.id === id)
            return media ? (media.name || media.id) : id
          }).join('；')) : null,
          h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
            url ? h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => setMediaViewer({ kind: 'image', url, title: '分镜图 · ' + shot.id + ' ' + (shot.title || '') }) }, '查看图片') : null,
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => handleRegenerateShot(shot.id), disabled: Boolean(busy) || !approvals.scriptAt }, busy === 'images' ? '处理中…' : '重生成'),
          ),
        )
      }

      function renderStoryboardCard() {
        if (!currentProject) return null
        const scriptApproved = Boolean(approvals.scriptAt)
        const imagesApproved = Boolean(approvals.imagesAt)
        const blockers = []
        if (!scriptApproved) blockers.push('脚本尚未确认')
        if (!shots.length) blockers.push('脚本里没有镜头')
        const pending = shots.filter(shot => {
          const image = shot.image || {}
          return image.status !== 'ready' || image.stale || !(image.assetId || image.mediaId)
        }).map(shot => shot.id)
        if (pending.length) blockers.push('分镜图未就绪或已过期：' + pending.join('、'))
        const referenceOptions = mediaList.filter(item => item.kind === 'image' && (item.role === 'character' || item.role === 'upload'))
        return h('details', { className: 'phvid-card', open: scriptApproved && !imagesApproved },
          h('summary', { className: 'phvid-summary' }, '② 分镜图',
            scriptApproved ? h('span', { className: 'phvid-badge ok' }, '脚本已确认') : h('span', { className: 'phvid-badge warn' }, '等待脚本确认'),
            imagesApproved ? h('span', { className: 'phvid-badge ok' }, '分镜图已确认') : h('span', { className: 'phvid-badge' }, '分镜图待确认'),
          ),
          h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
            h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: handleGenerateImages, disabled: Boolean(busy) || !scriptApproved || draftDirty }, busy === 'images' ? '生成中…' : '生成分镜图'),
            h('button', { className: 'phimg-btn', type: 'button', onClick: () => handleApproveImages(true), disabled: Boolean(busy) || imagesApproved || blockers.length > 0 }, '确认分镜图（用于视频生成）'),
            imagesApproved ? h('button', { className: 'phimg-btn phimg-btn-danger', type: 'button', onClick: () => handleApproveImages(false), disabled: Boolean(busy) }, '撤销分镜图确认') : null,
          ),
          h('div', { className: 'phvid-clip-audio', style: { alignItems: 'flex-start' } },
            h('label', { className: 'phvid-row' },
              h('input', {
                type: 'checkbox',
                checked: useReferenceImages,
                onChange: event => setUseReferenceImages(event.target.checked),
                disabled: Boolean(busy),
                'aria-label': '使用角色/参考图生成分镜',
              }),
              h('span', null, '使用角色/参考图生成分镜'),
            ),
            h('select', {
              className: 'phimg-select',
              value: imageReferenceMediaId,
              onChange: event => setImageReferenceMediaId(event.target.value),
              'aria-label': '本次分镜生成指定的参考图素材（可选）',
              disabled: Boolean(busy) || !useReferenceImages,
              style: { flex: '1', minWidth: '150px', width: 'auto' },
            },
              h('option', { value: '' }, '参考图：自动（使用角色已绑定的参考图）'),
              referenceOptions.map(item => h('option', { key: item.id, value: item.id }, '指定参考图：' + (item.name || item.id) + ' · ' + item.id)),
            ),
          ),
          h('div', { className: 'phvid-footer-note' }, '勾选“使用角色/参考图生成分镜”后，参考图会通过图片编辑/生成流程用于创建或精修每个镜头的分镜关键帧；每张分镜图会记录 image.referenceMediaId 表示所使用的参考源。也可在上方为本次批次指定一张项目图片素材；取消勾选则按纯文本提示词生成。'),
          blockers.length ? h('div', { className: 'phvid-warn' }, '确认分镜图前需解决：' + blockers.join('；')) : null,
          draftDirty ? h('div', { className: 'phvid-warn' }, '脚本草稿有未保存修改，请先保存脚本后再生成或确认分镜图。') : null,
          !scriptApproved ? h('div', { className: 'phvid-footer-note' }, '请先在“① 脚本与分镜规划”保存并确认脚本。') : null,
          h('div', { className: 'phvid-footer-note' }, '“生成分镜图”会调用你配置的 new-api 图片模型（费用由 new-api 账户产生，实际以 new-api 账单为准，插件本身不收费）；仅提交尚未就绪或已过期的镜头，“重生成”会强制重做该镜头。可用下方“项目素材”上传图片并设为分镜图。'),
          h('div', { className: 'phvid-list' },
            shots.length ? shots.map(shot => renderStoryboardShot(shot)) : h('p', { className: 'phimg-muted' }, '脚本里没有镜头。'),
          ),
        )
      }

      function renderMediaCard() {
        if (!currentProject) return null
        const replaceTargetShot = replaceShotId || (shots.length ? shots[0].id : '')
        return h('details', { className: 'phvid-card' },
          h('summary', { className: 'phvid-summary' }, '项目素材（上传 / 替换分镜图）',
            h('span', { className: 'phimg-muted' }, mediaList.length + ' 个素材'),
          ),
          h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
            h('label', { className: 'phimg-btn phimg-btn-sm' },
              uploading ? '上传中…' : '上传素材（图片/音频/视频，≤40MB）',
              h('input', { type: 'file', accept: 'video/*,audio/*,image/*', onChange: handleUpload, disabled: uploading || Boolean(busy), style: { display: 'none' }, 'aria-label': '上传项目素材' }),
            ),
          ),
          h('div', { className: 'phvid-footer-note' }, '上传的素材保存在项目文件夹；图片可设为分镜图，视频可加入时间线，音频可加入音轨。单个文件不超过 40 MB。'),
          imageMedia.length && shots.length ? h('div', { className: 'phvid-block' },
            h('div', { className: 'phvid-subhead' }, '把上传的图片设为分镜图'),
            h('div', { className: 'phvid-row' },
              h('select', { className: 'phimg-select', value: replaceTargetShot, onChange: event => setReplaceShotId(event.target.value), 'aria-label': '选择要替换分镜图的镜头', disabled: Boolean(busy) },
                shots.map(shot => h('option', { key: shot.id, value: shot.id }, shot.id + ' · ' + (shot.title || ''))),
              ),
              h('select', { className: 'phimg-select', value: replaceMediaId, onChange: event => setReplaceMediaId(event.target.value), 'aria-label': '选择图片素材', disabled: Boolean(busy) },
                h('option', { value: '' }, '选择图片素材…'),
                imageMedia.map(item => h('option', { key: item.id, value: item.id }, (item.name || item.id) + ' · ' + item.id + (item.width ? ' · ' + item.width + '×' + item.height : ''))),
              ),
            ),
            h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: handleSetShotImage, disabled: Boolean(busy) || !replaceMediaId || !replaceTargetShot || !approvals.scriptAt }, '设为镜头 ' + (replaceTargetShot || '…') + ' 分镜图'),
            ),
            !approvals.scriptAt ? h('div', { className: 'phvid-footer-note' }, '需先确认脚本才能替换分镜图。') : null,
          ) : null,
          mediaList.length
            ? h('div', { className: 'phvid-list' },
              mediaList.slice().reverse().map(item => h('div', { key: item.id, className: 'phvid-media' },
                h('div', { className: 'phvid-row between' },
                  h('span', { className: 'phvid-h' }, item.kind + ' · ' + (item.name || item.id)),
                  h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => {
                    const url = item.url || ('/ph-image/video-file/' + currentProject.id + '/' + item.id)
                    setMediaViewer({ kind: item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'audio' : 'image', url, title: item.kind + ' · ' + (item.name || item.id), download: item.name || '' })
                  } }, '查看'),
                ),
                h('div', { className: 'phimg-muted' }, item.id + (item.role ? ' · ' + item.role : '') + (item.duration ? ' · ' + formatSeconds(item.duration) + ' 秒' : '') + (item.bytes ? ' · ' + formatBytes(item.bytes) : '')),
              )),
            )
            : h('p', { className: 'phimg-muted', style: { marginTop: '6px' } }, '还没有项目素材。'),
        )
      }

      function renderShotClipRow(shot) {
        const clip = shot.clip || {}
        const task = shotClipTask(currentProject, shot)
        const clipState = clip.status || 'none'
        const progress = task && typeof task.progress === 'number' ? task.progress : 0
        const ready = clipState === 'ready' && clip.mediaId && !clip.stale
        const url = clip.mediaId ? '/ph-image/video-file/' + currentProject.id + '/' + clip.mediaId : ''
        const clipError = clip.error || (task && task.error && task.error.message) || ''
        const activeStatuses = ['creating', 'queued', 'in_progress', 'completed']
        return h('div', { key: shot.id, className: 'phvid-shot-card' },
          h('div', { className: 'phvid-row between' },
            h('div', null,
              h('div', { className: 'phvid-h' }, shot.id + ' · ' + (shot.title || '镜头')),
              h('div', { className: 'phimg-muted' }, (clip.mode || '未选择模式') + ' · ' + (shot.duration || '?') + ' 秒' + (task && task.id ? ' · 任务 ' + task.id : '') + (task && task.attempt > 1 ? ' · 自动重试 ' + task.attempt + '/' + task.maxAttempts : '')),
            ),
            h('span', { className: 'phvid-badge' + (ready ? ' ok' : ['failed', 'unknown', 'create_unknown', 'cancelled'].indexOf(clipState) >= 0 ? ' error' : '') }, clipStatusLabel(clipState) + (clip.stale ? ' · 已过期' : '')),
          ),
          activeStatuses.indexOf(clipState) >= 0 || (task && activeStatuses.indexOf(task.status) >= 0)
            ? h('div', { className: 'phvid-progress', 'aria-label': '任务进度' }, h('div', { style: { width: Math.min(100, Math.max(0, progress)) + '%' } }))
            : null,
          task && task.deliveryStatus && task.deliveryStatus !== 'ready'
            ? h('div', { className: 'phvid-warn' }, '交付状态：' + task.deliveryStatus + (task.deliveryStatus === 'processing' ? '（供应商仍在处理，完成后会自动下载）' : ''))
            : null,
          clipError ? h('div', { className: 'phvid-warn error' }, clipError) : null,
          task && task.downloadError ? h('div', { className: 'phvid-warn error' }, '下载失败：' + task.downloadError + '（点击“刷新进度”或“等待全部完成”会重试下载）') : null,
          task && task.outcomeUnknown ? h('div', { className: 'phvid-warn error' }, '结果未知：供应商可能已受理并计费，请先检查供应商任务记录，不要直接重复提交。') : null,
          task && task.outputPath ? h('div', { className: 'phimg-muted' }, '输出：' + task.outputPath) : null,
          url ? h('div', { className: 'phvid-row', style: { marginTop: '4px' } },
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => setMediaViewer({ kind: 'video', url, title: '视频片段 · ' + shot.id + ' ' + (shot.title || '') }) }, '查看片段'),
          ) : null,
        )
      }

      function renderClipsCard() {
        if (!currentProject) return null
        const scriptApproved = Boolean(approvals.scriptAt)
        const imagesApproved = Boolean(approvals.imagesAt)
        const preview = clipPreview
        const failedShots = shots.filter(shot => shot.clip && (shot.clip.status === 'failed' || shot.clip.status === 'cancelled'))
        const failedShotIds = failedShots.map(shot => shot.id)
        return h('details', { className: 'phvid-card', open: imagesApproved || stageKey === 'clips_in_progress' || stageKey === 'clips_ready' },
          h('summary', { className: 'phvid-summary' }, '③ 视频片段（调用视频模型，按 new-api 计费）',
            (!scriptApproved || !imagesApproved) ? h('span', { className: 'phvid-badge warn' }, '需先确认脚本与分镜图') : h('span', { className: 'phvid-badge ok' }, '可生成'),
            h('span', { className: 'phimg-muted' }, '调用 new-api 视频模型，只有点击并确认后才会提交'),
          ),
          !scriptApproved || !imagesApproved
            ? h('div', { className: 'phvid-warn' }, '生成视频前需要先确认脚本和分镜图（当前阶段：' + videoStageLabel(stageKey) + '）。')
            : null,
          h('div', { className: 'phvid-feehint' }, PLUGIN_FEE_HINT + ' ' + PARALLEL_SHOTS_HINT),
          vSelect('生成模式', clipMode, VIDEO_MODE_DEFS.map(item => [item[0], item[1]]), changeClipMode, { disabled: Boolean(busy) }),
          clipMode === 'first_last' ? vSelect('尾帧图片素材（kind=image）', lastFrameMediaId,
            [['', imageMedia.length ? '请选择图片素材…' : '暂无图片素材，请先在“项目素材”上传']].concat(imageMedia.map(item => [item.id, (item.name || item.id) + ' · ' + item.id])),
            changeLastFrame, { disabled: Boolean(busy) }) : null,
          clipMode === 'reference' || clipMode === 'edit' || clipMode === 'extend' ? vSelect(clipMode === 'reference' ? '参考视频素材（kind=video）' : '源视频素材（kind=video）', referenceVideoMediaId,
            [['', videoMedia.length ? '请选择视频素材…' : '暂无视频素材，请先在“项目素材”上传']].concat(videoMedia.map(item => [item.id, (item.name || item.id) + ' · ' + item.id])),
            changeReferenceVideo, { disabled: Boolean(busy) }) : null,
          h('div', { className: 'phvid-row', style: { marginTop: '8px' } },
            h('button', { className: 'phimg-btn', type: 'button', onClick: handlePreviewClips, disabled: Boolean(busy) }, busy === 'preview' ? '预估中…' : '预估视频费用'),
            h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: () => handleGenerateClips(), disabled: Boolean(busy), title: '每次点击都会重新计算还能生成哪些镜头（失败/过期/未生成），已就绪和生成中的自动跳过；确认费用后才会调用视频模型' }, busy === 'clips' ? '提交中…' : '生成/重试可生成的片段（会调用 new-api 并计费）'),
            failedShotIds.length ? h('button', { className: 'phimg-btn', type: 'button', onClick: () => handleGenerateClips(failedShotIds), disabled: Boolean(busy), title: '只重新提交失败或已取消的镜头，不会重跑已就绪或正在生成的镜头' }, busy === 'previewForPay' ? '检查中…' : '重试失败镜头（' + failedShotIds.length + '）') : null,
            h('button', { className: 'phimg-btn', type: 'button', onClick: handleWaitClips, disabled: Boolean(busy) }, busy === 'waitClips' ? '等待中…' : '等待全部完成'),
            h('button', { className: 'phimg-btn', type: 'button', onClick: refreshProject, disabled: Boolean(busy) }, '刷新进度'),
          ),
          preview ? h('div', { className: 'phvid-scene' },
            h('div', { className: 'phvid-h' }, '费用预估（按 new-api 计费，实际以账单为准）：约 $' + Number(preview.totalEstimatedCostUsd || 0).toFixed(2) + ' / 合计 ' + formatSeconds(preview.totalDuration) + ' 秒（$' + preview.pricePerSecond + '/秒）'),
            h('div', { className: 'phvid-footer-note' }, '多个镜头会并行提交生成，完成后在本机按时间线合并/渲染成片。'),
            preview.blockers && preview.blockers.length ? h('div', { className: 'phvid-warn error' }, '阻塞项：' + preview.blockers.join('；')) : null,
            (preview.items || []).map(item => h('div', { key: item.shotId, className: 'phvid-row between' },
              h('span', null, item.shotId + ' · ' + (item.title || '') + ' · ' + item.duration + ' 秒 · $' + Number(item.estimatedCostUsd || 0).toFixed(2)),
              h('span', { className: 'phvid-badge' + (item.action === 'generate' ? ' ok' : item.action === 'blocked' ? ' error' : '') }, (item.action === 'generate' ? '将生成' : item.action === 'blocked' ? '阻塞' : '跳过') + (item.reasons && item.reasons.length ? '：' + item.reasons.map(reason => VIDEO_REASON_TEXT[reason] || reason).join('、') : '')),
            )),
            preview.note ? h('div', { className: 'phimg-muted' }, preview.note) : null,
          ) : null,
          h('div', { className: 'phvid-subhead' }, '各镜头片段状态'),
          h('div', { className: 'phvid-list' },
            shots.length ? shots.map(shot => renderShotClipRow(shot)) : h('p', { className: 'phimg-muted' }, '暂无镜头。'),
          ),
          (function renderTaskGroups() {
            if (!allTasks.length) return null
            const ordered = allTasks.slice().reverse()
            const doneDownloaded = task => task.status === 'completed' && (Boolean(task.outputFile) || Boolean(task.downloadedAt))
            const failedStatuses = ['failed', 'create_unknown', 'unknown', 'cancelled']
            const groups = [
              {
                key: 'active',
                label: '进行中 / 等待下载',
                hint: '尚未下载到项目文件夹',
                tasks: ordered.filter(task => ['creating', 'queued', 'in_progress'].includes(task.status) || (task.status === 'completed' && !doneDownloaded(task))),
              },
              {
                key: 'done',
                label: '已完成',
                hint: '已下载到项目文件夹',
                tasks: ordered.filter(task => doneDownloaded(task)),
              },
              {
                key: 'failed',
                label: '失败 / 已取消 / 结果未知',
                hint: '需要检查或重新生成',
                tasks: ordered.filter(task => failedStatuses.includes(task.status)),
              },
            ].filter(group => group.tasks.length)
            const groupedIds = {}
            for (const group of groups) for (const task of group.tasks) groupedIds[task.id] = true
            const others = ordered.filter(task => !groupedIds[task.id])
            if (others.length) groups.push({ key: 'other', label: '其他', hint: '', tasks: others })
            const statusText = task => {
              if (task.status === 'completed') return doneDownloaded(task) ? '已完成' : '已完成（等待下载）'
              return clipStatusLabel(task.status)
            }
            return h('div', { className: 'phvid-block' },
              h('div', { className: 'phvid-subhead' }, '任务记录（' + allTasks.length + '）'),
              groups.map(group => h('div', { key: group.key, className: 'phvid-task-group', 'data-group': group.key },
                h('div', {
                  className: 'phvid-subhead',
                  style: Object.assign(
                    { marginTop: '8px' },
                    group.key === 'failed' ? { color: 'var(--dsw-alias-state-error-primary)' } : null,
                  ),
                }, group.label + '（' + group.tasks.length + '）' + (group.hint ? ' · ' + group.hint : '')),
                h('div', { className: 'phvid-list' },
                  group.tasks.map(task => h('div', { key: task.id, className: 'phvid-media' },
                    h('div', { className: 'phvid-row between' },
                      h('span', { className: 'phvid-h' }, (task.shotId || '片段') + ' · ' + statusText(task) + (task.attempt > 1 ? ' · 自动重试 ' + task.attempt + '/' + task.maxAttempts : '')),
                      h('span', { className: 'phimg-muted' }, (task.mode || '') + ' · ' + (task.duration || '?') + ' 秒 · $' + Number(task.estimatedCostUsd || 0).toFixed(2)),
                    ),
                    h('div', { className: 'phimg-muted' }, task.id + (task.outputPath ? ' · 输出：' + task.outputPath : '')),
                    typeof task.progress === 'number' && task.progress > 0 && group.key === 'active' ? h('div', { className: 'phvid-progress' }, h('div', { style: { width: Math.min(100, Math.max(0, task.progress)) + '%' } })) : null,
                    task.error && task.error.message ? h('div', { className: 'phvid-warn error' }, task.error.message + (task.outcomeUnknown ? '（结果未知：请先检查供应商任务记录，不要直接重复提交）' : '')) : null,
                    task.motion && task.motion.static ? h('div', { className: 'phvid-warn' }, '画面运动检测：几乎静止（疑似静态图片加声音），未作为成片使用') : null,
                    task.downloadError ? h('div', { className: 'phvid-warn error' }, '下载失败：' + task.downloadError + '。点击“刷新进度”或“等待全部完成”会重试下载。') : null,
                  )),
                ),
              )),
            )
          })(),
        )
      }

      function renderVfxPresetPanel() {
        if (!currentProject) return null
        const options = vfxCategoryOptions()
        const selectedCategory = options.find(item => item.value === vfxCategory) || null
        const presets = vfxPresetsFor(vfxCategory, selectedCategory ? selectedCategory.label : null)
        const preset = activeVfxPreset()
        const targetShotId = vfxTargetShotId()
        const draftLocation = targetShotId ? findDraftShot(targetShotId) : null
        const draftShot = draftLocation ? draftLocation.shot : null
        const vfxText = preset ? String(preset.vfx || '').trim() : ''
        const cameraText = preset ? vfxCameraFragment(preset) : ''
        const previewVfx = vfxText.length > 280 ? vfxText.slice(0, 280) + '…' : vfxText
        const previewCamera = cameraText.length > 220 ? cameraText.slice(0, 220) + '…' : cameraText
        const presetCategoryLabel = preset
          ? ((options.find(item => item.value === String(preset.category)) || {}).label || preset.category || '')
          : ''
        const keywords = preset && Array.isArray(preset.keywords) ? preset.keywords.slice(0, 8).join('、') : ''
        return h('div', { className: 'phvid-vfx' },
          h('div', { className: 'phvid-tl-head' },
            h('span', { className: 'phvid-subhead' }, '特效与镜头预设库'),
            h('span', { className: 'phimg-muted' }, vfxCatalog ? '共 ' + vfxCatalog.presets.length + ' 个预设' : ''),
          ),
          vfxUnavailable
            ? h('p', { className: 'phimg-muted', style: { marginTop: '4px' } }, '特效预设目录暂不可用；仍可直接在脚本镜头里手写 vfx / 运镜。')
            : !vfxCatalog
              ? h('p', { className: 'phimg-muted', style: { marginTop: '4px' } }, '正在加载预设库…')
              : [
                  h('div', { key: 'vfx-selects', className: 'phvid-grid3' },
                    vField('预设分类', h('select', {
                      className: 'phimg-select',
                      value: vfxCategory,
                      onChange: event => changeVfxCategory(event.target.value),
                      'aria-label': '预设分类',
                    },
                      h('option', { value: '' }, '全部分类'),
                      options.map(item => h('option', { key: item.value, value: item.value }, item.label)),
                    )),
                    vField('预设', h('select', {
                      className: 'phimg-select',
                      value: preset ? preset.id : '',
                      onChange: event => changeVfxPreset(event.target.value),
                      'aria-label': '选择特效或镜头预设',
                      disabled: !presets.length,
                    },
                      presets.length
                        ? presets.map(item => h('option', { key: item.id, value: item.id }, (item.name || item.id) + (item.category === 'camera' ? '（镜头）' : '')))
                        : h('option', { value: '' }, '该分类暂无预设'),
                    )),
                    vField('目标镜头', h('select', {
                      className: 'phimg-select',
                      value: targetShotId,
                      onChange: event => { setVfxShotId(event.target.value); setVfxNotice('') },
                      'aria-label': '选择要应用预设的目标镜头',
                      disabled: !shots.length,
                    },
                      shots.length
                        ? shots.map((shot, index) => h('option', { key: shot.id, value: shot.id }, '镜头 ' + (index + 1) + ' · ' + (shot.title || shot.id)))
                        : h('option', { value: '' }, '项目暂无镜头'),
                    )),
                  ),
                  preset
                    ? h('div', { key: 'vfx-preview', className: 'phvid-vfx-preview' },
                        h('span', { className: 'phvid-vfx-title' }, (preset.name || preset.id) + (presetCategoryLabel ? ' · ' + presetCategoryLabel : '')),
                        h('span', { className: 'phvid-vfx-line' }, h('b', null, '适用：'), keywords || '—'),
                        preset.summary ? h('span', { className: 'phvid-vfx-line' }, h('b', null, '简介：'), preset.summary) : null,
                        previewVfx
                          ? h('span', { className: 'phvid-vfx-line', title: vfxText }, h('b', null, '特效详情：'), previewVfx)
                          : h('span', { className: 'phvid-vfx-line' }, h('b', null, '特效详情：'), '无（镜头语言预设，请用“应用到运镜”）'),
                        previewCamera
                          ? h('span', { className: 'phvid-vfx-line', title: cameraText }, h('b', null, '运镜详情：'), previewCamera)
                          : h('span', { className: 'phvid-vfx-line' }, h('b', null, '运镜详情：'), '未提供'),
                      )
                    : h('div', { key: 'vfx-empty', className: 'phvid-vfx-preview' }, h('span', { className: 'phvid-vfx-line' }, '当前分类没有预设。')),
                  h('div', { key: 'vfx-actions', className: 'phvid-vfx-actions' },
                    h('button', {
                      className: 'phimg-btn phimg-btn-sm',
                      type: 'button',
                      onClick: () => applyVfxToShot('vfx'),
                      disabled: !preset || !vfxText || !draftShot,
                      title: !preset ? '请选择预设' : !vfxText ? '该预设没有特效描述' : !draftShot ? '目标镜头不在脚本草稿中' : '把预设的特效详情写入目标镜头的 vfx 字段（仅修改草稿，需保存脚本）',
                    }, '应用到特效(vfx)'),
                    h('button', {
                      className: 'phimg-btn phimg-btn-sm',
                      type: 'button',
                      onClick: () => applyVfxToShot('camera'),
                      disabled: !preset || !cameraText || !draftShot,
                      title: !preset ? '请选择预设' : !cameraText ? '该预设未提供运镜描述' : !draftShot ? '目标镜头不在脚本草稿中' : '把预设的运镜详情写入目标镜头的 cameraMovement 字段（仅修改草稿，需保存脚本）',
                    }, '应用到运镜'),
                    draftDirty ? h('span', { className: 'phvid-badge warn' }, '草稿有未保存修改') : null,
                  ),
                  h('div', { key: 'vfx-current', className: 'phvid-vfx-current' },
                    draftShot
                      ? [
                          h('div', { key: 'vfx-cur-title' }, h('b', null, '目标镜头 ' + (draftShot.title || draftShot.id) + ' 当前草稿：')),
                          h('div', { key: 'vfx-cur-vfx' }, '特效：' + (String(draftShot.vfx || '').trim() || '（空）')),
                          h('div', { key: 'vfx-cur-cam' }, '运镜：' + (String(draftShot.cameraMovement || '').trim() || '（空）')),
                        ]
                      : h('span', null, '目标镜头尚未出现在脚本草稿中；请先保存脚本。'),
                  ),
                  vfxNotice ? h('div', { key: 'vfx-notice', className: 'phvid-tl-notice', role: 'status' }, vfxNotice) : null,
                  h('div', { key: 'vfx-foot', className: 'phvid-footer-note' }, '应用只写入本地脚本草稿并标记为未保存；请到“① 脚本与分镜规划”点击“保存脚本”才会生效（保存时后端会自动补全/规范化简短的特效与运镜描述，并重置确认状态）。'),
                ],
        )
      }

      function renderClipAudioControls(clip) {
        const hasAudio = clip.hasAudio === true
        const edits = clipAudioEdits[clip.id] || {
          volume: String(clip.volume == null ? 1 : clip.volume),
          muted: clip.muted === true,
        }
        const volumeValue = edits.volume == null ? '' : String(edits.volume)
        const mutedValue = edits.muted === true
        return h('div', { className: 'phvid-clip-audio' },
          h('span', { className: 'phvid-badge' + (hasAudio ? ' ok' : '') }, hasAudio ? '含原声' : '无原声'),
          hasAudio ? [
            h('label', { key: 'muted' },
              h('input', {
                type: 'checkbox',
                checked: mutedValue,
                onChange: event => handleClipAudioMuted(clip, event.target.checked),
                disabled: Boolean(busy),
                'aria-label': '片段“' + (clip.title || clip.id) + '”原声静音',
              }),
              '静音',
            ),
            h('label', { key: 'volume' },
              '原声音量(0–4)',
              h('input', {
                className: 'phimg-input phvid-audio-volume',
                type: 'number',
                min: 0,
                max: 4,
                step: 0.05,
                value: volumeValue,
                onChange: event => setClipAudioEdit(clip.id, 'volume', event.target.value),
                onBlur: () => handleClipAudioBlur(clip),
                disabled: Boolean(busy),
                'aria-label': '片段“' + (clip.title || clip.id) + '”原声音量（0-4）',
              }),
            ),
            h('button', {
              key: 'apply',
              className: 'phimg-btn phimg-btn-sm',
              type: 'button',
              onClick: () => handleApplyClipAudio(clip),
              disabled: Boolean(busy),
              title: '保存该片段自带原声的音量与静音设置（不重新渲染成片）',
            }, busy === 'clipAudio' ? '保存中…' : '应用原声'),
          ] : h('span', { key: 'noaudio', className: 'phimg-muted' }, '该片段没有视频原声'),
        )
      }

      function renderClipAudioBlock() {
        if (!tlTimeline || !tlClips.length) return null
        const editableIds = new Set(timelineClips.map(clip => clip.id))
        const implicitClips = tlClips.filter(clip => !editableIds.has(clip.id))
        if (!implicitClips.length) return null
        return h('div', { className: 'phvid-block' },
          h('div', { className: 'phvid-subhead' }, '片段原声（保留视频自带音频）'),
          h('div', { className: 'phvid-list', style: { marginTop: '4px' } },
            implicitClips.map((clip, index) => h('div', { key: 'clip-audio-' + clip.id, className: 'phvid-scene', style: { marginTop: '4px' } },
              h('div', { className: 'phvid-row between' },
                h('span', { className: 'phvid-h' }, (index + 1) + '. ' + (clip.title || clip.id)),
                h('span', { className: 'phimg-muted' }, clip.id),
              ),
              renderClipAudioControls(clip),
            )),
          ),
        )
      }

      function renderTimelineBlock(clip, index, total) {
        const left = total > 0 ? (phClamp(clip.offset, 0, total) / total) * 100 : 0
        const width = total > 0 ? (Math.max(0, Number(clip.duration) || 0) / total) * 100 : 0
        const selected = selectedClipId === clip.id || Boolean(trimDrag && trimDrag.clipId === clip.id)
        const dragging = Boolean(trimDrag && trimDrag.clipId === clip.id)
        const thumbs = Array.isArray(clip.thumbnailUrls) ? clip.thumbnailUrls : []
        const speed = Number(clip.speed) > 0 ? Number(clip.speed) : 1
        return h('div', {
          key: clip.id,
          className: 'phvid-tl-clip' + (selected ? ' selected' : '') + (dragging ? ' dragging' : ''),
          style: { left: left + '%', width: width + '%' },
          role: 'button',
          tabIndex: 0,
          'aria-label': '片段 ' + (index + 1) + '：' + (clip.title || clip.id) + '，时长 ' + formatSeconds(clip.duration) + ' 秒' + (selected ? '，已选中' : ''),
          'aria-pressed': selected,
          onKeyDown: event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              event.stopPropagation()
              setSelectedClipId(clip.id)
              seekTimeline(Number(clip.offset) || 0, { select: false, keepPlaying: true })
            }
          },
        },
          h('div', { className: 'phvid-tl-clip-inner' },
            thumbs.length
              ? h('div', { className: 'phvid-tl-film' }, thumbs.map((url, thumbIndex) => h('img', {
                  key: clip.id + '-thumb-' + thumbIndex,
                  src: url,
                  alt: '',
                  draggable: false,
                  loading: 'lazy',
                })))
              : h('div', { className: 'phvid-tl-clip-fallback' },
                  h('span', { className: 'phvid-tl-clip-title' }, (index + 1) + '. ' + (clip.title || clip.id)),
                  h('span', { className: 'phvid-tl-clip-dur' }, phFormatClock(clip.duration, 2) + (speed !== 1 ? ' · ' + speed + '×' : '')),
                ),
            clip.waveformUrl ? h('img', { className: 'phvid-tl-clip-wave', src: clip.waveformUrl, alt: '', draggable: false, loading: 'lazy' }) : null,
            thumbs.length ? h('span', { className: 'phvid-tl-clip-caption' }, (index + 1) + '. ' + (clip.title || clip.id) + (speed !== 1 ? ' · ' + speed + '×' : '')) : null,
            clip.hasAudio ? h('span', {
              className: 'phvid-tl-clip-audio',
              title: clip.muted === true
                ? '含原声（已静音）'
                : '含原声' + (Number(clip.volume != null ? clip.volume : 1) !== 1 ? ' · 音量 ' + formatSeconds(clip.volume) : ''),
            }, clip.muted === true ? '原声静音' : '含原声') : null,
          ),
          selected ? h('button', {
            type: 'button',
            className: 'phvid-tl-handle left',
            'aria-label': '裁剪“' + (clip.title || clip.id) + '”的起点（方向键微调）',
            title: '拖动裁剪片段起点（方向键 ±0.1 秒，Shift ±0.5 秒）',
            onPointerDown: event => startTrimDrag(event, clip, 'left'),
            onPointerMove: handleTrimPointerMove,
            onPointerUp: finishTrimDrag,
            onPointerCancel: cancelTrimDrag,
            onKeyDown: event => handleTrimKeyDown(event, clip, 'left'),
          }) : null,
          selected ? h('button', {
            type: 'button',
            className: 'phvid-tl-handle right',
            'aria-label': '裁剪“' + (clip.title || clip.id) + '”的终点（方向键微调）',
            title: '拖动裁剪片段终点（方向键 ±0.1 秒，Shift ±0.5 秒）',
            onPointerDown: event => startTrimDrag(event, clip, 'right'),
            onPointerMove: handleTrimPointerMove,
            onPointerUp: finishTrimDrag,
            onPointerCancel: cancelTrimDrag,
            onKeyDown: event => handleTrimKeyDown(event, clip, 'right'),
          }) : null,
        )
      }

      function renderAudioLane(track, total) {
        const start = phClamp(track.start, 0, total > 0 ? total : 0)
        const duration = Math.max(0, Number(track.duration) || 0)
        let span = duration
        if (track.loop === true && total > start) span = Math.max(duration, total - start)
        const left = total > 0 ? (start / total) * 100 : 0
        const width = total > 0 ? phClamp((span / total) * 100, 0, Math.max(0, 100 - left)) : 0
        const kindLabel = track.kind === 'voiceover' ? '配音' : track.kind === 'bgm' ? '音乐' : track.kind === 'sfx' ? '音效' : (track.kind || '音频')
        return h('div', { key: 'audio-' + track.id, className: 'phvid-tl-audioline', 'aria-label': '音轨 ' + kindLabel + '：' + (track.title || track.id) },
          h('div', {
            className: 'phvid-tl-audioblock',
            style: { left: left + '%', width: width + '%' },
            title: kindLabel + ' · ' + (track.title || track.id) + ' · 起始 ' + formatSeconds(track.start) + ' 秒 · 时长 ' + formatSeconds(duration) + ' 秒 · 音量 ' + formatSeconds(track.volume == null ? 1 : track.volume) + (track.loop === true ? ' · 循环' : ''),
          },
            track.waveformUrl ? h('img', { className: 'phvid-tl-wave', src: track.waveformUrl, alt: '', draggable: false, loading: 'lazy' }) : null,
            h('span', { className: 'phvid-tl-audiolabel' }, kindLabel + ' · ' + (track.title || track.id) + (track.loop === true ? ' · 循环' : '')),
          ),
        )
      }

      function renderTimelineEditor() {
        if (!tlTimeline) return null
        const hasClips = tlClips.length > 0
        const projectId = project.id
        const signature = JSON.stringify([projectId, editRevision, phTimelineSignature(tlTimeline)])
        const report = audit?.signature === signature ? audit.result : null
        function checkClips() {
          run('audit', async () => {
            setAudit(null)
            try {
              const result = await api('video.project.audit', { projectId })
              if (projectRef.current?.id === projectId) setAudit({ signature, result })
            } catch (e) {
              if (projectRef.current?.id === projectId) throw e
            }
          })
        }
        const playheadLabelStyle = tlPlayPercent > 82 ? { left: 'auto', right: '4px' } : undefined
        return h('div', { className: 'phvid-tl' },
          h('div', { className: 'phvid-tl-head' },
            h('span', { className: 'phvid-subhead' }, '可视化时间线预览与精修'),
            h('div', { className: 'phvid-tl-assets' },
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: checkClips, disabled: !hasClips || !!busy || uploading || assetsBusy, title: '本地分析片段，结果仅供参考，不修改时间线' }, busy === 'audit' ? '检测中…' : '检测衔接与重复'),
              assetsBusy
                ? h('span', { className: 'phvid-busy', role: 'status' }, '正在生成缩略图/波形…')
                : tlAssetStatus.missing > 0
                  ? h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => generateTimelineAssets(false), disabled: assetsBusy || Boolean(busy), title: '为视频片段生成胶片缩略图，为含音频的片段与音轨生成波形' }, '生成缩略图/波形')
                  : tlAssetStatus.hasTargets
                    ? [
                        h('span', { key: 'asset-ready', className: 'phimg-muted' }, '缩略图/波形已就绪'),
                        h('button', { key: 'asset-rebuild', className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => generateTimelineAssets(true), disabled: assetsBusy || Boolean(busy), title: '忽略已有缓存，重新生成所有缩略图与波形' }, '重建'),
                      ]
                    : null,
            ),
          ),
          report ? h('div', { className: 'phvid-tl-notice', role: 'status' },
            `本地检测 · ${report.engine === 'rust' ? 'Rust' : 'JS'} · ${report.clipCount} 个片段 · ${report.issues.length} 条提示`,
            report.issues.map((item, i) => h('div', { key: 'issue' + i }, ({ jump: '衔接', duplicate: '重复', gap: '缺口' }[item.kind] || '提示') + '：' + item.message)),
            report.warnings.map((message, i) => h('div', { key: 'warn' + i }, '注意：' + message))) : null,
          assetWarnings.length ? h('div', { className: 'phvid-warn', role: 'status' }, '缩略图/波形警告：\n' + assetWarnings.join('\n')) : null,
          timelineError ? h('div', { className: 'phvid-warn error', role: 'alert' }, timelineError) : null,
          timelineNotice ? h('div', { className: 'phvid-tl-notice', role: 'status' }, timelineNotice) : null,
          h('div', { className: 'phvid-tl-preview' },
            h('video', {
              ref: videoRef,
              className: 'phvid-tl-video',
              playsInline: true,
              preload: 'metadata',
              onClick: togglePlayback,
              onLoadedMetadata: handlePreviewReady,
              onLoadedData: handlePreviewReady,
              onCanPlay: handlePreviewReady,
              onEnded: handlePreviewEnded,
              'aria-label': '时间线预览播放器（点击切换播放/暂停）',
            }),
            hasClips ? null : h('div', { className: 'phvid-tl-preview-empty' }, '时间线上还没有视频片段'),
          ),
          h('div', { className: 'phvid-tl-preview-meta' },
            h('span', { className: 'phvid-tl-preview-title' },
              tlActiveClip
                ? '当前片段 ' + (tlActiveIndex + 1) + ' / ' + tlClips.length + ' · ' + (tlActiveClip.title || tlActiveClip.id) + (Number(tlActiveClip.speed) > 0 && Number(tlActiveClip.speed) !== 1 ? ' · ' + tlActiveClip.speed + '×' : '')
                : '暂无活动片段'),
            h('span', null, (tlTimeline.width || '?') + '×' + (tlTimeline.height || '?') + ' · ' + tlFps + ' fps'),
          ),
          h('div', { className: 'phvid-tl-controls', role: 'group', 'aria-label': '播放控制' },
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => stepPlayhead(-1 / tlFps, true), disabled: !hasClips, title: '上一帧（-1/fps 秒）', 'aria-label': '上一帧' }, '上一帧'),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => stepPlayhead(-1, false), disabled: !hasClips, title: '后退 1 秒', 'aria-label': '后退 1 秒' }, '-1 秒'),
            h('button', { className: 'phimg-btn phimg-btn-sm' + (playing ? '' : ' phimg-btn-primary'), type: 'button', onClick: togglePlayback, disabled: !hasClips || !(tlBaseTotal > 0), 'aria-label': playing ? '暂停' : '播放' }, playing ? '暂停' : '播放'),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => stepPlayhead(1, false), disabled: !hasClips, title: '前进 1 秒', 'aria-label': '前进 1 秒' }, '+1 秒'),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => stepPlayhead(1 / tlFps, true), disabled: !hasClips, title: '下一帧（+1/fps 秒）', 'aria-label': '下一帧' }, '下一帧'),
            h('span', { className: 'phvid-tl-time', 'aria-label': '播放头时间 / 总时长' }, phFormatClock(tlPlayhead, 2) + ' / ' + phFormatClock(tlViewTotal, 2)),
          ),
          h('div', { className: 'phvid-tl-zoombar' },
            h('span', { className: 'phvid-label' }, '时间线缩放'),
            [1, 2, 4].map(zoom => h('button', {
              key: 'zoom-' + zoom,
              type: 'button',
              className: 'phvid-tl-chip' + (timelineZoom === zoom ? ' active' : ''),
              'aria-pressed': timelineZoom === zoom,
              onClick: () => setTimelineZoom(zoom),
              disabled: !hasClips,
              title: zoom === 1 ? '适应宽度' : '放大到 ' + zoom + '×（可横向滚动）',
            }, zoom === 1 ? '适应宽度' : zoom + '×')),
          ),
          h('div', { className: 'phvid-tl-frame' },
            h('div', { className: 'phvid-tl-inner', style: { width: (timelineZoom * 100) + '%' } },
              h('div', { className: 'phvid-tl-ruler', 'aria-hidden': true },
                tlRulerTicks.map(tick => h('span', { key: 'tick-' + tick.at, className: 'phvid-tl-tick', style: { left: (tlViewTotal > 0 ? tick.at / tlViewTotal * 100 : 0) + '%' } },
                  h('i', null),
                  h('em', {
                    style: tick.at <= 0
                      ? { left: '2px' }
                      : tick.at >= tlViewTotal - 1e-6
                        ? { left: 'auto', right: '2px' }
                        : { transform: 'translateX(-50%)' },
                  }, tick.label),
                )),
              ),
              h('div', { className: 'phvid-tl-lanes' },
                h('div', {
                  ref: clipLaneRef,
                  className: 'phvid-tl-clipline',
                  role: 'group',
                  'aria-label': '视频片段轨道：点击或拖动定位播放头，方向键逐帧，Shift+方向键每秒',
                  tabIndex: 0,
                  onPointerDown: handleLanePointerDown,
                  onPointerMove: handleLanePointerMove,
                  onPointerUp: handleLanePointerUp,
                  onPointerCancel: handleLanePointerUp,
                  onKeyDown: handleLaneKeyDown,
                },
                  hasClips
                    ? tlClips.map((clip, index) => renderTimelineBlock(clip, index, tlViewTotal))
                    : h('div', { className: 'phvid-tl-clipline-empty' }, '暂无片段'),
                ),
                tlAudioTracks.map(track => renderAudioLane(track, tlViewTotal)),
                tlViewTotal > 0
                  ? h('div', { className: 'phvid-tl-playhead', style: { left: tlPlayPercent + '%' }, 'aria-hidden': true },
                      h('span', { className: 'phvid-tl-playhead-label', style: playheadLabelStyle }, phFormatClock(tlPlayhead, 2)),
                    )
                  : null,
              ),
            ),
          ),
          h('div', { className: 'phvid-tl-actions' },
            h('button', {
              className: 'phimg-btn phimg-btn-sm',
              type: 'button',
              onClick: handleSplitAtPlayhead,
              disabled: !tlCanSplit,
              title: tlCanSplit ? '在播放头所在位置把当前片段一分为二' : '播放头需位于片段内部且距两端至少 0.05 秒',
            }, busy === 'split' ? '分割中…' : '在播放头处分割'),
            h('button', {
              className: 'phimg-btn phimg-btn-sm',
              type: 'button',
              onClick: handleExtractFrame,
              disabled: !tlCanExtract,
              title: tlCanExtract ? '从播放头所在画面导出一张 PNG 静帧' : '播放头需位于视频片段内',
            }, busy === 'extractFrame' ? '抽帧中…' : '抽取当前帧'),
            tlLocalInfo && tlActiveClip
              ? h('span', { className: 'phimg-muted' }, '片段内 ' + phFormatClock(tlLocalInfo.local, 2) + (tlLocalInfo.speed !== 1 ? ' · 素材 ' + formatSeconds(tlLocalInfo.local * tlLocalInfo.speed) + ' 秒' : ''))
              : null,
            busy === 'trim' ? h('span', { className: 'phvid-busy', role: 'status' }, '正在保存裁剪…') : null,
          ),
          h('div', { className: 'phvid-tl-selected' },
            tlSelectedClip
              ? [
                  h('div', { key: 'sel-title' }, h('strong', null, '已选片段 ' + (tlSelectedIndex + 1) + '：' + (tlSelectedClip.title || tlSelectedClip.id))),
                  h('div', { key: 'sel-info' }, '输出 ' + phFormatClock(tlSelectedClip.offset, 2) + ' – ' + phFormatClock((Number(tlSelectedClip.offset) || 0) + (Number(tlSelectedClip.duration) || 0), 2) + '（时长 ' + formatSeconds(tlSelectedClip.duration) + ' 秒）· 素材 ' + formatSeconds(tlSelectedClip.sourceStart) + ' – ' + formatSeconds(tlSelectedClip.sourceEnd) + ' 秒 / 共 ' + formatSeconds(tlSelectedClip.mediaDuration) + ' 秒 · 速度 ' + (Number(tlSelectedClip.speed) || 1) + '×' + (tlSelectedClip.hasAudio ? (tlSelectedClip.muted === true ? ' · 含原声（已静音）' : ' · 含原声' + (Number(tlSelectedClip.volume != null ? tlSelectedClip.volume : 1) !== 1 ? '（音量 ' + formatSeconds(tlSelectedClip.volume) + '）' : '')) : '')),
                  h('div', { key: 'sel-hint', className: 'phimg-muted' }, '拖动片段两侧手柄可裁剪（松手即保存；聚焦手柄后方向键 ±0.1 秒、Shift ±0.5 秒）；也可用下方数值表单精确设置。'),
                ]
              : h('span', { className: 'phimg-muted' }, '未选中片段：点击时间线上的片段即可选中并定位播放头。'),
          ),
          h('div', { className: 'phvid-tl-frames' },
            h('div', { className: 'phvid-row between' },
              h('span', { className: 'phvid-label' }, '已抽取的帧（' + tlFrames.length + '）'),
              tlFrames.length > 12 ? h('span', { className: 'phimg-muted' }, '仅显示最新 12 张；项目内保留全部 ' + tlFrames.length + ' 张') : null,
            ),
            tlFrames.length
              ? h('div', { className: 'phvid-tl-framegrid' }, tlFrames.slice(0, 12).map(frame => h('figure', { key: frame.id, className: 'phvid-tl-framecard' },
                  h('img', { src: frame.url, alt: '抽取帧 ' + (frame.name || frame.id), loading: 'lazy', title: '点击查看大图', style: { cursor: 'zoom-in' }, onClick: () => setMediaViewer({ kind: 'image', url: frame.url, title: '抽取帧 · 源 ' + formatSeconds(frame.sourceTime) + 's', download: frame.name || '' }) }),
                  h('figcaption', { className: 'phvid-tl-framecap' },
                    h('span', { className: 'phvid-tl-frametime', title: frame.name || frame.id }, '源 ' + formatSeconds(frame.sourceTime) + 's'),
                    h('span', { className: 'phvid-tl-framelinks' },
                      h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => setMediaViewer({ kind: 'image', url: frame.url, title: '抽取帧 · 源 ' + formatSeconds(frame.sourceTime) + 's', download: frame.name || '' }) }, '查看'),
                      h('a', { className: 'phimg-link', href: frame.url, download: frame.name || (frame.id + '.png') }, '下载'),
                    ),
                  ),
                )))
              : h('p', { className: 'phimg-muted', style: { marginTop: '4px' } }, '还没有抽取的帧。把播放头移到要保留的画面，点击“抽取当前帧”。'),
          ),
          h('div', { className: 'phvid-footer-note' }, '预览播放播放头所在片段（含片段原声）并同步叠加外部音轨；转场、字幕烧录、音轨淡入淡出与混音增益/多轨合成效果需重新渲染成片后查看。'),
          tlAudioTracks.length
            ? h('div', { className: 'phvid-tl-audiohub', style: { display: 'none' }, 'aria-hidden': true },
                tlAudioTracks.map(track => h('audio', {
                  key: track.id,
                  ref: audioRefFor(track.id),
                  src: track.url || undefined,
                  preload: 'metadata',
                  loop: track.loop === true,
                  'data-audio-track': track.id,
                  tabIndex: -1,
                })),
              )
            : null,
        )
      }

      function renderTimelineClip(clip, index, total) {
        const edits = clipEdits[clip.id] || {
          start: String(clip.start == null ? 0 : clip.start),
          duration: clip.duration === null || clip.duration === undefined ? '' : String(clip.duration),
          speed: String(clip.speed == null ? 1 : clip.speed),
        }
        const media = mediaList.find(item => item.id === clip.mediaId) || null
        const url = clip.mediaId ? '/ph-image/video-file/' + currentProject.id + '/' + clip.mediaId : ''
        const tlClip = tlClips.find(item => item.id === clip.id) || null
        const audioClip = tlClip || {
          id: clip.id,
          title: clip.title || clip.id,
          hasAudio: Boolean(media && media.hasAudio),
          volume: clip.volume == null ? 1 : clip.volume,
          muted: clip.muted === true,
        }
        return h('div', { key: clip.id, className: 'phvid-clip' },
          h('div', { className: 'phvid-row between' },
            h('span', { className: 'phvid-h' }, (index + 1) + '. ' + (clip.title || '片段'), ' ', h('span', { className: 'phvid-badge' + (audioClip.hasAudio ? ' ok' : '') }, audioClip.hasAudio ? '含原声' : '无原声')),
            h('span', { className: 'phimg-muted' }, clip.id),
          ),
          h('div', { className: 'phimg-muted' }, 'mediaId：' + clip.mediaId + (clip.shotId ? ' · 镜头 ' + clip.shotId : '') + (media && media.duration ? ' · 素材时长 ' + formatSeconds(media.duration) + ' 秒' : '')),
          h('div', { className: 'phvid-grid3' },
            vText('起点（秒）', edits.start, value => setClipEdit(clip.id, 'start', value), { type: 'number', min: 0, step: 0.1 }),
            vText('时长（秒，留空=完整）', edits.duration, value => setClipEdit(clip.id, 'duration', value), { type: 'number', min: 0.2, step: 0.1, placeholder: '留空=完整素材' }),
            vText('速度（0.25-4）', edits.speed, value => setClipEdit(clip.id, 'speed', value), { type: 'number', min: 0.25, max: 4, step: 0.05 }),
          ),
          renderClipAudioControls(audioClip),
          h('div', { className: 'phvid-shot-actions' },
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => handleApplyClip(clip), disabled: Boolean(busy) }, '应用片段设置'),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => handleMoveClip(clip.id, -1), disabled: Boolean(busy) || index === 0 }, '上移'),
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => handleMoveClip(clip.id, 1), disabled: Boolean(busy) || index >= total - 1 }, '下移'),
            h('button', { className: 'phimg-btn phimg-btn-sm phimg-btn-danger', type: 'button', onClick: () => handleRemoveClip(clip), disabled: Boolean(busy) }, '移除'),
          url ? h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => setMediaViewer({ kind: 'video', url, title: '时间线素材 · ' + (clip.title || clip.id) }) }, '预览素材') : null,
          ),
        )
      }

      function renderAudioTrack(track) {
        const edits = audioEdits[track.id] || {
          start: String(track.start == null ? 0 : track.start),
          volume: String(track.volume == null ? 1 : track.volume),
        }
        const media = mediaList.find(item => item.id === track.mediaId) || null
        return h('div', { key: track.id, className: 'phvid-clip' },
          h('div', { className: 'phvid-row between' },
            h('span', { className: 'phvid-h' }, (track.title || '音轨') + ' · ' + (track.kind || 'sfx')),
            h('span', { className: 'phimg-muted' }, track.id),
          ),
          h('div', { className: 'phimg-muted' }, 'mediaId：' + track.mediaId + (media && media.name ? ' · ' + media.name : '') + (media && media.duration ? ' · 时长 ' + formatSeconds(media.duration) + ' 秒' : '')),
          h('div', { className: 'phvid-grid2' },
            vText('起始秒', edits.start, value => setAudioEdit(track.id, 'start', value), { type: 'number', min: 0, step: 0.1 }),
            vText('音量（0-4）', edits.volume, value => setAudioEdit(track.id, 'volume', value), { type: 'number', min: 0, max: 4, step: 0.05 }),
          ),
          h('div', { className: 'phvid-shot-actions' },
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => handleApplyAudio(track), disabled: Boolean(busy) }, '应用音轨设置'),
            h('button', { className: 'phimg-btn phimg-btn-sm phimg-btn-danger', type: 'button', onClick: () => handleRemoveAudio(track), disabled: Boolean(busy) }, '移除音轨'),
          ),
        )
      }

      function renderEditCard() {
        if (!currentProject) return null
        const subtitlesEnabled = Boolean(edit.subtitles && edit.subtitles.enabled)
        return h('details', { className: 'phvid-card', open: stageKey === 'clips_in_progress' || stageKey === 'clips_ready' || stageKey === 'rendered' },
          h('summary', { className: 'phvid-summary' }, '④ 剪辑、音轨与配音',
            h('span', { className: 'phimg-muted' }, '时间线编辑与渲染在本机完成（FFmpeg 不额外收费）；视频模型与 TTS 由 new-api 计费'),
          ),
          h('div', { className: 'phvid-row' },
            h('button', { className: 'phimg-btn', type: 'button', onClick: handleResetTimeline, disabled: Boolean(busy) }, '从已生成片段重建时间线'),
            h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: handleRender, disabled: Boolean(busy) }, busy === 'render' ? '渲染中…' : '重新渲染成片'),
          ),
          h('div', { className: 'phvid-footer-note' }, '“从已生成片段重建时间线”会把已就绪的视频片段按脚本顺序重置时间线片段（覆盖当前片段顺序、裁剪与速度设置；音轨、转场与字幕设置保留）。“重新渲染成片”使用本机 FFmpeg，不产生视频接口费用。'),
          h('div', { className: 'phvid-feehint' }, PLUGIN_FEE_HINT),
          renderTimelineEditor(),
          h('div', { className: 'phvid-footer-note' }, NATIVE_AUDIO_HINT),
          renderClipAudioBlock(),
          renderVfxPresetPanel(),
          h('div', { className: 'phvid-subhead' }, '片段数值设置（' + timelineClips.length + '）'),
          timelineClips.length
            ? h('div', { className: 'phvid-list' }, timelineClips.map((clip, index) => renderTimelineClip(clip, index, timelineClips.length)))
            : h('div', { className: 'phvid-warn' }, '时间线为空。生成并下载好视频片段后，点击“从已生成片段重建时间线”。'),
          videoMedia.length ? h('div', { className: 'phvid-block' },
            h('div', { className: 'phvid-subhead' }, '把项目素材中的视频插入时间线末尾'),
            h('div', { className: 'phvid-row' },
              h('select', { className: 'phimg-select', value: addClipMediaId, onChange: event => setAddClipMediaId(event.target.value), 'aria-label': '选择要插入的视频素材', disabled: Boolean(busy) },
                h('option', { value: '' }, '选择视频素材…'),
                videoMedia.map(item => h('option', { key: item.id, value: item.id }, (item.name || item.id) + ' · ' + item.id + (item.role === 'render' ? '（成片）' : ''))),
              ),
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: handleAddClip, disabled: Boolean(busy) || !addClipMediaId }, '加入时间线'),
            ),
          ) : null,
          h('div', { className: 'phvid-block' },
            h('div', { className: 'phvid-subhead' }, '转场'),
            h('div', { className: 'phvid-grid2' },
              vSelect('转场类型', transitionType, [['dissolve', '交叉溶解叠化（dissolve，推荐）'], ['fade', '纯色淡入淡出（fade）'], ['none', '无转场（硬切）']], value => setTransitionType(value)),
              vText('转场时长（0-2 秒）', transitionDuration, value => setTransitionDuration(value), { type: 'number', min: 0, max: 2, step: 0.1 }),
            ),
            h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: handleApplyTransition, disabled: Boolean(busy) }, '应用转场'),
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: handleUseScriptTransition, disabled: Boolean(busy) }, '按脚本转场'),
            ),
            h('div', { className: 'phvid-footer-note' }, '未点击“应用转场”时，渲染会自动按脚本各镜头的 transition 字段（如“淡入淡出”“硬切”）逐镜头应用；点击“应用转场”会用上方全局设置覆盖全部镜头，“按脚本转场”可恢复。'),
          ),
          h('div', { className: 'phvid-block' },
            h('div', { className: 'phvid-subhead' }, '字幕'),
            h('label', { className: 'phvid-row' },
              h('input', { type: 'checkbox', checked: subtitlesEnabled, onChange: event => handleToggleSubtitles(event.target.checked), disabled: Boolean(busy), 'aria-label': '烧录脚本对白字幕' }),
              h('span', null, '烧录脚本对白字幕（渲染时按镜头对白生成并烧录到画面）'),
            ),
            h('div', { className: 'phvid-footer-note' }, '勾选后会把脚本中各镜头的 dialogue 按时间线生成字幕并在渲染时烧录；取消勾选则关闭字幕。修改后需重新渲染成片。'),
          ),
          h('div', { className: 'phvid-block' },
            h('div', { className: 'phvid-subhead' }, '音轨（' + audioTracks.length + '）'),
            audioTracks.length ? h('div', { className: 'phvid-list' }, audioTracks.map(track => renderAudioTrack(track))) : h('p', { className: 'phimg-muted' }, '暂无音轨。可用下方“TTS 配音（可选）”自动添加，或上传音频素材后加入音轨。'),
            audioMedia.length ? h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
              h('select', { className: 'phimg-select', value: addAudioMediaId, onChange: event => setAddAudioMediaId(event.target.value), 'aria-label': '选择要添加的音频素材', disabled: Boolean(busy) },
                h('option', { value: '' }, '选择音频素材…'),
                audioMedia.map(item => h('option', { key: item.id, value: item.id }, (item.name || item.id) + ' · ' + item.id)),
              ),
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: handleAddAudio, disabled: Boolean(busy) || !addAudioMediaId }, '添加音轨'),
            ) : null,
          ),
          h('details', { className: 'phvid-tts' },
            h('summary', null, 'TTS 配音（可选，调用 new-api /audio/speech）'),
            h('div', { className: 'phvid-footer-note', style: { marginTop: '0' } }, NATIVE_AUDIO_HINT),
            currentProject && currentProject.videoTypeInfo
              ? h('div', { className: 'phvid-footer-note' }, '当前视频类型「' + currentProject.videoTypeInfo.label + '」的配音建议：' + currentProject.videoTypeInfo.voiceGuide)
              : null,
            vArea('配音文本', voText, setVoText, { rows: 4, placeholder: '输入要朗读的旁白或对白文本…' }),
            h('div', { className: 'phvid-grid3' },
              vText('TTS 模型', voModel, setVoModel, { placeholder: ttsModelDefault }),
              vText('TTS 音色', voVoice, setVoVoice, { placeholder: ttsVoiceDefault }),
              vText('配音角色 / 用途（可选）', voSpeaker, setVoSpeaker, { placeholder: '旁白 / 林夏 / 鲸鱼女仆' }),
            ),
            vArea('情绪 / 语气说明（可选）', voInstructions, setVoInstructions, { rows: 2, placeholder: '例如：元气俏皮的少女音，兴奋上扬、尾音轻快；或 温柔治愈的旁白，语速稍慢、带微笑（需要支持 instructions 的模型，如 gpt-4o-mini-tts）' }),
            h('div', { className: 'phvid-grid2' },
              vText('语速（可选 0.25–4）', voSpeed, setVoSpeed, { type: 'number', min: 0.25, max: 4, step: 0.05, placeholder: '留空默认' }),
              vText('起始秒', voStart, setVoStart, { type: 'number', min: 0, step: 0.1 }),
            ),
            h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
              h('button', { className: 'phimg-btn', type: 'button', onClick: handleVoiceover, disabled: Boolean(busy) || !voText.trim() }, busy === 'voiceover' ? '配音生成中…' : '生成 TTS 配音（会调用 new-api /audio/speech）'),
            ),
            h('div', { className: 'phvid-feehint' }, PLUGIN_FEE_HINT),
            h('div', { className: 'phvid-footer-note' }, '这是可选项：视频片段自带原声会被保留，只有需要额外旁白/配音时才使用 TTS。生成配音会调用 new-api 的 /audio/speech（模型与音色留空时使用设置默认值 ' + ttsModelDefault + ' / ' + ttsVoiceDefault + '），只有点击并确认后才会提交。旁白和不同角色建议分别输入不同音色、配音角色、情绪/语气说明与语速（例如疲惫的林夏：语速稍慢、轻声叹气；鲸鱼女仆：元气俏皮、兴奋上扬；旁白：温柔治愈、亲切带货）；情绪/语气说明作为 instructions 发送，需要 models 支持（如 gpt-4o-mini-tts）。若服务不支持 TTS 或 instructions，可改用支持该字段的模型，或上传已有音频并“添加音轨”。'),
          ),
          h('div', { className: 'phvid-footer-note' }, '每次修改时间线后都需要点击“重新渲染成片”；新的成片会显示在最下方“⑤ 成片与输出”。'),
        )
      }

      function renderFinalCard() {
        if (!currentProject) return null
        return h('details', { className: 'phvid-card', open: stageKey === 'rendered' || Boolean(latestRender) },
          h('summary', { className: 'phvid-summary' }, '⑤ 成片与输出',
            latestRender ? h('span', { className: 'phvid-badge ok' }, '已出片') : h('span', { className: 'phvid-badge' }, '尚未渲染'),
          ),
          latestRender ? h('div', null,
            latestRender.url
              ? h('video', { className: 'phvid-video', controls: true, src: latestRender.url, preload: 'metadata', 'aria-label': '最新成片预览' })
              : h('div', { className: 'phvid-warn' }, '找不到成片对应的视频文件记录。'),
            h('dl', { className: 'phvid-meta' },
              h('dt', null, '时长'), h('dd', null, formatSeconds(latestRender.duration) + ' 秒'),
              h('dt', null, '分辨率'), h('dd', null, (latestRender.width || '?') + ' × ' + (latestRender.height || '?') + (latestRender.fps ? ' @ ' + latestRender.fps + ' fps' : '')),
              h('dt', null, '片段数'), h('dd', null, String(latestRender.clipCount == null ? '?' : latestRender.clipCount)),
              h('dt', null, '音轨数'), h('dd', null, String(latestRender.audioTrackCount == null ? 0 : latestRender.audioTrackCount)),
              h('dt', null, '字幕条数'), h('dd', null, String(latestRender.subtitleCueCount == null ? 0 : latestRender.subtitleCueCount)),
              h('dt', null, '生成时间'), h('dd', null, latestRender.createdAt || '未知'),
            ),
            latestRender.url ? h('div', { className: 'phvid-row', style: { marginTop: '6px' } },
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => setMediaViewer({ kind: 'video', url: latestRender.url, title: '成片 · ' + (currentProject.title || currentProject.id) }) }, '放大查看成片'),
            ) : null,
            latestRender.outputPath ? vReadonly('成片输出路径（可复制）', latestRender.outputPath, '') : null,
          ) : h('p', { className: 'phimg-muted' }, '尚未渲染成片。先完成脚本确认、分镜图确认、视频片段生成与时间线编辑，再点击“重新渲染成片”。'),
          vReadonly('项目文件夹（可复制）', currentProject.folder || '', '尚未建立项目文件夹'),
          h('div', { className: 'phvid-footer-note' }, '项目素材与成片都保存在项目文件夹内：images（分镜图）、clips（视频片段）、audio（音频）、inputs（上传素材）、frames（缩略图/波形/抽帧）、renders 与 final（成片）；上面的路径输入框可直接选中复制。'),
        )
      }

      if (!loaded) {
        return h('div', { className: 'phvid-root' },
          h('style', null, CSS),
          h('div', { className: 'phvid-empty' }, '正在读取视频项目…'),
        )
      }
      if (!sessionId) {
        return h('div', { className: 'phvid-root' },
          h('style', null, CSS),
          h('div', { className: 'phvid-empty', role: 'status' }, '当前标签页缺少会话 ID，无法读取或创建视频项目。请从会话输入框右侧的“视频工坊”按钮打开本面板。'),
        )
      }

      const stageTracker = currentProject ? h('div', { className: 'phvid-card' },
        h('div', { className: 'phvid-row between' },
          h('span', { className: 'phvid-h' }, '阶段'),
          h('span', { className: 'phvid-badge' + (stageKey === 'rendered' ? ' ok' : '') }, '当前：' + videoStageLabel(stageKey)),
        ),
        h('div', { className: 'phvid-stages', 'aria-label': '项目阶段' },
          VIDEO_STAGE_DEFS.map((item, index) => h('span', {
            key: item[0],
            className: 'phvid-stage' + (index < stageIndex ? ' done' : index === stageIndex ? ' current' : ''),
          }, (index < stageIndex ? '✓ ' : '') + item[1])),
        ),
        summary ? h('p', { className: 'phimg-muted', style: { marginTop: '6px' } },
          '镜头 ' + (summary.shotCount || 0) + ' 个 · 分镜图就绪 ' + (summary.readyImages || 0) + ' · 视频片段就绪 ' + (summary.readyClips || 0) + ' · 总时长约 ' + formatSeconds(summary.totalDuration) + ' 秒' + (currentProject.targetDuration ? ' · 目标总时长 ' + currentProject.targetDuration + ' 秒' : '') + ' · 预估视频模型费用 $' + Number(summary.estimatedAllCostUsd || 0).toFixed(2) + '（按 $' + (summary.pricePerSecond || 0) + '/秒估算，不含图片与 TTS 费用，实际以 new-api 账单为准；插件本身不收费）'
        ) : null,
        Array.isArray(currentProject.warnings) && currentProject.warnings.length
          ? h('div', { className: 'phvid-warn' }, '一致性提醒：' + currentProject.warnings.join(' '))
          : null,
        vReadonly('项目文件夹（可复制）', currentProject.folder || '', '尚未建立项目文件夹'),
        h('div', { className: 'phvid-footer-note' }, '项目全部素材与成片都保存在该文件夹的 images / clips / audio / inputs / frames / renders / final 子目录中；可在 设置 → 图片与视频 → 项目位置 中修改默认位置或移动已有项目。'),
        vReadonly('最新成片输出路径（可复制）', latestRender && latestRender.outputPath ? latestRender.outputPath : '', '尚未渲染成片'),
      ) : null

      const projectList = projects.length ? h('div', { className: 'phvid-card' },
        h('div', { className: 'phvid-h' }, '项目（' + projects.length + '）',
          projects.some(item => item.sessionId && item.sessionId !== sessionId)
            ? h('span', { className: 'phimg-muted', style: { fontWeight: '400', marginLeft: '6px', fontSize: '11px' } }, '含其他对话的项目')
            : null,
        ),
        h('div', { className: 'phvid-list', style: { marginTop: '6px' } },
          projects.map(item => {
            const active = Boolean(currentProject && item.id === currentProject.id)
            const otherSession = Boolean(item.sessionId && item.sessionId !== sessionId)
            return h('div', { key: item.id, className: 'phvid-project-row' + (active ? ' active' : '') },
              h('button', {
                type: 'button',
                className: 'phvid-project-btn' + (active ? ' active' : ''),
                onClick: () => requestLoadProject(item.id),
                disabled: Boolean(busy) || active,
                'aria-pressed': active,
                title: item.folder || item.id,
              },
                h('span', { className: 'phvid-h' }, item.title || '未命名视频',
                  otherSession ? h('span', { className: 'phvid-badge', style: { marginLeft: '6px', fontWeight: '400' }, title: '该项目是在其他对话中创建的；也可以在这里继续执行、重命名、删除或调整位置' }, '其他对话') : null,
                ),
                h('span', { className: 'phimg-muted' }, videoStageLabel(item.stage) + ' · ' + (item.videoTypeLabel || '通用') + ' · 镜头 ' + ((item.summary && item.summary.shotCount) || 0) + ' · ' + (item.updatedAt || '')),
                h('span', { className: 'phvid-project-folder' }, item.folder || ''),
              ),
              h('div', { className: 'phvid-project-row-actions' },
                active
                  ? h('span', { className: 'phvid-badge ok', title: '这是当前项目；视频任务在后台继续，切换回来会自动同步' }, '继续执行中')
                  : h('button', { className: 'phimg-btn phimg-btn-sm phimg-btn-primary', type: 'button', onClick: () => requestLoadProject(item.id), disabled: Boolean(busy), title: '切换到该项目并继续它的任务（不会取消其他项目已在后台运行的任务）' }, busy === 'load' ? '读取中…' : '继续执行'),
                h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => handleRenameProject(item), disabled: Boolean(busy), title: '重命名项目', 'aria-label': '重命名项目 ' + (item.title || item.id) }, '重命名'),
                h('button', { className: 'phimg-btn phimg-btn-sm phimg-btn-danger', type: 'button', onClick: () => handleDeleteProject(item), disabled: Boolean(busy), title: '删除项目及其项目文件夹', 'aria-label': '删除项目 ' + (item.title || item.id) }, '删除'),
              ),
            )
          }),
        ),
      ) : null

      const selectedNewType = videoTypeById(newVideoType)
      const newProjectForm = showNew ? h('div', { className: 'phvid-card' },
        h('div', { className: 'phvid-h' }, '新建视频项目'),
        vText('项目标题', newTitle, setNewTitle, { placeholder: '例如：雨夜咖啡馆的相遇' }),
        vSelect('视频类型（决定后续生成风格）', newVideoType, videoTypeSelectOptions, changeNewVideoType, { disabled: Boolean(busy) }),
        selectedNewType
          ? h('div', { className: 'phvid-footer-note' }, '类型「' + selectedNewType.label + '」：' + selectedNewType.description + ' 默认画幅 ' + selectedNewType.aspectRatio + '，建议总时长 ' + selectedNewType.suggestedDuration + ' 秒。配音建议：' + selectedNewType.voiceGuide)
          : h('div', { className: 'phvid-footer-note' }, '选择内置视频类型后会自动套用该类型的画面风格、光影、镜头、节奏、画幅、建议总时长与提示词约束；后续分镜图、视频片段、镜头组接和 TTS 配音都会沿用这套风格，仍可在脚本里微调。'),
        vSelect('分镜策略', shotPlan, [['auto', '智能长镜头（推荐）'], ['continuous', '一镜到底优先'], ['lines', '按行分镜']], setShotPlan),
        h('div', { className: 'phvid-footer-note' }, (shotPlan === 'auto' ? '单次换行延续动作，空行或明显时空变化切镜。' : shotPlan === 'continuous' ? '忽略换行与空行，尽量连续拍摄。' : '每个非空行独立成场。') + '行首写「切到：」可指定切镜。单镜 4–30 秒，超长内容分段续拍。'),
        vArea('故事 / 文案 / 分镜要点', newSource, setNewSource, { rows: 5, placeholder: '她拿起杯子。\n镜头跟随她走向窗边。\n切到：夜晚的街道。' }),
        h('div', { className: 'phvid-grid2' },
          vSelect('默认画幅', newAspect || newAspectDefault, aspectOptions.map(item => [item, item]), setNewAspect),
          vSelect('默认清晰度', newResolution || newResolutionDefault, resolutionOptions.map(item => [item, item]), setNewResolution),
        ),
        h('div', { className: 'phvid-field' },
          h('span', { className: 'phvid-label' }, '项目文件夹（可选，留空自动创建）'),
          h('div', { className: 'phimg-pick-row' },
            h('input', { className: 'phimg-input', value: newFolder, onChange: event => setNewFolder(event.target.value), placeholder: '留空则在设置中的全局视频输出文件夹下自动创建', spellCheck: false, 'aria-label': '项目文件夹（可选，留空自动创建）', disabled: Boolean(busy) }),
            h('button', { className: 'phimg-btn', type: 'button', onClick: chooseNewProjectFolder, disabled: Boolean(busy) }, busy === 'pickProjectFolder' ? '选择中…' : '选择文件夹'),
          ),
        ),
        vText('目标总时长（秒，4–900，可选）', newTargetDuration, setNewTargetDuration, { type: 'number', min: 4, max: 900, step: 1, placeholder: selectedNewType ? '留空则使用类型建议 ' + selectedNewType.suggestedDuration + ' 秒' : '留空则按文本自动估算（例如 30）' }),
        h('div', { className: 'phvid-row', style: { marginTop: '8px' } },
          h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: createProject, disabled: Boolean(busy) }, busy === 'create' ? '创建中…' : '创建项目'),
          h('button', { className: 'phimg-btn', type: 'button', onClick: () => setShowNew(false), disabled: Boolean(busy) }, '取消'),
        ),
        h('div', { className: 'phvid-footer-note' }, '视频类型决定脚本与后续分镜图/视频提示词的风格模板、默认画幅与建议总时长（可再手动覆盖）。项目文件夹留空时，会在设置里的全局视频输出文件夹下自动创建独立项目文件夹；也可以指定任意空文件夹。项目全部素材与成片都保存在项目文件夹的 images（分镜图）/ clips（视频片段）/ audio（音频）/ inputs（上传素材）/ frames（缩略图、波形、抽帧）/ renders / final（成片）子目录中；不会删除已有项目。'),
      ) : null

      const emptyState = !currentProject && !showNew ? h('div', { className: 'phvid-card' },
        h('div', { className: 'phvid-h' }, '还没有视频项目'),
        h('p', { className: 'phimg-muted', style: { marginTop: '4px' } }, '点击“新建项目”，填写标题和故事/文案后生成结构化脚本草稿；随后依次确认脚本、生成分镜图、生成视频片段（会调用视频模型并按 new-api 计费）、剪辑与原声/可选 TTS 配音，并在本机渲染成片。'),
        h('div', { className: 'phvid-row', style: { marginTop: '8px' } },
          h('button', { className: 'phimg-btn phimg-btn-primary', type: 'button', onClick: () => { setShowNew(true); setNewTitle(''); setNewSource(''); setNewVideoType(''); setNewAspect(''); setNewResolution(''); setNewFolder(''); setNewTargetDuration('') }, disabled: Boolean(busy) }, '新建项目'),
        ),
      ) : null

      return h('div', { className: 'phvid-root' },
        h('style', null, CSS),
        h('div', { className: 'phvid-head' },
          h('div', { className: 'phvid-title' }, '视频工坊', currentProject ? h('span', { className: 'phimg-muted' }, '· ' + (currentProject.title || currentProject.id)) : null),
          h('div', { className: 'phvid-row' },
            currentProject ? (syncError
              ? h('span', { className: 'phvid-sync error', role: 'status', title: '自动同步失败，将自动重试' }, syncError)
              : h('span', { className: 'phvid-sync', role: 'status', title: '每 ~1.75 秒自动同步当前项目；每 4 次同步刷新一次项目列表' }, syncAt ? '已同步 ' + syncAt : '自动同步中…')) : null,
            currentProject ? h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: refreshProject, disabled: Boolean(busy) || uploading, title: '从服务器重新读取当前项目' }, busy === 'refresh' ? '刷新中…' : '刷新') : null,
            h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => { setShowNew(true); setNewTitle(''); setNewSource(''); setNewVideoType(''); setNewAspect(''); setNewResolution(''); setNewFolder(''); setNewTargetDuration('') }, disabled: Boolean(busy) }, '新建项目'),
          ),
        ),
        h('div', { className: 'phvid-scroll' },
          error ? h('div', { className: 'phvid-alert', role: 'alert' }, error) : null,
          notice ? h('div', { className: 'phvid-notice', role: 'status' }, notice) : null,
          busy ? h('div', { className: 'phvid-busy', role: 'status' }, busyLabelOf(busy)) : null,
          ffmpegBlock,
          projectList,
          h(VideoKnowledge, { project: currentProject, blocked: !!busy || uploading, onDraft: (text, type) => {
            if (showNew && newSource.trim() && !window.confirm('替换新建表单中的文案？已有项目不受影响。')) return
            setShowNew(true)
            setNewSource(text)
            changeNewVideoType(type)
            setNotice('已填入下方新建表单，请检查文案和参数后再创建。')
          } }),
          newProjectForm,
          emptyState,
          currentProject ? stageTracker : null,
          currentProject ? renderScriptCard() : null,
          currentProject ? renderMediaCard() : null,
          currentProject ? renderStoryboardCard() : null,
          currentProject ? renderClipsCard() : null,
          currentProject ? renderEditCard() : null,
          currentProject ? renderFinalCard() : null,
        ),
        mediaViewer ? h('div', {
          className: 'phvid-modal',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': mediaViewer.title || '媒体预览',
          onClick: event => { if (event.target === event.currentTarget) setMediaViewer(null) },
        },
          h('div', { className: 'phvid-modal-card' },
            h('div', { className: 'phvid-modal-head' },
              h('span', { className: 'phvid-modal-title' }, mediaViewer.title || '预览'),
              h('button', { className: 'phimg-btn phimg-btn-sm', type: 'button', onClick: () => setMediaViewer(null), title: '关闭预览并返回视频工坊（Esc）' }, '关闭 / 返回'),
            ),
            mediaViewer.kind === 'video'
              ? h('video', { className: 'phvid-modal-media', src: mediaViewer.url, controls: true, autoPlay: true, playsInline: true, 'aria-label': mediaViewer.title || '视频预览' })
              : mediaViewer.kind === 'audio'
                ? h('audio', { src: mediaViewer.url, controls: true, autoPlay: true, style: { width: '100%', padding: '16px' }, 'aria-label': mediaViewer.title || '音频预览' })
                : h('img', { className: 'phvid-modal-media', src: mediaViewer.url, alt: mediaViewer.title || '图片预览' }),
            h('div', { className: 'phvid-modal-foot' },
              h('span', { className: 'phimg-muted' }, mediaViewer.url || ''),
              h('a', { className: 'phimg-link', href: mediaViewer.url, download: mediaViewer.download || '' }, '下载文件'),
            ),
          ),
        ) : null,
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

    function OpenVideoButton(props) {
      return h('button', {
        type: 'button',
        className: 'phimg-tool',
        title: '打开视频工坊',
        onClick: props.open,
        style: { border: '1px solid var(--dsw-alias-border-l1)', background: 'transparent', color: 'var(--dsw-alias-label-secondary)', height: '26px', borderRadius: '6px', padding: '0 8px', fontSize: '11px', cursor: 'pointer', font: 'inherit' },
      }, '视频工坊')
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
        const disposeVideoType = tabs.register({
          id: VIDEO_TAB_ID,
          kind: VIDEO_TAB_KIND,
          title: () => '视频工坊',
          keepMounted: true,
        })
        if (typeof disposeVideoType === 'function') ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: VIDEO_TAB_ID,
        }, props => h(SlotBoundary, { label: '视频' }, h(VideoTab, props))))
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'ph-dsh-image-video',
          order: 71,
          label: () => '视频工坊',
        }, props => h(OpenVideoButton, { ...props, open: () => right.openTab(VIDEO_TAB_KIND) })))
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
            label: () => '图片与视频',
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
