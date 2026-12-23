import { t } from '../shared/i18n'
// Generation settings bar: model picker + four sampling parameters.
// Retained-mode component: every control is built once and held in fields;
// named setters only update the affected node.

import { el, icon, infoTip, setText } from '../shared/dom'
import type { Settings, SettingKey } from '../types'

const PARAM_TIPS: Record<string, string> = {
  temperature: t('采样温度。官方 recipe 用 0（贪心解码，最稳定），调高会得到不同的试验结果；top_p / top_k 在 temperature=0 时基本不起作用。', 'Sampling temperature. The official recipe uses 0 (greedy decoding, most stable); higher values give different trials; top_p / top_k have little effect at temperature=0.'),
  top_p: t('核采样阈值（0–1）。temperature=0 时不起作用。', 'Nucleus sampling threshold (0–1). No effect at temperature=0.'),
  top_k: t('每步保留的候选 token 数。temperature=0 时不起作用。', 'Candidate tokens kept per step. No effect at temperature=0.'),
  max_tokens: t('单次最多生成的 token 数。复杂 SVG 可能需要 3000 以上，太小会截断。', 'Maximum tokens per generation. Complex SVGs may need 3000+; too small truncates output.'),
}

const PARAMS: Array<{ key: SettingKey; label: string; min: string; max?: string }> = [
  { key: 'temperature', label: 'temperature', min: '0', max: '2' },
  { key: 'top_p', label: 'top_p', min: '0', max: '1' },
  { key: 'top_k', label: 'top_k', min: '0' },
  { key: 'max_tokens', label: 'max_tokens', min: '1' },
]

export interface SettingsHost {
  onChange(key: SettingKey, value: number | ''): void
  onRefresh(): void
}

/** Holds the model select, refresh button and four parameter inputs. */
export class SettingsBar {
  readonly root: HTMLElement
  private readonly modelSelect: HTMLSelectElement
  private readonly refreshBtn: HTMLButtonElement
  private readonly refreshLabel: HTMLElement
  private readonly inputs = new Map<SettingKey, HTMLInputElement>()
  private readonly host: SettingsHost

  constructor(host: SettingsHost) {
    this.host = host
    this.modelSelect = el('select', {
      class: 'ish-select',
      'data-testid': 'svgwb-model-select',
      onChange: () => this.host.onChange('model', this.modelSelect.value as never),
    })
    this.refreshLabel = el('span', {}, t('刷新', 'Refresh'))
    this.refreshBtn = el('button', {
      type: 'button', class: 'ish-btn ish-btn--sm', title: t('重新读取可用模型列表', 'Reload available models'),
      onClick: () => this.host.onRefresh(),
    }, icon('lucide:refresh-cw'), this.refreshLabel)

    const modelRow = el('div', { class: 'ish-settings__model-row' }, this.modelSelect, this.refreshBtn)
    const modelField = this.makeField(t('模型', 'Model'), modelRow, 'svgwb-model-field')

    const fields = PARAMS.map((p) => this.makeParam(p))
    this.root = el('ish-settings', { class: 'ish-section' },
      el('div', { class: 'ish-section__head' },
        el('h2', { class: 'ish-section__title' }, t('生成参数', 'Generation parameters')),
        infoTip(t('模型与采样参数，作用于每一次生成。temperature 默认 0.5，官方 recipe 用 0（贪心解码最稳定），调高可得到不同的试验结果。', 'Model and sampling parameters applied to every generation. temperature defaults to 0.5; the official recipe uses 0 (greedy decoding, most stable).')),
      ),
      el('div', { class: 'ish-settings__row' }, modelField, ...fields),
    )
  }

  /** Update the model option list and current selection. */
  setModels(ids: string[], current: string): void {
    const options = ids.length ? ids : ['unlimited-svg-q5_k_m']
    if (current && !options.includes(current)) options.unshift(current)
    const wanted = options.join('\0')
    if (this.modelSelect.dataset.sig !== wanted) {
      this.modelSelect.dataset.sig = wanted
      this.modelSelect.replaceChildren(...options.map((id) =>
        el('option', { value: id }, id)))
    }
    if (this.modelSelect.value !== current) this.modelSelect.value = current
  }

  /** Update the four parameter inputs from settings. */
  setSettings(settings: Settings): void {
    for (const [key, input] of this.inputs) {
      const value = String(settings[key])
      if (input.value !== value) input.value = value
    }
  }

  /** Disable every control while a generation is running. */
  setBusy(busy: boolean): void {
    this.modelSelect.disabled = busy
    this.refreshBtn.disabled = busy
    for (const input of this.inputs.values()) input.disabled = busy
  }

  /** Toggle the refresh button label while loading models. */
  setLoadingModels(loading: boolean): void {
    this.refreshBtn.disabled = loading
    setText(this.refreshLabel, loading ? t('读取中…', 'Loading…') : t('刷新', 'Refresh'))
  }

  private makeParam(p: { key: SettingKey; label: string; min: string; max?: string }): HTMLElement {
    const input = el('input', {
      class: 'ish-input', type: 'number',
      min: p.min, max: p.max,
      'data-testid': `svgwb-param-input-${p.key}`,
      onChange: () => {
        const raw = input.value
        this.host.onChange(p.key, raw === '' ? '' : Number(raw))
      },
    })
    this.inputs.set(p.key, input)
    const label = el('span', { class: 'ish-param-label' }, p.label, infoTip(PARAM_TIPS[p.key]))
    return this.makeField(label, input, `svgwb-param-${p.key}`)
  }

  private makeField(label: string | Node, control: Node, testId: string): HTMLElement {
    return el('div', { class: 'ish-field', 'data-testid': testId },
      el('label', { class: 'ish-field__label' }, label), control)
  }
}
