// Bilingual UI strings and regional URL selection.
//
// The add-on is a retained-mode page: strings are baked into nodes once at
// construction, so switching the language persists the choice and reloads the
// page. History lives in IndexedDB and survives the reload.
//
// Language and edition (cn / intl) are independent: both default to the
// browser language (zh -> cn, en -> intl) but can be overridden separately.
// The Setup tab has a checkbox to pick the edition; it persists in localStorage
// and updates the page in place (no reload).

export type Lang = 'zh' | 'en'
export type Region = 'cn' | 'intl'

const LANG_KEY = 'unlimited-svg-lang'
const REGION_KEY = 'unlimited-svg-region'
const RAW_UPSTREAM = 'https://raw.githubusercontent.com/shijianjs/localai-unlimited-svg/main'
const PROXY_PREFIX = 'https://gh-proxy.com/'
export const REPO_URL = 'https://github.com/shijianjs/localai-unlimited-svg'
export const RELEASE_URL = `${REPO_URL}/releases/latest`

let current: Lang = detectLang()
let currentRegion: Region = detectRegion()

function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY)
    if (saved === 'zh' || saved === 'en') return saved
  } catch { /* private mode */ }
  return (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function detectRegion(): Region {
  try {
    const saved = localStorage.getItem(REGION_KEY)
    if (saved === 'cn' || saved === 'intl') return saved
  } catch { /* private mode */ }
  return current === 'zh' ? 'cn' : 'intl'
}

export function lang(): Lang { return current }

export function region(): Region { return currentRegion }

export function t(zh: string, en: string): string {
  return current === 'zh' ? zh : en
}

/** Persist the language and reload so every retained node is rebuilt in it. */
export function switchLang(next: Lang): void {
  current = next
  try { localStorage.setItem(LANG_KEY, next) } catch { /* private mode */ }
  location.reload()
}

/** Persist the edition; the Setup view updates its own nodes in place. */
export function switchRegion(next: Region): void {
  currentRegion = next
  try { localStorage.setItem(REGION_KEY, next) } catch { /* private mode */ }
}

/** Base URL for the generated YAML indexes of the selected edition. */
export function sourceBase(reg: Region = currentRegion): string {
  return reg === 'cn' ? PROXY_PREFIX + RAW_UPSTREAM : RAW_UPSTREAM
}

/** URL of the digest-pinned add-on library index for the selected edition. */
export function addonIndexUrl(reg: Region = currentRegion): string {
  const path = `${RELEASE_URL}/download/addons-index-${reg}.yaml`
  return reg === 'cn' ? PROXY_PREFIX + path : path
}

/** URL of the prebuilt add-on zip (for the "download binary" button). */
export function addonZipUrl(): string {
  return `${RELEASE_URL}/download/image-to-svg-0.1.1-linux-amd64.zip`
}
