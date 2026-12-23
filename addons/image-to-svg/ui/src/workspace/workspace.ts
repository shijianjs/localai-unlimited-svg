import { t } from '../shared/i18n'
// Workspace view: toolbar, card grid, item cards, attempt cards and the live
// streaming card. Retained mode: cards are keyed by id and reused across
// updates; only named setters touch the affected nodes.

import { el, icon, iconButton, setText, setClass } from '../shared/dom'
import { LiveSvg } from '../domain/replay'
import { svgDataUrl } from '../domain/svg'
import type { Attempt, RendererApi, WorkItem } from '../types'

export interface WorkspaceHost {
  onAddFiles(): void
  onPaste(): void
  onGenerate(id: string): void
  onGenerateBatch(): void
  onCancel(): void
  onClearWorkspace(): void
  onClearAttempts(id: string): void
  onRemove(id: string): void
  onView(name: string, attempt: Attempt, source?: WorkItem): void
  onCopy(svg: string): void
  onDownload(name: string, attempt: Attempt): void
  registerRenderer(id: string, api: RendererApi | null): void
}

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function fmtElapsed(ms: number): string {
  return ms ? `${(ms / 1000).toFixed(1)}s` : ''
}

/** One finished attempt under an item card. */
class AttemptCard {
  readonly root: HTMLElement
  private readonly seq: HTMLElement
  private readonly meta: HTMLElement
  private readonly actions: HTMLElement
  private readonly body: HTMLElement
  private current!: Attempt
  private readonly host: WorkspaceHost
  private readonly itemName: string
  private readonly getSource: () => WorkItem

  constructor(attempt: Attempt, itemName: string, source: () => WorkItem, host: WorkspaceHost) {
    this.itemName = itemName
    this.getSource = source
    this.host = host
    this.seq = el('span', { class: 'ish-seq' })
    this.meta = el('span', { class: 'ish-meta' })
    this.actions = el('span', { class: 'ish-attempt-actions' })
    this.body = el('div', { class: 'ish-attempt-body' })
    this.root = el('ish-attempt', { class: 'ish-attempt' },
      el('div', { class: 'ish-attempt-head' }, this.seq, this.meta, this.actions),
      this.body)
    this.setAttempt(attempt)
  }

  get id(): string { return this.current.id }

  /** Replace the displayed attempt (reuses the same nodes). */
  setAttempt(attempt: Attempt): void {
    if (attempt === this.current) return
    this.current = attempt
    setText(this.seq, `T${attempt.seq}`)
    setText(this.meta, [fmtElapsed(attempt.elapsedMs),
      attempt.usage?.completion_tokens ? `${attempt.usage.completion_tokens} tok` : '']
      .filter(Boolean).join(' · '))
    this.actions.replaceChildren()
    if (attempt.svg) {
      const view = () => this.host.onView(this.itemName, attempt, this.getSource())
      this.actions.append(
        this.leadAction(t('回放', 'Replay'), 'lucide:play', t('查看回放与详情', 'View replay and details'), view),
        iconButton(t('复制 SVG', 'Copy SVG'), 'lucide:copy', () => this.host.onCopy(attempt.svg), 'ghost'),
        iconButton(t('下载 SVG', 'Download SVG'), 'lucide:download', () => this.host.onDownload(this.itemName, attempt), 'ghost'),
      )
      const img = el('img', { src: svgDataUrl(attempt.svg), alt: `T${attempt.seq}` })
      this.body.replaceChildren(el('button', {
        type: 'button', class: 'ish-preview', title: t('点击查看详情', 'Click for details'),
        onClick: view,
      }, img))
    } else {
      this.body.replaceChildren(el('code', { class: 'ish-code' }, attempt.content || t('(空响应)', '(empty response)')))
    }
  }

  /** First action in a group keeps a text label; icon-only peers use iconButton. */
  private leadAction(label: string, ico: string, title: string, onClick: () => void): HTMLElement {
    return el('button', { type: 'button', class: 'ish-btn ish-btn--ghost ish-btn--sm',
      title, 'aria-label': title, onClick }, icon(ico), label)
  }
}

/** Live streaming card with an incremental SVG renderer. */
class LiveCard {
  readonly root: HTMLElement
  private readonly elapsedNode: HTMLElement
  private readonly live: LiveSvg
  private readonly codeNode: HTMLElement
  private readonly renderer: RendererApi

  constructor(item: WorkItem, host: WorkspaceHost) {
    this.elapsedNode = el('span', { class: 'ish-meta' })
    const hostEl = el('div', { class: 'ish-live-host' })
    this.live = new LiveSvg(hostEl)
    this.codeNode = el('span')
    this.renderer = {
      feed: (text) => {
        this.live.feed(text)
        setText(this.codeNode, text.slice(0, 20000))
      },
    }
    host.registerRenderer(item.id, this.renderer)
    this.root = el('ish-live-card', { class: 'ish-attempt ish-live' },
      el('div', { class: 'ish-attempt-head' },
        el('span', { class: 'ish-seq' }, `T${(item.attempts.length || 0) + 1}`),
        el('span', { class: 'ish-chip' }, t('生成中', 'Generating')), this.elapsedNode),
      hostEl,
      el('p', { class: 'ish-muted' }, t('生成中，SVG 正在逐段绘制…', 'Generating — SVG is being drawn incrementally…')),
      el('code', { class: 'ish-code' }, this.codeNode))
  }

  setElapsed(ms: number): void {
    setText(this.elapsedNode, fmtElapsed(ms))
  }

  dispose(id: string, host: WorkspaceHost): void {
    host.registerRenderer(id, null)
  }
}

/** One uploaded image card with its attempts. */
class ItemCard {
  readonly root: HTMLElement
  private readonly thumb: HTMLImageElement
  private readonly nameNode: HTMLElement
  private readonly metaNode: HTMLElement
  private readonly errorNode: HTMLElement
  private readonly genBtn: HTMLButtonElement
  private readonly genLabel: HTMLElement
  private readonly clearBtn: HTMLButtonElement
  private readonly removeBtn: HTMLButtonElement
  private readonly attemptsWrap: HTMLElement
  private readonly attempts: AttemptCard[] = []
  private live: LiveCard | null = null
  private readonly host: WorkspaceHost
  private readonly id: string
  private latest!: WorkItem

  constructor(item: WorkItem, host: WorkspaceHost) {
    this.id = item.id
    this.host = host
    this.thumb = el('img', { class: 'ish-thumb', src: item.previewUrl, alt: item.name })
    this.nameNode = el('div', { class: 'ish-name', title: item.name })
    this.metaNode = el('div', { class: 'ish-meta' })
    this.errorNode = el('div', { class: 'ish-callout ish-callout--error', role: 'alert' })
    this.genLabel = el('span', {}, t('生成 SVG', 'Generate SVG'))
    this.genBtn = el('button', { type: 'button', class: 'ish-btn ish-btn--primary',
      title: t('用当前参数生成 SVG', 'Generate SVG with current parameters'), 'aria-label': t('生成 SVG', 'Generate SVG'),
      onClick: () => this.host.onGenerate(this.id) }, icon('lucide:wand-sparkles'), this.genLabel)
    this.clearBtn = iconButton(t('清空该图片的生成结果', 'Clear results for this image'), 'lucide:eraser',
      () => this.host.onClearAttempts(this.id))
    this.removeBtn = iconButton(t('从工作区移除这张图片', 'Remove this image from workspace'), 'lucide:trash-2',
      () => this.host.onRemove(this.id), 'danger')
    this.attemptsWrap = el('div', { class: 'ish-attempts' })
    this.root = el('ish-card', { class: 'ish-card' },
      el('div', { class: 'ish-card-top' }, this.thumb,
        el('div', { class: 'ish-card-info' }, this.nameNode, this.metaNode, this.errorNode,
          el('div', { class: 'ish-actions' }, this.genBtn, this.clearBtn, this.removeBtn))),
      this.attemptsWrap)
  }

  /** Update this card from the current item state, reusing attempt nodes. */
  setItem(item: WorkItem, busy: boolean): void {
    this.latest = item
    setText(this.nameNode, item.name)
    this.nameNode.title = item.name
    if (this.thumb.src !== item.previewUrl) this.thumb.src = item.previewUrl
    setText(this.metaNode, [fmtBytes(item.size),
      item.prepared ? `${item.prepared.width}×${item.prepared.height}` : item.status === 'preparing' ? t('预处理中…', 'Preparing…') : '']
      .filter(Boolean).join(' · '))
    setText(this.errorNode, item.error)
    setClass(this.errorNode, 'ish-hidden', !item.error)
    setText(this.genLabel, item.status === 'generating' ? t('生成中…', 'Generating…') : item.attempts.length ? t('再生成一次', 'Generate again') : t('生成 SVG', 'Generate SVG'))
    this.genBtn.disabled = busy || !item.prepared
    this.clearBtn.disabled = busy || !item.attempts.length
    this.removeBtn.disabled = busy || item.status === 'generating'
    this.syncAttempts(item)
  }

  dispose(): void {
    if (this.live) this.live.dispose(this.id, this.host)
  }

  /** Incrementally reconcile the live card and attempt cards. */
  private syncAttempts(item: WorkItem): void {
    const generating = item.status === 'generating' || Boolean(item.live)
    if (generating && !this.live) this.live = new LiveCard(item, this.host)
    else if (!generating && this.live) {
      this.live.dispose(this.id, this.host)
      this.live = null
    }
    if (this.live) this.live.setElapsed(item.live?.elapsedMs || 0)

    this.reconcileAttempts(item)
    this.placeAttempts()
  }

  private reconcileAttempts(item: WorkItem): void {
    const byId = new Map(this.attempts.map((c) => [c.id, c]))
    const next: AttemptCard[] = []
    for (const a of item.attempts) {
      const existing = byId.get(a.id)
      if (existing) { existing.setAttempt(a); next.push(existing) }
      else next.push(new AttemptCard(a, item.name, () => this.latest, this.host))
    }
    this.attempts.length = 0
    this.attempts.push(...next)
  }

  /** Move existing nodes into order without recreating them. */
  private placeAttempts(): void {
    const desired: Node[] = []
    if (this.live) desired.push(this.live.root)
    for (const c of this.attempts) desired.push(c.root)
    const keep = new Set(desired)
    for (const child of Array.from(this.attemptsWrap.childNodes)) {
      if (!keep.has(child)) child.remove()
    }
    let cursor: ChildNode | null = this.attemptsWrap.firstChild
    for (const node of desired) {
      if (cursor === node) { cursor = cursor.nextSibling; continue }
      this.attemptsWrap.insertBefore(node, cursor)
    }
    while (cursor) {
      const next = cursor.nextSibling
      cursor.remove()
      cursor = next
    }
    setClass(this.attemptsWrap, 'ish-hidden', desired.length === 0)
  }
}

/** The whole work tab: toolbar, empty state and the item card grid. */
export class WorkspaceView {
  readonly root: HTMLElement
  private readonly addBtn: HTMLButtonElement
  private readonly pasteBtn: HTMLButtonElement
  private readonly batchBtn: HTMLButtonElement
  private readonly batchLabel: HTMLElement
  private readonly cancelBtn: HTMLButtonElement
  private readonly clearBtn: HTMLButtonElement
  private readonly hint: HTMLElement
  private readonly empty: HTMLElement
  private readonly grid: HTMLElement
  private readonly cards = new Map<string, ItemCard>()
  private readonly host: WorkspaceHost

  constructor(host: WorkspaceHost) {
    this.host = host
    this.addBtn = this.button(t('添加图片', 'Add images'), () => this.host.onAddFiles(), 'primary', 'lucide:image-plus', t('添加图片', 'Add images'))
    this.pasteBtn = this.button(t('粘贴截图', 'Paste image'), () => this.host.onPaste(), '', 'lucide:clipboard-paste',
      t('也可直接按 Ctrl+V（Mac 为 ⌘V）粘贴剪贴板里的截图', 'Or press Ctrl+V (⌘V on Mac) to paste a screenshot from the clipboard'))
    this.batchLabel = el('span', {}, t('批量生成', 'Batch generate'))
    this.batchBtn = this.button(this.batchLabel, () => this.host.onGenerateBatch(), 'primary', 'lucide:sparkles', t('批量生成所有已就绪图片', 'Batch generate all prepared images'))
    this.cancelBtn = iconButton(t('取消生成', 'Cancel generation'), 'lucide:x', () => this.host.onCancel())
    this.clearBtn = iconButton(t('清空工作区', 'Clear workspace'), 'lucide:trash-2', () => this.host.onClearWorkspace(), 'danger')
    this.hint = el('p', { class: 'ish-muted' }, t('也可以把图片拖进页面，或按 Ctrl+V（Mac 为 ⌘V）粘贴截图。完成的 SVG 自动存入「历史」，清空工作区不会影响历史。', 'You can also drag images onto the page, or press Ctrl+V (⌘V on Mac) to paste a screenshot. Finished SVGs are archived in History; clearing the workspace does not affect it.'))
    this.empty = this.makeEmpty()
    this.grid = el('ish-grid', { class: 'ish-grid' })
    this.root = el('ish-workspace', { class: 'ish-workspace' },
      el('ish-toolbar', { class: 'ish-toolbar' },
        el('div', { class: 'ish-actions' }, this.addBtn, this.pasteBtn, this.batchBtn, this.cancelBtn, this.clearBtn),
        this.hint),
      this.empty, this.grid)
  }

  /** Sync the workspace from current items and busy state. */
  setItems(items: WorkItem[], busy: boolean, readyCount: number): void {
    setText(this.batchLabel, t(`批量生成（${readyCount}）`, `Batch generate (${readyCount})`))
    this.addBtn.disabled = busy
    this.pasteBtn.disabled = busy
    this.batchBtn.disabled = busy || !readyCount
    setClass(this.cancelBtn, 'ish-hidden', !busy)
    this.clearBtn.disabled = busy || !items.length
    this.syncCards(items, busy)
    setClass(this.empty, 'ish-hidden', items.length > 0)
    setClass(this.grid, 'ish-hidden', items.length === 0)
  }

  private syncCards(items: WorkItem[], busy: boolean): void {
    const wanted = new Set(items.map((it) => it.id))
    for (const [id, card] of this.cards) {
      if (!wanted.has(id)) { card.root.remove(); card.dispose(); this.cards.delete(id) }
    }
    const keep = new Set<Node | undefined>(items.map((it) => this.cards.get(it.id)?.root))
    for (const child of Array.from(this.grid.childNodes)) {
      if (!keep.has(child)) child.remove()
    }
    let cursor: ChildNode | null = this.grid.firstChild
    for (const item of items) {
      let card = this.cards.get(item.id)
      if (!card) { card = new ItemCard(item, this.host); this.cards.set(item.id, card) }
      card.setItem(item, busy)
      if (cursor === card.root) { cursor = cursor.nextSibling; continue }
      this.grid.insertBefore(card.root, cursor)
    }
    while (cursor) {
      const next = cursor.nextSibling
      cursor.remove()
      cursor = next
    }
  }

  private makeEmpty(): HTMLElement {
    const pick = el('button', { type: 'button', class: 'ish-btn ish-btn--primary',
      onClick: () => this.host.onAddFiles() }, icon('lucide:image-plus'), t('选择图片', 'Choose images'))
    return el('div', { class: 'ish-empty' },
      icon('lucide:image'),
      el('h3', { class: 'ish-empty__title' }, t('还没有图片', 'No images yet')),
      el('p', { class: 'ish-empty__text' },
        t('选择图片、把 PNG / JPEG / WebP 拖进来，或按 Ctrl+V（Mac 为 ⌘V）粘贴截图。图片会在浏览器里按官方 recipe 预处理为 2048×2048 灰底输入，原图不会被上传到别处。', 'Choose images, drag PNG / JPEG / WebP onto the page, or press Ctrl+V (⌘V on Mac) to paste a screenshot. Images are preprocessed in the browser to a 2048×2048 gray-padded input; originals are never uploaded elsewhere.')),
      pick)
  }

  private button(label: string | Node, onClick: () => void, variant = '',
    iconName = '', title = ''): HTMLButtonElement {
    const cls = ['ish-btn', variant && `ish-btn--${variant}`].filter(Boolean).join(' ')
    return el('button', { type: 'button', class: cls, title: title || undefined, onClick },
      iconName ? icon(iconName) : null, label)
  }
}
