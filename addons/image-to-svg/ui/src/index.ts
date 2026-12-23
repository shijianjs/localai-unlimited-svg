// Entry point: the thin React mount bridge plus the App controller.
//
// LocalAI loads this ES module and calls createAddon(sdk). The returned
// Component is a plain React function component that only creates one host
// <div> and mounts a retained-mode native-DOM App into its shadow root.
// Everything below the bridge is plain TypeScript + DOM; the host's React and
// component kit are not used by the page itself.

import 'iconify-icon'
import { el, icon, iconButton, infoTip, setText, setClass } from './shared/dom'
import { defineTags } from './shared/tags'
import { adopt, allSheets } from './shared/sheet'
import { t, lang, switchLang } from './shared/i18n'
import type { Region } from './shared/i18n'
import { SettingsBar } from './settings/settings'
import { WorkspaceView } from './workspace/workspace'
import { HistoryView } from './history-view/history-view'
import { DetailModal } from './detail/detail'
import { SetupView } from './setup/setup'
import type { ApplyArgs } from './setup/setup'
import { prepareImage } from './domain/prepare-image'
import { loadHistory, saveRecord, deleteHistoryItem, clearHistory } from './domain/history'
import { extractSvg, svgFilename, downloadText, downloadBlob, originalFilename, copyText } from './domain/svg'
import { detectFormat, desiredSources, staleSources } from './domain/sources'
import type { SourceInfo, SourcePayload } from './domain/sources'
import type { AddonSdk, Addon } from '../sdk'
import type { Settings, SettingKey, Attempt, HistoryRecord, WorkItem, LiveState, RendererApi } from './types'

const SETTINGS_KEY = 'unlimited-svg-image-to-svg-settings-v2'
const DEFAULT_MODEL = 'unlimited-svg-q5_k_m'
const DEFAULT_SETTINGS: Settings = {
  model: DEFAULT_MODEL,
  temperature: 0.5,
  top_p: 0.95,
  top_k: 64,
  max_tokens: 16384,
}

type MainTab = 'work' | 'history' | 'setup'
type Notify = NonNullable<AddonSdk['notify']>

function uid(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return 'id-' + Math.random().toString(16).slice(2) + Date.now().toString(16)
}

function num(value: number | '' | undefined, fallback: number): number {
  if (value === '' || value === null || value === undefined) return fallback
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function errMsg(e: unknown): string {
  return e && typeof e === 'object' && 'message' in e ? String((e as Error).message) : String(e)
}

function isAbort(e: unknown): boolean {
  return Boolean(e && typeof e === 'object' && (e as Error).name === 'AbortError')
}

/** Name a pasted screenshot so repeated pastes never collide in history. */
function pasteFilename(type: string): string {
  const ext = (type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  return `paste-${stamp}.${ext}`
}

/** Pull image files out of a ClipboardEvent (screenshots from Snipaste / OS / browser). */
function clipboardImages(data: DataTransfer | null): File[] {
  if (!data) return []
  const out: File[] = []
  for (const item of Array.from(data.items || [])) {
    if (item.kind !== 'file' || !String(item.type || '').startsWith('image/')) continue
    const file = item.getAsFile()
    if (file) out.push(new File([file], pasteFilename(file.type || item.type), { type: file.type || item.type }))
  }
  if (!out.length) {
    for (const file of Array.from(data.files || [])) {
      if (String(file.type || '').startsWith('image/')) {
        out.push(new File([file], pasteFilename(file.type), { type: file.type }))
      }
    }
  }
  return out
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETTINGS }
    return { ...DEFAULT_SETTINGS, ...(parsed as Partial<Settings>) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

function saveSettings(settings: Settings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch { /* private mode */ }
}

/** The whole page: owns all session state, business actions and child views. */
class App {
  private readonly sdk: AddonSdk
  private readonly notify: Notify
  private readonly host: HTMLElement
  private readonly shadow: ShadowRoot
  private readonly fileInput: HTMLInputElement
  private readonly globalError: HTMLElement
  private readonly tabBtns = new Map<MainTab, HTMLButtonElement>()
  private readonly settingsBar: SettingsBar
  private readonly workspaceView: WorkspaceView
  private readonly historyView: HistoryView
  private readonly setupView: SetupView
  private readonly detailModal: DetailModal
  private readonly liveRenderers = new Map<string, RendererApi>()
  private readonly previews = new Set<string>()
  private readonly prepareQueue: Array<{ id: string; file: File }> = []

  private settings: Settings = loadSettings()
  private models: string[] = []
  private loadingModels = false
  private tab: MainTab = 'work'
  private items: WorkItem[] = []
  private history: HistoryRecord[] = []
  private busy = false
  private abort: AbortController | null = null
  private pumping = false
  private mounted = true

  constructor(sdk: AddonSdk, host: HTMLElement) {
    this.sdk = sdk
    this.notify = sdk.notify || { info() {}, success() {}, warning() {}, error() {} }
    this.host = host
    this.shadow = host.attachShadow({ mode: 'open' })
    adopt(this.shadow, allSheets())

    this.fileInput = el('input', { class: 'ish-file-input', type: 'file',
      accept: 'image/*', multiple: true,
      onChange: () => { this.addFiles(this.fileInput.files); this.fileInput.value = '' } })
    this.globalError = el('div', { class: 'ish-callout ish-callout--error', role: 'alert' })
    this.settingsBar = new SettingsBar({
      onChange: (key, value) => this.updateSetting(key, value),
      onRefresh: () => { void this.loadModels() },
    })
    this.workspaceView = new WorkspaceView({
      onAddFiles: () => this.fileInput.click(),
      onPaste: () => { void this.pasteFromClipboard() },
      onGenerate: (id) => { void this.generateSingle(id) },
      onGenerateBatch: () => { void this.generateBatch() },
      onCancel: () => this.cancel(),
      onClearWorkspace: () => this.clearWorkspace(),
      onClearAttempts: (id) => this.clearAttempts(id),
      onRemove: (id) => this.removeItem(id),
      onView: (name, attempt, source) => this.viewAttempt(name, attempt, source),
      onCopy: (svg) => { void this.copyInline(svg) },
      onDownload: (name, attempt) => this.downloadSvg(name, attempt),
      registerRenderer: (id, api) => this.registerRenderer(id, api),
    })
    this.historyView = new HistoryView({
      onClearAll: () => this.clearAllHistory(),
      onView: (record) => this.viewAttempt(record.name, record, record),
      onDownload: (name, record) => this.downloadSvg(name, record),
      onAddToWorkspace: (record) => this.addToWorkspace(record),
      onDelete: (id) => this.deleteHistoryRecord(id),
    })
    this.setupView = new SetupView({
      listSources: () => this.listSources(),
      applySources: ({ base, edition }) => this.applySources(base, edition),
    })
    this.detailModal = new DetailModal({
      onClose: () => this.closeDetail(),
      onCopy: (svg) => { void this.copyInline(svg) },
    })

    const langBtn = iconButton(lang() === 'zh' ? 'Switch to English' : '切换到中文',
      'lucide:languages', () => switchLang(lang() === 'zh' ? 'en' : 'zh'))

    const root = el('ish-app', { class: 'ish-page',
      onDragOver: (e: Event) => e.preventDefault(),
      onDrop: (e: Event) => {
        e.preventDefault()
        if (!this.busy) this.addFiles((e as DragEvent).dataTransfer?.files || null)
      } },
      this.fileInput,
      el('ish-header', { class: 'ish-header' },
        el('div', { class: 'ish-header__bar' },
          el('h1', { class: 'ish-header__title' }, t('图片转 SVG', 'Image to SVG')),
          langBtn),
        el('p', { class: 'ish-header__supporting' },
          t('上传图片，调用 Unlimited-SVG 生成 SVG，支持流式预览、回放与历史归档。',
            'Upload images and turn them into SVG with Unlimited-SVG: streaming preview, replay and history.'),
          infoTip(t('图片在浏览器里按官方 recipe 预处理为 2048×2048 灰底输入，原图不外传；同一张图可反复生成，也可一次批量跑多张；生成的 SVG 自动归档到「历史」，刷新不丢。',
            'Images are preprocessed in the browser to a 2048×2048 gray-padded input per the official recipe; originals never leave the browser. Repeat trials on one image or batch several; finished SVGs are archived in History and survive reloads.')))),
      this.globalError,
      this.settingsBar.root,
      this.makeTabs(),
      this.workspaceView.root,
      this.historyView.root,
      this.setupView.root,
      this.detailModal.root)
    this.shadow.append(root)
  }

  /** Start async loads once the DOM is attached. */
  mount(): void {
    document.addEventListener('paste', this.onDocumentPaste)
    void this.loadModels()
    void loadHistory().then((rows) => {
      if (this.mounted) this.history = Array.isArray(rows) ? rows : []
      this.render()
    })
    this.render()
  }

  /** Release object URLs, abort in-flight requests, drop the shadow tree. */
  dispose(): void {
    this.mounted = false
    document.removeEventListener('paste', this.onDocumentPaste)
    this.abort?.abort()
    this.detailModal.close()
    for (const url of this.previews) URL.revokeObjectURL(url)
    this.previews.clear()
    this.host.replaceChildren()
  }

  /** Update the whole page through named setters (no node rebuild). */
  private render(): void {
    setText(this.globalError, this.getGlobalError())
    setClass(this.globalError, 'ish-hidden', !this.getGlobalError())
    this.settingsBar.setModels(this.models, this.settings.model)
    this.settingsBar.setSettings(this.settings)
    this.settingsBar.setBusy(this.busy)
    this.settingsBar.setLoadingModels(this.loadingModels)
    for (const [id, btn] of this.tabBtns) btn.setAttribute('aria-selected', String(id === this.tab))
    setClass(this.workspaceView.root, 'ish-hidden', this.tab !== 'work')
    setClass(this.historyView.root, 'ish-hidden', this.tab !== 'history')
    setClass(this.setupView.root, 'ish-hidden', this.tab !== 'setup')
    this.workspaceView.setItems(this.items, this.busy, this.readyCount())
    this.historyView.setRecords(this.history)
  }

  private getGlobalError(): string {
    return this.globalError.dataset.message || ''
  }

  private setGlobalError(message: string): void {
    this.globalError.dataset.message = message
  }

  private readyCount(): number {
    return this.items.filter((it) => it.prepared).length
  }

  private makeTabs(): HTMLElement {
    const strip = el('ish-tabs', { class: 'ish-tabs', role: 'tablist',
      'aria-label': t('工作视图', 'Workspace views') })
    const tabs: Array<[MainTab, string, string]> = [
      ['work', t('工作区', 'Work'), 'lucide:images'],
      ['history', t('历史', 'History'), 'lucide:clock'],
      ['setup', t('初始化', 'Setup'), 'lucide:plug-zap'],
    ]
    for (const [id, label, ico] of tabs) {
      const btn = el('button', { type: 'button', class: 'ish-tab', role: 'tab',
        onClick: () => {
          this.tab = id
          this.render()
          if (id === 'setup') void this.setupView.refresh()
        } }, icon(ico), label)
      this.tabBtns.set(id, btn)
      strip.append(btn)
    }
    return strip
  }

  private updateSetting(key: SettingKey, value: Settings[SettingKey]): void {
    this.settings = { ...this.settings, [key]: value }
    saveSettings(this.settings)
    this.render()
  }

  private registerRenderer(id: string, api: RendererApi | null): void {
    if (api) this.liveRenderers.set(id, api)
    else this.liveRenderers.delete(id)
  }

  private async loadModels(): Promise<void> {
    this.loadingModels = true
    this.setGlobalError('')
    try {
      const res = await this.sdk.core.fetch('/v1/models')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json() as { data?: Array<{ id?: unknown }> }
      const rows = Array.isArray(data?.data) ? data.data : []
      const ids = rows.map((r) => r?.id)
        .filter((id): id is string => typeof id === 'string' && id.startsWith('unlimited-svg'))
        .sort()
      this.models = ids
      if (ids.length && !ids.includes(this.settings.model)) {
        this.settings = { ...this.settings, model: ids[0] }
        saveSettings(this.settings)
      }
    } catch (e) {
      this.setGlobalError(t('读取模型列表失败：', 'Failed to load models: ') + errMsg(e))
    } finally {
      this.loadingModels = false
      this.render()
    }
  }

  private async listSources(): Promise<SourceInfo[]> {
    const res = await this.sdk.core.fetch('/api/library/sources')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json() as { sources?: SourceInfo[] }
    return Array.isArray(data?.sources) ? data.sources : []
  }

  /** Register the model + backend library sources, mirroring apply_sources.py. */
  private async applySources(base: string, edition: Region): Promise<string[]> {
    const existing = await this.listSources()
    const map = new Map(existing.map((s) => [s.id, s]))
    const fmt = detectFormat(existing, 'auto')
    const steps: string[] = []
    const wanted = desiredSources(fmt, base, edition, true)
    const stale = staleSources(fmt, base, edition)
    const call = async (method: string, path: string, body?: SourcePayload): Promise<void> => {
      const res = await this.sdk.core.fetch(path, {
        method,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      })
      if (!res.ok) {
        const detail = await res.text().catch(() => '')
        throw new Error(`HTTP ${res.status}${detail ? ': ' + detail.slice(0, 300) : ''}`)
      }
    }
    for (const src of stale) {
      const cur = map.get(src.id)
      if (cur?.enabled) {
        await call('POST', `/api/library/sources/${src.id}/disable`)
        steps.push(t(`停用旧源 ${src.id}`, `Disabled stale source ${src.id}`))
      }
    }
    for (const src of wanted) {
      const cur = map.get(src.id)
      if (cur && cur.url !== src.url) {
        await call('DELETE', `/api/library/sources/${src.id}`)
        map.delete(src.id)
      }
      if (!map.has(src.id)) {
        try {
          await call('POST', '/api/library/sources', src)
          steps.push(t(`已添加 ${src.id}`, `Added ${src.id}`))
        } catch (e) {
          if (!String(e).includes('409')) throw e
          await call('POST', `/api/library/sources/${src.id}/enable`)
          steps.push(t(`已启用 ${src.id}`, `Enabled ${src.id}`))
        }
      } else if (!cur?.enabled) {
        await call('POST', `/api/library/sources/${src.id}/enable`)
        steps.push(t(`已启用 ${src.id}`, `Enabled ${src.id}`))
      } else {
        steps.push(t(`${src.id} 已是最新`, `${src.id} already up to date`))
      }
    }
    return steps
  }

  /** Global paste handler: screenshots pasted anywhere on the page become work items. */
  private readonly onDocumentPaste = (e: ClipboardEvent): void => {
    if (!this.mounted || this.tab !== 'work' || this.busy) return
    const files = clipboardImages(e.clipboardData || null)
    if (!files.length) return
    e.preventDefault()
    this.addFiles(files)
    this.notify.success(t('已粘贴图片', 'Pasted image'))
  }

  /** Explicit "paste" button: read Clipboard API when allowed, else guide Ctrl+V. */
  private async pasteFromClipboard(): Promise<void> {
    if (this.busy) return
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      this.notify.info(t('请按 Ctrl+V（Mac 为 ⌘V）粘贴截图', 'Press Ctrl+V (⌘V on Mac) to paste a screenshot'))
      return
    }
    try {
      const items = await navigator.clipboard.read()
      const files: File[] = []
      for (const item of items) {
        const type = item.types.find((m) => String(m).startsWith('image/'))
        if (!type) continue
        const blob = await item.getType(type)
        files.push(new File([blob], pasteFilename(type), { type }))
      }
      if (!files.length) {
        this.notify.warning(t('剪贴板里没有图片，请先截图再粘贴', 'No image in clipboard; take a screenshot first'))
        return
      }
      this.tab = 'work'
      this.addFiles(files)
      this.notify.success(t('已粘贴图片', 'Pasted image'))
    } catch {
      this.notify.info(t('浏览器未授权读取剪贴板，请直接按 Ctrl+V（Mac 为 ⌘V）粘贴', 'Clipboard read not permitted; press Ctrl+V (⌘V on Mac) instead'))
    }
  }

  private addFiles(list: FileList | File[] | null): void {
    const files = Array.from(list || []).filter((f) => f && String(f.type || '').startsWith('image/'))
    if (!files.length) { this.notify.warning(t('请选择图片文件', 'Please choose image files')); return }
    this.tab = 'work'
    for (const file of files) {
      const item = this.newItem(file)
      this.items = [item, ...this.items]
      this.prepareQueue.push({ id: item.id, file })
    }
    this.render()
    void this.pumpPrepare()
  }

  private newItem(file: File): WorkItem {
    const previewUrl = URL.createObjectURL(file)
    this.previews.add(previewUrl)
    return {
      id: uid(), name: file.name || 'image', size: file.size, file,
      createdAt: Date.now(), previewUrl, thumb: '', prepared: null,
      status: 'preparing', error: '', attempts: [], live: null,
    }
  }

  private async pumpPrepare(): Promise<void> {
    if (this.pumping) return
    this.pumping = true
    try {
      while (this.prepareQueue.length) {
        const job = this.prepareQueue.shift()!
        await this.prepareItem(job.id, job.file)
      }
    } finally {
      this.pumping = false
    }
  }

  private async prepareItem(id: string, file: File): Promise<void> {
    try {
      const [prepared, thumb] = await Promise.all([prepareImage(file), this.makeThumb(file)])
      if (!this.mounted) return
      this.patchItem(id, { prepared, thumb, status: 'ready', error: '' })
    } catch (e) {
      if (!this.mounted) return
      this.patchItem(id, { status: 'error', error: t('预处理失败：', 'Preprocessing failed: ') + errMsg(e) })
    }
  }

  private patchItem(id: string, patch: Partial<WorkItem>): void {
    this.items = this.items.map((it) => it.id === id ? { ...it, ...patch } : it)
    this.render()
  }

  private async makeThumb(file: File): Promise<string> {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
      const scale = Math.min(1, 160 / Math.max(bmp.width, bmp.height))
      const canvas = el('canvas', {
        width: String(Math.max(1, Math.round(bmp.width * scale))),
        height: String(Math.max(1, Math.round(bmp.height * scale))),
      })
      canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      if (typeof bmp.close === 'function') bmp.close()
      return canvas.toDataURL('image/jpeg', 0.8)
    } catch {
      return ''
    }
  }

  private removeItem(id: string): void {
    const target = this.items.find((it) => it.id === id)
    if (target && this.previews.has(target.previewUrl)) {
      URL.revokeObjectURL(target.previewUrl)
      this.previews.delete(target.previewUrl)
    }
    this.items = this.items.filter((it) => it.id !== id)
    this.render()
  }

  private clearAttempts(id: string): void {
    this.patchItem(id, { attempts: [], error: '', live: null })
  }

  private clearWorkspace(): void {
    for (const url of this.previews) URL.revokeObjectURL(url)
    this.previews.clear()
    this.prepareQueue.length = 0
    this.items = []
    this.render()
  }

  private clearAllHistory(): void {
    void clearHistory()
    this.history = []
    this.render()
  }

  private deleteHistoryRecord(id: string): void {
    void deleteHistoryItem(id)
    this.history = this.history.filter((r) => r.id !== id)
    this.render()
  }

  private async generateSingle(id: string): Promise<void> {
    const item = this.items.find((it) => it.id === id)
    if (this.busy || !item?.prepared) return
    const controller = new AbortController()
    this.startBusy(controller)
    try { await this.generateOne(item, controller) }
    catch (e) { if (!isAbort(e)) this.notify.error(errMsg(e)) }
    finally { this.endBusy() }
  }

  private async generateBatch(): Promise<void> {
    if (this.busy) return
    const ready = this.items.filter((it) => it.prepared)
    if (!ready.length) { this.notify.warning(t('先添加至少一张已经预处理完成的图片', 'Add at least one prepared image first')); return }
    const controller = new AbortController()
    this.startBusy(controller)
    try {
      for (const item of ready) {
        if (controller.signal.aborted) break
        try { await this.generateOne(item, controller) }
        catch (e) { if (isAbort(e)) break }
      }
    } finally { this.endBusy() }
  }

  private startBusy(controller: AbortController): void {
    this.abort = controller
    this.busy = true
    this.setGlobalError('')
    this.render()
  }

  private endBusy(): void {
    this.busy = false
    this.abort = null
    this.render()
  }

  private cancel(): void {
    this.abort?.abort()
  }

  private async generateOne(item: WorkItem, controller: AbortController): Promise<void> {
    if (!item.prepared) throw new Error(t('图片尚未完成预处理', 'Image is not prepared yet'))
    const params = this.resolveParams()
    const started = performance.now()
    let text = ''
    let usage: Attempt['usage'] = null
    let lastUi = 0
    this.patchItem(item.id, { status: 'generating', error: '', live: { elapsedMs: 0, text: '' } })
    const timer = window.setInterval(() => this.tickElapsed(item.id, started, () => lastUi, (v) => { lastUi = v }), 200)
    try {
      const res = await this.postCompletions(item, params, controller.signal)
      const stream = await this.consumeStream(res, item.id, started, (t) => { text = t }, (u) => { usage = u }, (now) => {
        if (now - lastUi >= 120) { lastUi = now; return true }
        return false
      })
      text = stream.text
      usage = stream.usage
      this.finishAttempt(item, params, text, usage, started)
    } catch (e) {
      if (!this.mounted) return
      this.patchItem(item.id, { status: isAbort(e) ? 'ready' : 'error', live: null,
        error: isAbort(e) ? t('已取消本次生成', 'Generation cancelled') : errMsg(e) })
      throw e
    } finally {
      clearInterval(timer)
    }
  }

  private tickElapsed(id: string, started: number, get: () => number, set: (v: number) => void): void {
    const now = performance.now()
    if (now - get() >= 120) { set(now); this.patchLive(id, { elapsedMs: Math.round(now - started) }) }
  }

  private patchLive(id: string, patch: Partial<LiveState>): void {
    if (!this.mounted) return
    this.items = this.items.map((it) => it.id === id
      ? { ...it, live: { text: '', elapsedMs: 0, ...(it.live || {}), ...patch } } : it)
    this.render()
  }

  private resolveParams(): Settings {
    return {
      model: this.settings.model || DEFAULT_MODEL,
      temperature: num(this.settings.temperature, 0.5),
      top_p: num(this.settings.top_p, 0.95),
      top_k: Math.max(0, Math.round(num(this.settings.top_k, 64))),
      max_tokens: Math.max(1, Math.round(num(this.settings.max_tokens, 16384))),
    }
  }

  private postCompletions(item: WorkItem, params: Settings, signal: AbortSignal): Promise<Response> {
    return this.sdk.core.fetch('/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: params.model,
        messages: [{ role: 'user', content: [
          { type: 'image_url', image_url: { url: item.prepared!.dataUrl } },
          { type: 'text', text: ' SVG:' },
        ] }],
        temperature: params.temperature, top_p: params.top_p,
        top_k: params.top_k, max_tokens: params.max_tokens,
        stream: true, stream_options: { include_usage: true },
      }),
      signal,
    }).then((res) => {
      if (res.ok) return res
      return res.text().catch(() => '').then((detail) => {
        throw new Error(`HTTP ${res.status}${detail ? ': ' + detail.slice(0, 600) : ''}`)
      })
    })
  }

  private async consumeStream(
    res: Response, id: string, started: number,
    setTextOut: (t: string) => void, setUsage: (u: Attempt['usage']) => void,
    shouldUpdate: (now: number) => boolean,
  ): Promise<{ text: string; usage: Attempt['usage'] }> {
    const reader = res.body?.getReader()
    if (!reader) throw new Error(t('浏览器不支持流式响应', 'Streaming responses are not supported'))
    const decoder = new TextDecoder()
    let buffer = ''
    let text = ''
    let usage: Attempt['usage'] = null
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let cut: number
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 2)
        const parsed = this.parseBlock(block)
        if (parsed.usage) usage = parsed.usage
        text += parsed.piece
        if (parsed.piece) this.feedLive(id, text, started, shouldUpdate)
      }
    }
    const tail = this.parseBlock(buffer)
    if (tail.usage) usage = tail.usage
    text += tail.piece
    if (text) this.liveRenderers.get(id)?.feed(text)
    setTextOut(text)
    setUsage(usage)
    return { text, usage }
  }

  private parseBlock(block: string): { piece: string; usage: Attempt['usage'] } {
    let data = ''
    for (const line of block.split('\n')) if (line.startsWith('data:')) data += line.slice(5).trim()
    if (!data || data === '[DONE]') return { piece: '', usage: null }
    try {
      const chunk = JSON.parse(data)
      const usage = chunk?.usage || null
      const delta = chunk?.choices?.[0]?.delta
      let piece = ''
      if (typeof delta?.content === 'string') piece = delta.content
      else if (Array.isArray(delta?.content)) {
        piece = delta.content.map((p: unknown) =>
          typeof p === 'string' ? p : (p && typeof p === 'object' && 'text' in p ? String((p as { text?: unknown }).text || '') : '')).join('')
      }
      return { piece, usage }
    } catch { return { piece: '', usage: null } }
  }

  private feedLive(id: string, text: string, started: number, shouldUpdate: (now: number) => boolean): void {
    this.liveRenderers.get(id)?.feed(text)
    const now = performance.now()
    if (shouldUpdate(now)) this.patchLive(id, { text, elapsedMs: Math.round(now - started) })
  }

  private finishAttempt(item: WorkItem, params: Settings, text: string, usage: Attempt['usage'], started: number): void {
    const svg = extractSvg(text) || ''
    const current = this.items.find((it) => it.id === item.id) || item
    const attempt: Attempt = {
      id: uid(), seq: current.attempts.length + 1, at: Date.now(),
      elapsedMs: Math.round(performance.now() - started),
      content: text, svg, model: params.model, params, usage,
    }
    this.patchItem(item.id, {
      status: 'ready', live: null,
      error: svg ? '' : t('响应中没有找到 <svg>...</svg>，原始文本见下方。', 'No <svg>...</svg> in the response; raw text below.'),
      attempts: [attempt, ...current.attempts],
    })
    if (svg) this.archiveAttempt(current, attempt)
  }

  private archiveAttempt(item: WorkItem, attempt: Attempt): void {
    const record: HistoryRecord = {
      recordType: 'attempt', id: attempt.id, at: attempt.at, name: item.name,
      seq: attempt.seq, thumb: item.thumb || '', file: item.file || null,
      prepared: item.prepared || null, inputMeta: this.inputMeta(item.prepared),
      svg: attempt.svg || '', content: attempt.content || '', model: attempt.model,
      params: attempt.params, usage: attempt.usage, elapsedMs: attempt.elapsedMs,
    }
    this.history = [record, ...this.history.filter((r) => r.id !== record.id)]
    void saveRecord(record)
    this.render()
  }

  private inputMeta(prepared: WorkItem['prepared']): string {
    if (!prepared) return ''
    return t(`输入 ${prepared.width}×${prepared.height}（原图 ${prepared.sourceWidth}×${prepared.sourceHeight}）`, `Input ${prepared.width}×${prepared.height} (source ${prepared.sourceWidth}×${prepared.sourceHeight})`)
  }

  private addToWorkspace(record: HistoryRecord): void {
    if (this.busy) return
    if (record.file) { this.addFiles([record.file]); this.notify.success(t('已添加到工作区', 'Added to workspace')); return }
    if (!record.prepared) return
    this.tab = 'work'
    this.items = [{
      id: uid(), name: record.name || 'image', size: 0,
      file: new File([], record.name || 'image'), createdAt: Date.now(),
      previewUrl: record.thumb || record.prepared.dataUrl, thumb: record.thumb || '',
      prepared: record.prepared, status: 'ready', error: '', attempts: [], live: null,
    }, ...this.items]
    this.notify.success(t('已添加到工作区', 'Added to workspace'))
    this.render()
  }

  private viewAttempt(itemName: string, attempt: Attempt, source?: WorkItem | HistoryRecord): void {
    const enriched: Attempt = source
      ? { ...attempt, thumb: source.thumb || '', prepared: source.prepared || null }
      : attempt
    this.detailModal.show(itemName, enriched)
  }

  private closeDetail(): void {
    this.detailModal.close()
  }

  private downloadSvg(name: string, attempt: Attempt): void {
    downloadText(svgFilename(name, attempt.seq), attempt.svg || attempt.content)
  }

  private async copyInline(svg: string): Promise<void> {
    if (!svg) return
    try { await copyText(svg); this.notify.success(t('已复制 SVG', 'SVG copied')) }
    catch (e) { this.notify.error(t('复制失败：', 'Copy failed: ') + errMsg(e)) }
  }
}

/** LocalAI add-on factory. Only this bridge touches sdk.React. */
export function createAddon(sdk: AddonSdk): Addon {
  defineTags()
  const React = sdk.React
  const Component = function AddonBridge({ page }: { page: string }) {
    const ref = React.useRef<HTMLDivElement>(null)
    React.useEffect(() => {
      if (page !== 'convert' || !ref.current) return undefined
      const app = new App(sdk, ref.current)
      app.mount()
      return () => app.dispose()
    }, [])
    return React.createElement('div', { ref })
  }
  return { Component, components: {}, chatActions: [], dispose() {} }
}
