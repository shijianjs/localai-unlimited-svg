// Setup tab: one-click registration of the Unlimited-SVG model and backend
// registries into the running LocalAI, plus the add-on library index URL.
// Retained mode: all nodes are built once; named setters update status/log.

import { el, icon, setText, setClass } from '../shared/dom'
import { t, lang, region, switchRegion, sourceBase, addonIndexUrl, RELEASE_URL } from '../shared/i18n'
import type { Region } from '../shared/i18n'
import type { SourceInfo } from '../domain/sources'

export interface ApplyArgs {
  base: string
  edition: Region
}

export interface SetupHost {
  listSources(): Promise<SourceInfo[]>
  applySources(args: ApplyArgs): Promise<string[]>
}

export class SetupView {
  readonly root: HTMLElement
  private readonly regionCheck: HTMLInputElement
  private readonly regionNote: HTMLElement
  private readonly statusList: HTMLElement
  private readonly log: HTMLElement
  private readonly applyBtn: HTMLButtonElement
  private readonly refreshBtn: HTMLButtonElement
  private readonly addonIndexLink: HTMLAnchorElement
  private readonly host: SetupHost
  private busy = false
  private lines: string[] = []

  constructor(host: SetupHost) {
    this.host = host
    this.regionCheck = el('input', { type: 'checkbox', class: 'ish-region-check',
      checked: region() === 'cn',
      onChange: () => {
        switchRegion(this.regionCheck.checked ? 'cn' : 'intl')
        this.syncRegion()
        void this.refresh()
      } })
    this.regionNote = el('p', { class: 'ish-muted' })
    this.statusList = el('div', { class: 'ish-setup-list' })
    this.log = el('pre', { class: 'ish-setup-log' })
    this.applyBtn = el('button', { type: 'button', class: 'ish-btn ish-btn--primary',
      title: t('注册所选版本的模型与推理引擎源', 'Register model and backend sources for the selected edition'),
      onClick: () => { void this.apply() } },
      icon('lucide:rocket'), t('一键初始化', 'Initialize now'))
    this.refreshBtn = el('button', { type: 'button', class: 'ish-btn',
      title: t('重新读取当前注册表源', 'Reload current library sources'),
      onClick: () => { void this.refresh() } },
      icon('lucide:refresh-cw'), t('刷新状态', 'Refresh status'))

    this.addonIndexLink = el('a', { class: 'ish-link', href: addonIndexUrl(),
      target: '_blank', rel: 'noreferrer' },
      icon('lucide:link'), t('插件注册表 URL', 'Add-on registry URL'))
    const links = el('div', { class: 'ish-setup-links' },
      this.addonIndexLink,
      el('a', { class: 'ish-link', href: RELEASE_URL, target: '_blank', rel: 'noreferrer' },
        icon('lucide:package'), t('GitHub Release', 'GitHub Release')))

    this.root = el('ish-setup', { class: 'ish-setup' },
      el('div', { class: 'ish-section__head' },
        el('h2', { class: 'ish-section__title' },
          t('初始化注册表', 'Initialize registries')),
        el('span', { class: 'ish-chip' }, t('一次性设置', 'One-time setup'))),
      el('p', { class: 'ish-muted' },
        t('插件本身已装好；要把 Unlimited-SVG 的推理引擎和模型接入 LocalAI，需要把两份索引注册为 library source。点一次即可，然后重启 LocalAI。',
          'The add-on is installed. To connect the Unlimited-SVG engine and models to LocalAI, register the two indexes as library sources. Click once, then restart LocalAI.')),
      el('label', { class: 'ish-region-toggle', title: t('勾选后使用国内版索引与镜像，取消则使用 GitHub / Hugging Face / ghcr 原址',
        'Check for China mirrors and localized indexes, uncheck for GitHub / Hugging Face / ghcr upstream') },
        this.regionCheck,
        t('使用国内版源（ModelScope / 南大 ghcr / gh-proxy）',
          'Use China mirror sources (ModelScope / NJU ghcr / gh-proxy)')),
      this.regionNote,
      el('div', { class: 'ish-actions' }, this.applyBtn, this.refreshBtn),
      this.statusList,
      el('div', { class: 'ish-setup-log-wrap' }, this.log),
      links)
  }

  /** Keep the edition-dependent link in sync with the checkbox. */
  private syncRegion(): void {
    this.addonIndexLink.setAttribute('href', addonIndexUrl())
  }

  /** Reload source status once the tab is shown or a change completes. */
  async refresh(): Promise<void> {
    this.setLog(t('正在读取 /api/library/sources …', 'Reading /api/library/sources …'))
    try {
      const sources = await this.host.listSources()
      this.renderSources(sources)
      this.pushLog(t(`已读取 ${sources.length} 个 library source`, `Loaded ${sources.length} library sources`))
    } catch (e) {
      this.pushLog(t('读取失败：', 'Failed to read: ') + errMsg(e))
    }
  }

  /** Register the model and backend indexes and show the resulting log. */
  async apply(): Promise<void> {
    if (this.busy) return
    this.busy = true
    this.applyBtn.disabled = true
    this.lines = []
    this.setLog(t('正在注册 Unlimited-SVG 源 …', 'Registering Unlimited-SVG sources …'))
    try {
      const steps = await this.host.applySources({ base: sourceBase(), edition: region() })
      this.lines.push(...steps)
      this.pushLog(t('完成。重启 LocalAI 后，模型与后端列表才会出现新增条目。',
        'Done. Restart LocalAI for the new models and backends to appear.'))
      await this.refresh()
    } catch (e) {
      this.pushLog(t('失败：', 'Error: ') + errMsg(e))
    } finally {
      this.busy = false
      this.applyBtn.disabled = false
    }
  }

  private renderSources(sources: SourceInfo[]): void {
    const ours = sources.filter((s) => s.id.startsWith('unlimited-svg'))
    const reg = region()
    const base = sourceBase(reg)
    setText(this.regionNote, lang() === 'zh'
      ? (reg === 'cn'
        ? `已选国内版：索引经 gh-proxy 拉取，模型走 ModelScope，引擎镜像走南大 ghcr 镜像。源地址前缀 ${base}`
        : `已选国外版：索引直连 GitHub，模型走 Hugging Face，引擎镜像走 ghcr.io。源地址前缀 ${base}`)
      : (reg === 'cn'
        ? `Edition: China mirror — indexes via gh-proxy, models from ModelScope, engine images from the NJU ghcr mirror. Source prefix ${base}`
        : `Edition: Global — indexes from raw.githubusercontent.com, models from Hugging Face, engine images from ghcr.io. Source prefix ${base}`))
    this.statusList.replaceChildren()
    if (!ours.length) {
      this.statusList.append(el('div', { class: 'ish-empty ish-empty--inline' },
        icon('lucide:info'), t('尚未注册 Unlimited-SVG 源，点「一键初始化」添加。',
          'No Unlimited-SVG sources yet. Click "Initialize now" to add them.')))
      return
    }
    for (const s of ours) {
      const state = s.enabled && !s.suspended ? 'ish-chip--ok' : ''
      const label = s.enabled && !s.suspended ? t('已启用', 'enabled') : t('已停用', 'disabled')
      this.statusList.append(el('div', { class: 'ish-setup-row' },
        el('span', { class: 'ish-chip ' + state }, label),
        el('span', { class: 'ish-setup-row__kind' }, s.kind),
        el('code', { class: 'ish-setup-row__id' }, s.id),
        el('span', { class: 'ish-setup-row__url', title: s.url || '' }, s.url || '')))
    }
  }

  private pushLog(line: string): void {
    this.lines.push(line)
    this.setLog(this.lines.join('\n'))
  }

  private setLog(text: string): void {
    setText(this.log, text)
    setClass(this.log, 'ish-hidden', !text)
  }
}

function errMsg(e: unknown): string {
  return e && typeof e === 'object' && 'message' in e ? String((e as Error).message) : String(e)
}
