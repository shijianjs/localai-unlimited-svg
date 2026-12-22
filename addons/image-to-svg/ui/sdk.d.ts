// LocalAI injects the SDK into the add-on ES module at runtime. There is no
// `import React` in the bundle: `sdk.React` is the host's React instance.
import type * as React from 'react'

export interface Notify {
  info(message: string): void
  success(message: string): void
  warning(message: string): void
  error(message: string): void
}

export interface AddonSdk {
  React: typeof React
  core: {
    fetch: typeof fetch
  }
  notify?: Notify
}

export type Addon = {
  Component: React.ComponentType<{ page: string }>
  components: Record<string, unknown>
  chatActions: unknown[]
  dispose(): void
}
