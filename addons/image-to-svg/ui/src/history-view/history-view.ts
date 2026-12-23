import { t } from '../shared/i18n'
// History view: toolbar, empty state and the archive of finished SVG records.
// Retained mode: cards are keyed by record id and reused across updates.

import { el, icon, iconButton, setText, setClass } from '../shared/dom'
import { svgDataUrl } from '../domain/svg'
import type { HistoryRecord } from '../types'

export interface HistoryHost {
  onClearAll(): void
  onView(record: HistoryRecord): void
  onDownload(name: string, record: HistoryRecord): void
  onAddToWorkspace(record: HistoryRecord): void
  onDelete(id: string): void
}

function fmtTime(ts: number): string {
  if (!ts) return ''
  try { return new Date(ts).toLocaleString() } catch { return '' }
}

function fmtElapsed(ms: number): string {
  return ms ? `${(ms / 1000).toFixed(1)}s` : ''
}

/** One archived attempt card. */
class HistoryCard {
  readonly root: HTMLElement
  private readonly thumb: HTMLElement
  private readonly nameNode: HTMLElement
  private readonly metaNode: HTMLElement
  private readonly seq: HTMLElement
  private readonly headMeta: HTMLElement
  private readonly actions: HTMLElement
  private readonly preview: HTMLButtonElement
  private readonly host: HistoryHost
  private record!: HistoryRecord

  constructor(record: HistoryRecord, host: HistoryHost) {
    this.host = host
    this.thumb = el('div', { class: 'ish-hthumb' })
    this.nameNode = el('div', { class: 'ish-name' })
    this.metaNode = el('div', { class: 'ish-meta' })
    this.seq = el('span', { class: 'ish-seq' })
    this.headMeta = el('span', { class: 'ish-meta' })
    this.actions = el('span', { class: 'ish-attempt-actions' })
    this.preview = el('button', { type: 'button', class: 'ish-preview', title: t('点击查看详情', 'Click for details'),
      onClick: () => this.host.onView(this.record) })
    this.root = el('ish-history-card', { class: 'ish-hcard' },
      el('div', { class: 'ish-hcard-top' }, this.thumb,
        el('div', { class: 'ish-hcard-info' }, this.nameNode, this.metaNode)),
      el('div', { class: 'ish-attempt-head' }, this.seq, this.headMeta, this.actions),
      this.preview)
    this.setRecord(record)
  }

  get id(): string { return this.record.id }

  /** Update from a record (reuses the same nodes). */
  setRecord(record: HistoryRecord): void {
    if (record === this.record) return
    this.record = record
    setText(this.nameNode, record.name)
    this.nameNode.title = record.name
    setText(this.metaNode, [record.inputMeta, fmtTime(record.at)].filter(Boolean).join(' · '))
    setText(this.seq, `T${record.seq}`)
    setText(this.headMeta, [fmtElapsed(record.elapsedMs),
      record.usage?.completion_tokens ? `${record.usage.completion_tokens} tok` : '']
      .filter(Boolean).join(' · '))
    this.thumb.replaceChildren(record.thumb
      ? el('img', { class: 'ish-hthumb', src: record.thumb, alt: record.name })
      : t('无缩略图', 'No thumbnail'))
    if (!record.thumb) this.thumb.classList.add('ish-hthumb-empty')
    const addBtn = el('button', { type: 'button', class: 'ish-btn ish-btn--sm',
      title: t('添加到工作区继续生成', 'Add to workspace to generate again'), 'aria-label': t('添加到工作区', 'Add to workspace'),
      onClick: () => this.host.onAddToWorkspace(record) },
      icon('lucide:folder-plus'), t('添加到工作区', 'Add to workspace'))
    addBtn.disabled = !Boolean(record.file || record.prepared)
    this.actions.replaceChildren(
      addBtn,
      ...(record.svg ? [iconButton(t('下载 SVG', 'Download SVG'), 'lucide:download',
        () => this.host.onDownload(record.name, record))] : []),
      iconButton(t('删除这条记录', 'Delete this record'), 'lucide:trash-2',
        () => this.host.onDelete(record.id), 'danger'),
    )
    this.preview.replaceChildren(record.svg
      ? el('img', { src: svgDataUrl(record.svg), alt: `T${record.seq}` })
      : el('code', { class: 'ish-code' }, record.content || t('(空响应)', '(empty response)')))
  }
}

/** The whole history tab. */
export class HistoryView {
  readonly root: HTMLElement
  private readonly clearBtn: HTMLButtonElement
  private readonly hint: HTMLElement
  private readonly empty: HTMLElement
  private readonly grid: HTMLElement
  private readonly cards = new Map<string, HistoryCard>()
  private readonly host: HistoryHost

  constructor(host: HistoryHost) {
    this.host = host
    this.clearBtn = el('button', { type: 'button', class: 'ish-btn', title: t('清空全部历史记录', 'Clear all history'),
      onClick: () => this.host.onClearAll() }, icon('lucide:trash-2'), t('清空历史', 'Clear history'))
    this.hint = el('p', { class: 'ish-muted' })
    this.empty = el('div', { class: 'ish-empty' },
      icon('lucide:clock'),
      el('h3', { class: 'ish-empty__title' }, t('还没有历史记录', 'No history yet')),
      el('p', { class: 'ish-empty__text' }, t('在「工作区」生成 SVG 后，结果会自动归档到这里，刷新页面也不会丢。', 'Finished SVGs from the workspace are archived here automatically and survive reloads.')))
    this.grid = el('ish-grid', { class: 'ish-grid' })
    this.root = el('ish-history', { class: 'ish-history' },
      el('ish-toolbar', { class: 'ish-toolbar' },
        el('div', { class: 'ish-actions' }, this.clearBtn), this.hint),
      this.empty, this.grid)
  }

  /** Sync from current history records. */
  setRecords(records: HistoryRecord[]): void {
    this.clearBtn.disabled = !records.length
    setText(this.hint, t(`共 ${records.length} 条已完成的 SVG 记录，按时间倒序。历史仅供查看、回放和下载，不会参与批量生成。`, `${records.length} finished SVG records, newest first. History is for viewing, replay and download only; it is not part of batch generation.`))
    this.syncCards(records)
    setClass(this.empty, 'ish-hidden', records.length > 0)
    setClass(this.grid, 'ish-hidden', records.length === 0)
  }

  private syncCards(records: HistoryRecord[]): void {
    const wanted = new Set(records.map((r) => r.id))
    for (const [id, card] of this.cards) {
      if (!wanted.has(id)) { card.root.remove(); this.cards.delete(id) }
    }
    const keep = new Set<Node | undefined>(records.map((r) => this.cards.get(r.id)?.root))
    for (const child of Array.from(this.grid.childNodes)) {
      if (!keep.has(child)) child.remove()
    }
    let cursor: ChildNode | null = this.grid.firstChild
    for (const record of records) {
      let card = this.cards.get(record.id)
      if (!card) { card = new HistoryCard(record, this.host); this.cards.set(record.id, card) }
      else card.setRecord(record)
      if (cursor === card.root) { cursor = cursor.nextSibling; continue }
      this.grid.insertBefore(card.root, cursor)
    }
    while (cursor) {
      const next = cursor.nextSibling
      cursor.remove()
      cursor = next
    }
  }
}
