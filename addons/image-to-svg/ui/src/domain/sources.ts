// Pure source-registration logic, mirroring scripts/apply_sources.py.
// The init page uses these through sdk.core.fetch('/api/library/sources').

export interface SourceInfo {
  id: string
  kind: string
  name?: string
  url?: string
  format?: string
  enabled?: boolean
  suspended?: boolean
  default?: boolean
}

export interface SourcePayload {
  kind: 'model' | 'backend' | 'addon'
  id: string
  name: string
  url: string
  format?: string
}

const SOURCES = {
  model: {
    gallery: ['unlimited-svg-models', 'Unlimited-SVG models', 'models/dist/gallery.yaml'],
    library: ['unlimited-svg-models-library', 'Unlimited-SVG model library', 'models/dist/library.yaml'],
  },
  backend: {
    gallery: ['unlimited-svg-backends', 'Unlimited-SVG backends', 'backends/dist/gallery.yaml'],
    library: ['unlimited-svg-backends-library', 'Unlimited-SVG backend library', 'backends/dist/library.yaml'],
  },
} as const

const FORMAT_HINTS = [
  'official-models', 'official-backends',
  'localai-cn-models-library', 'localai-cn-backends-library',
  'unlimited-svg-models-library', 'unlimited-svg-backends-library',
]

export function detectFormat(existing: SourceInfo[], requested: string): 'gallery' | 'library' {
  if (requested === 'gallery' || requested === 'library') return requested
  const map = new Map(existing.map((s) => [s.id, s]))
  return FORMAT_HINTS.some((id) => map.get(id)?.enabled) ? 'library' : 'gallery'
}

export function sourcePayload(kind: 'model' | 'backend', fmt: 'gallery' | 'library',
  base: string): SourcePayload {
  const [id, name, rel] = SOURCES[kind][fmt]
  return { kind, id, name, url: `${base.replace(/\/$/, '')}/${rel}`, format: fmt }
}

export function desiredSources(fmt: 'gallery' | 'library', base: string,
  withBackends: boolean): SourcePayload[] {
  return (withBackends ? (['model', 'backend'] as const) : (['model'] as const))
    .map((kind) => sourcePayload(kind, fmt, base))
}

export function staleSources(fmt: 'gallery' | 'library', base: string): SourcePayload[] {
  const other = fmt === 'gallery' ? 'library' : 'gallery'
  return [
    sourcePayload('model', other, base),
    sourcePayload('backend', other, base),
  ]
}
