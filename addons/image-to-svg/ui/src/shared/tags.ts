// Semantic custom-element tags for the Image to SVG page.
//
// The point is a clean, readable DevTools tree: each business region is one
// <ish-*> tag instead of an anonymous <div class="...">. Registration is the
// same defineIfMissing guard used by ktjs-dom-kit: check customElements.get,
// define only once, so repeated module imports are harmless.
//
// These tags are light-DOM semantic containers: the whole page still lives in
// one shadow root (attached by <ish-app>) and adopts its stylesheets there, so
// --dk-* theme tokens inherit in and no host CSS leaks in. Display and layout
// still come from each node's semantic .ish-* class.

export const TAGS = [
  'ish-app',
  'ish-header',
  'ish-settings',
  'ish-tabs',
  'ish-toolbar',
  'ish-workspace',
  'ish-grid',
  'ish-card',
  'ish-attempt',
  'ish-live-card',
  'ish-history',
  'ish-history-card',
  'ish-detail',
  'ish-replay',
  'ish-setup',
] as const

export type TagName = (typeof TAGS)[number]

/** Define one tag once; a second call is a no-op (ktjs-dom-kit defineIfMissing). */
export function defineIfMissing(name: TagName): void {
  if (customElements.get(name)) return
  customElements.define(name, class extends HTMLElement {})
}

/** Register every semantic tag of this add-on. Safe to call more than once. */
export function defineTags(): void {
  for (const name of TAGS) defineIfMissing(name)
}

declare global {
  interface HTMLElementTagNameMap {
    'ish-app': HTMLElement
    'ish-header': HTMLElement
    'ish-settings': HTMLElement
    'ish-tabs': HTMLElement
    'ish-toolbar': HTMLElement
    'ish-workspace': HTMLElement
    'ish-grid': HTMLElement
    'ish-card': HTMLElement
    'ish-attempt': HTMLElement
    'ish-live-card': HTMLElement
    'ish-history': HTMLElement
    'ish-history-card': HTMLElement
    'ish-detail': HTMLElement
    'ish-replay': HTMLElement
    'ish-setup': HTMLElement
  }
}
