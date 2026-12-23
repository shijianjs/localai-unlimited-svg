// SVG text helpers. The model returns SVG as text inside a chat completion;
// the page turns it into an image locally. LocalAI's /v1/images/generations
// route is PNG-only on both the server and Studio, so it is not used here.

import { t } from '../shared/i18n'

const SVG_RE = /<svg\b[\s\S]*?<\/svg>/i

export function extractSvg(text: string | null | undefined): string | null {
  if (typeof text !== 'string' || !text) return null
  const match = SVG_RE.exec(text)
  return match ? match[0] : null
}

export function svgDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

export function svgFilename(sourceName: string, seq: number): string {
  const base = String(sourceName || 'image')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .slice(0, 80) || 'image'
  return `${base}-t${seq || 1}.svg`
}

export function downloadText(filename: string, text: string, mime = 'image/svg+xml;charset=utf-8'): void {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Give the browser one tick to start the download before revoking the URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function originalFilename(name: string): string {
  const base = String(name || 'image')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .slice(0, 120) || 'image'
  return base
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text)
    return
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  if (!ok) throw new Error(t('浏览器拒绝写入剪贴板', 'Browser denied clipboard write'))
}
