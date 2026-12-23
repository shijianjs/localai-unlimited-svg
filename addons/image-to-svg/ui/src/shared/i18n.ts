// Bilingual UI strings and regional URL selection.
//
// The add-on is a retained-mode page: strings are baked into nodes once at
// construction, so switching the language persists the choice and reloads the
// page. History lives in IndexedDB and survives the reload.
//
// Chinese (zh) defaults to mainland-China-reachable addresses: gh-proxy for
// GitHub YAML, the NJU ghcr mirror for backend images, ModelScope for models.
// English (en) uses the canonical upstream addresses.

export type Lang = 'zh' | 'en'

const LANG_KEY = 'unlimited-svg-lang'
const RAW_UPSTREAM = 'https://raw.githubusercontent.com/shijianjs/localai-unlimited-svg/main'
const PROXY_PREFIX = 'https://gh-proxy.com/'
export const REPO_URL = 'https://github.com/shijianjs/localai-unlimited-svg'
export const RELEASE_URL = `${REPO_URL}/releases/latest`

let current: Lang = detect()

function detect(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY)
    if (saved === 'zh' || saved === 'en') return saved
  } catch { /* private mode */ }
  return (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export function lang(): Lang { return current }

export function t(zh: string, en: string): string {
  return current === 'zh' ? zh : en
}

/** Persist the language and reload so every retained node is rebuilt in it. */
export function switchLang(next: Lang): void {
  current = next
  try { localStorage.setItem(LANG_KEY, next) } catch { /* private mode */ }
  location.reload()
}

/** Base URL for the generated model/backend YAML indexes. */
export function sourceBase(): string {
  return current === 'zh' ? PROXY_PREFIX + RAW_UPSTREAM : RAW_UPSTREAM
}

/** URL of the digest-pinned add-on library index. */
export function addonIndexUrl(): string {
  return current === 'zh'
    ? PROXY_PREFIX + `${RELEASE_URL}/download/addons-index.yaml`
    : `${RELEASE_URL}/download/addons-index.yaml`
}

/** URL of the prebuilt add-on zip (for the "download binary" button). */
export function addonZipUrl(): string {
  return `${RELEASE_URL}/download/image-to-svg-0.1.0-linux-amd64.zip`
}
