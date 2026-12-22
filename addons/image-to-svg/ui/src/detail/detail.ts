// Detail dialog: four tabs (preview / compare / source / replay) plus a frame
// player. Retained mode: the shell, tab strip and all four panes are built once;
// switching tabs only toggles a class, and show() updates each pane's nodes.

import { el, icon, setText, setClass } from '../shared/dom'
import { LiveSvg, replayPrefixes } from '../domain/replay'
import { svgDataUrl, svgFilename, downloadText, downloadBlob, originalFilename } from '../domain/svg'
import type { Attempt, HistoryRecord } from '../types'

type TabId = 'preview' | 'compare' | 'source' | 'replay'

const TABS: Array<{ id: TabId; label: string; ico: string }> = [
  { id: 'preview', label: '预览', ico: 'lucide:eye' },
  { id: 'compare', label: '对比', ico: 'lucide:columns-2' },
  { id: 'source', label: '源码', ico: 'lucide:code' },
  { id: 'replay', label: '回放', ico: 'lucide:play-circle' },
]

function fmtTime(ts: number): string {
  if (!ts) return ''
  try { return new Date(ts).toLocaleString() } catch { return '' }
}

/** Frame-by-frame replay of an SVG drawing process. */
class ReplayPlayer {
  readonly root: HTMLElement
  private readonly hostEl: HTMLElement
  private readonly live: LiveSvg
  private readonly playBtn: HTMLButtonElement
  private readonly playIcon: HTMLElement
  private readonly playLabel: HTMLElement
  private readonly range: HTMLInputElement
  private readonly frameText: HTMLElement
  private frames: string[] = []
  private index = 0
  private playing = true
  private lastFed = -1
  private timer: number | null = null

  constructor() {
    this.hostEl = el('div', { class: 'ish-live-host' })
    this.live = new LiveSvg(this.hostEl)
    this.playIcon = icon('lucide:play')
    this.playLabel = el('span', {}, '播放')
    this.playBtn = el('button', { type: 'button', class: 'ish-btn ish-btn--sm',
      title: '播放 / 暂停回放', onClick: () => this.toggle() }, this.playIcon, this.playLabel)
    this.range = el('input', { type: 'range', min: '0', max: '0', value: '0',
      onInput: () => { this.pause(); this.seek(Number(this.range.value)) } })
    this.frameText = el('span', { class: 'ish-meta' })
    this.root = el('ish-replay', { class: 'ish-replay-body' },
      el('div', { class: 'ish-replay-stage' }, this.hostEl),
      el('div', { class: 'ish-replay-bar' },
        el('button', { type: 'button', class: 'ish-btn ish-btn--sm', title: '从头重播',
          onClick: () => { this.index = 0; this.play() } }, icon('lucide:rotate-ccw'), '重播'),
        this.playBtn, this.range, this.frameText))
  }

  /** Load a new SVG and start playback from frame 0. */
  setSvg(svg: string, content: string): void {
    this.stopTimer()
    this.frames = replayPrefixes(svg || content, 120)
    this.live.reset()
    this.lastFed = -1
    this.range.max = String(Math.max(0, this.frames.length - 1))
    this.playBtn.disabled = this.frames.length < 2
    this.index = 0
    this.playing = this.frames.length >= 2
    this.showFrame()
    this.schedule()
  }

  /** Stop playback and release the timer (called when the dialog closes). */
  dispose(): void {
    this.stopTimer()
  }

  private showFrame(): void {
    if (!this.frames.length) { setText(this.frameText, '无回放'); return }
    if (this.index === this.lastFed + 1) this.live.feed(this.frames[this.index])
    else {
      this.live.reset()
      for (let i = 0; i <= this.index; i++) this.live.feed(this.frames[i])
    }
    this.lastFed = this.index
    this.range.value = String(this.index)
    setText(this.frameText, `帧 ${this.index + 1} / ${this.frames.length}`)
  }

  private toggle(): void {
    if (this.playing) this.pause()
    else this.play()
  }

  private play(): void {
    if (this.frames.length < 2) return
    if (this.index >= this.frames.length - 1) this.index = 0
    this.playing = true
    this.showFrame()
    this.schedule()
  }

  private pause(): void {
    this.playing = false
    this.stopTimer()
    this.setPlayState(false)
  }

  private setPlayState(playing: boolean): void {
    this.playIcon.setAttribute('icon', playing ? 'lucide:pause' : 'lucide:play')
    setText(this.playLabel, playing ? '暂停' : '播放')
  }

  private seek(index: number): void {
    this.index = Math.max(0, Math.min(this.frames.length - 1, index))
    this.showFrame()
  }

  private schedule(): void {
    this.stopTimer()
    if (!this.playing || this.frames.length < 2) { this.setPlayState(false); return }
    this.setPlayState(true)
    if (this.index >= this.frames.length - 1) { this.playing = false; this.setPlayState(false); return }
    const delay = Math.max(90, Math.min(400, Math.round(7000 / (this.frames.length - 1))))
    this.timer = window.setTimeout(() => {
      this.index++
      this.showFrame()
      this.schedule()
    }, delay)
  }

  private stopTimer(): void {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null }
  }
}

/** The wide detail dialog, drawn inside the shadow root (no portal). */
export class DetailModal {
  readonly root: HTMLElement
  private readonly nameNode: HTMLElement
  private readonly info: HTMLElement
  private readonly tabBtns = new Map<TabId, HTMLButtonElement>()
  private readonly panes = new Map<TabId, HTMLElement>()
  private readonly previewImg: HTMLImageElement
  private readonly compareWrap: HTMLElement
  private readonly compareEmpty: HTMLElement
  private readonly compareOriginalImg: HTMLImageElement
  private readonly compareGenerated: HTMLImageElement
  private readonly compareLabel: HTMLElement
  private readonly sourceCode: HTMLElement
  private readonly replayEmpty: HTMLElement
  private readonly replay: ReplayPlayer
  private readonly paneActions = new Map<TabId, HTMLElement>()
  private readonly onClose: () => void
  private readonly onCopy: (svg: string) => void
  private current: Attempt | null = null
  private itemName = ''
  private active: TabId = 'preview'
  private listening = false
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.onClose()
  }

  constructor(opts: { onClose(): void; onCopy(svg: string): void }) {
    this.onClose = opts.onClose
    this.onCopy = opts.onCopy

    this.nameNode = el('span', { class: 'ish-name' })
    const closeBtn = el('button', { type: 'button', class: 'ish-btn ish-btn--ghost ish-btn--icon',
      title: '关闭', 'aria-label': '关闭', onClick: () => this.onClose() }, icon('lucide:x'))
    this.info = el('div', { class: 'ish-detail-info' })

    const tabs = el('ish-tabs', { class: 'ish-tabs', role: 'tablist', 'aria-label': '详情视图' })
    for (const t of TABS) {
      const btn = el('button', { type: 'button', class: 'ish-tab', role: 'tab',
        onClick: () => this.setTab(t.id) }, icon(t.ico), t.label)
      this.tabBtns.set(t.id, btn)
      tabs.append(btn)
    }

    this.previewImg = el('img')
    this.compareOriginalImg = el('img', { alt: '原图' })
    this.compareGenerated = el('img', { alt: '生成的 SVG' })
    this.compareLabel = el('div', { class: 'ish-compare-label' })
    this.compareWrap = el('div', { class: 'ish-compare' },
      el('div', { class: 'ish-compare-pane' }, this.compareLabel, this.compareOriginalImg),
      el('div', { class: 'ish-compare-pane' },
        el('div', { class: 'ish-compare-label' }, '生成的 SVG'), this.compareGenerated))
    this.compareEmpty = el('div', { class: 'ish-empty' },
      icon('lucide:image'), el('h3', { class: 'ish-empty__title' }, '没有原图'),
      el('p', { class: 'ish-empty__text' }, '这条记录没有保存输入图片，无法对比。'))
    this.sourceCode = el('code', { class: 'ish-code' })
    this.replay = new ReplayPlayer()
    this.replayEmpty = el('div', { class: 'ish-empty' },
      icon('lucide:image'), el('h3', { class: 'ish-empty__title' }, '没有可回放的 SVG'),
      el('p', { class: 'ish-empty__text' }, '这条记录只有原始文本。'))

    const previewPane = this.makePane('preview', this.previewImg)
    const comparePane = this.makePane('compare', this.compareWrap, this.compareEmpty)
    const sourcePane = this.makePane('source', this.sourceCode)
    const replayPane = this.makePane('replay', this.replay.root, this.replayEmpty)

    const box = el('div', { class: 'ish-modal-box' },
      el('div', { class: 'ish-detail' },
        el('div', { class: 'ish-detail-head' }, this.nameNode, closeBtn),
        this.info, tabs,
        el('div', { class: 'ish-modal-body' }, previewPane, comparePane, sourcePane, replayPane)))
    this.root = el('ish-detail', { class: 'ish-modal', role: 'dialog', 'aria-modal': 'true',
      onClick: (e: Event) => { if (e.target === this.root) this.onClose() } }, box)
    setClass(this.root, 'ish-hidden', true)
  }

  /** Show details for one attempt; pass itemName separate from attempt. */
  show(itemName: string, attempt: Attempt): void {
    this.itemName = itemName
    this.current = attempt
    setText(this.nameNode, `${itemName} · T${attempt.seq}`)
    this.root.setAttribute('aria-label', `${itemName} · T${attempt.seq}`)
    this.renderInfo(attempt)
    this.renderPreview(attempt)
    this.renderCompare(attempt)
    this.renderSource(attempt)
    this.renderReplay(attempt)
    this.setTab('preview')
    setClass(this.root, 'ish-hidden', false)
    if (!this.listening) {
      document.addEventListener('keydown', this.onKeyDown, true)
      this.listening = true
    }
  }

  /** Hide the dialog and stop any running replay timer. */
  close(): void {
    setClass(this.root, 'ish-hidden', true)
    this.replay.dispose()
    this.current = null
    if (this.listening) {
      document.removeEventListener('keydown', this.onKeyDown, true)
      this.listening = false
    }
  }

  /** Switch active tab without rebuilding any pane. */
  setTab(id: TabId): void {
    this.active = id
    for (const [tabId, btn] of this.tabBtns) btn.setAttribute('aria-selected', String(tabId === id))
    for (const [tabId, pane] of this.panes) setClass(pane, 'ish-hidden', tabId !== id)
    if (id === 'replay' && this.current) this.replay.setSvg(this.current.svg, this.current.content)
  }

  private makePane(id: TabId, ...content: Node[]): HTMLElement {
    const actions = el('div', { class: 'ish-actions' })
    this.paneActions.set(id, actions)
    const pane = el('div', { class: 'ish-tab-pane' }, ...content, actions)
    this.panes.set(id, pane)
    return pane
  }

  private renderInfo(a: Attempt): void {
    const p = a.params || {}
    const chips: Array<[string, string | number]> = [
      ['耗时', a.elapsedMs ? `${(a.elapsedMs / 1000).toFixed(1)}s` : '—'],
      ['token', a.usage?.completion_tokens ?? '—'],
      ['temperature', p.temperature ?? '—'],
      ['top_p', p.top_p ?? '—'],
      ['top_k', p.top_k ?? '—'],
      ['max_tokens', p.max_tokens ?? '—'],
    ]
    if (a.model) chips.push(['模型', a.model])
    if (a.at) chips.push(['时间', fmtTime(a.at)])
    this.info.replaceChildren(...chips.map(([k, v]) =>
      el('span', {}, el('b', {}, k), ' ', String(v))))
  }

  private renderPreview(a: Attempt): void {
    this.previewImg.src = svgDataUrl(a.svg || '')
    this.previewImg.alt = `T${a.seq}`
    this.paneActions.get('preview')!.replaceChildren(
      this.action('复制 SVG', 'lucide:copy', '复制 SVG 到剪贴板', () => this.onCopy(a.svg)),
      this.action('下载 SVG', 'lucide:download', '下载 SVG 文件', () => downloadText(svgFilename(this.itemName, a.seq), a.svg)),
    )
  }

  private renderCompare(a: Attempt): void {
    const preparedUrl = a.prepared?.dataUrl || ''
    const originalUrl = a.thumb || preparedUrl
    setClass(this.compareWrap, 'ish-hidden', !originalUrl)
    setClass(this.compareEmpty, 'ish-hidden', Boolean(originalUrl))
    if (originalUrl) {
      setText(this.compareLabel, preparedUrl && preparedUrl !== originalUrl ? '原图（预处理输入）' : '原图')
      this.compareOriginalImg.src = preparedUrl || originalUrl
      this.compareGenerated.src = svgDataUrl(a.svg || '')
      this.compareGenerated.alt = `T${a.seq}`
    }
    const file = (a as HistoryRecord).file
    this.paneActions.get('compare')!.replaceChildren(
      this.action('下载 SVG', 'lucide:download', '下载生成的 SVG', () => downloadText(svgFilename(this.itemName, a.seq), a.svg)),
      ...(file ? [this.action('原图下载', 'lucide:image-down', '下载原始输入图片',
        () => downloadBlob(originalFilename(this.itemName), file))] : []),
    )
  }

  private renderSource(a: Attempt): void {
    setText(this.sourceCode, a.svg || a.content || '(空)')
    this.paneActions.get('source')!.replaceChildren(
      this.action('复制源码', 'lucide:copy', '复制 SVG 源码到剪贴板', () => this.onCopy(a.svg || a.content)),
      this.action('下载源码', 'lucide:download', '下载 SVG 源码文件', () => downloadText(svgFilename(this.itemName, a.seq), a.svg || a.content)),
    )
  }

  private renderReplay(a: Attempt): void {
    setClass(this.replay.root, 'ish-hidden', !a.svg)
    setClass(this.replayEmpty, 'ish-hidden', Boolean(a.svg))
    this.paneActions.get('replay')!.replaceChildren(
      this.action('复制 SVG', 'lucide:copy', '复制 SVG 到剪贴板', () => this.onCopy(a.svg)),
    )
  }

  private action(label: string, ico: string, title: string, onClick: () => void): HTMLElement {
    return el('button', { type: 'button', class: 'ish-btn ish-btn--sm', title, onClick }, icon(ico), label)
  }
}
