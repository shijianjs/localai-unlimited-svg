// Shared domain types for the Image to SVG add-on UI.

export interface PreparedImage {
  dataUrl: string
  width: number
  height: number
  sourceWidth: number
  sourceHeight: number
}

export interface Usage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

export interface Settings {
  model: string
  temperature: number | ''
  top_p: number | ''
  top_k: number | ''
  max_tokens: number | ''
}

export type SettingKey = keyof Settings

export interface Attempt {
  id: string
  seq: number
  at: number
  elapsedMs: number
  content: string
  svg: string
  model: string
  params: Settings
  usage: Usage | null
  // Populated when a workspace attempt is opened for comparison.
  thumb?: string
  prepared?: PreparedImage | null
}

export interface HistoryRecord extends Attempt {
  recordType: 'attempt'
  name: string
  file: File | null
  prepared: PreparedImage | null
  inputMeta: string
}

export interface LiveState {
  text: string
  elapsedMs: number
}

export interface WorkItem {
  id: string
  name: string
  size: number
  file: File
  createdAt: number
  previewUrl: string
  thumb: string
  prepared: PreparedImage | null
  status: 'preparing' | 'ready' | 'generating' | 'error'
  error: string
  attempts: Attempt[]
  live: LiveState | null
}

export interface RendererApi {
  feed(text: string): void
}

export interface ViewContext {
  itemName: string
  attempt: Attempt
}
