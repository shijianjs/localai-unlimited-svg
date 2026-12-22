// LocalAI injects the SDK into the add-on ES module at runtime. There is no
// `import React` in the bundle: `sdk.React` and `sdk.ui` are the host's own
// React instance and component kit. See `core/http/react-ui/src/addons/sdk.js`
// and `hostComponents.jsx` in the LocalAI source tree.
//
// Maintained by this add-on (not published upstream): the host front-end is
// plain JS/JSX and ships no .d.ts. These declarations mirror SDK_VERSION = 2
// for the surface this page uses; re-check them if the host bumps the SDK or
// changes a component's props. See docs/addon.md.
import type * as React from 'react'

type Node = React.ReactNode

export interface Notify {
  info(message: string): void
  success(message: string): void
  warning(message: string): void
  error(message: string): void
}

export interface ButtonProps {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm'
  icon?: string
  busy?: boolean
  type?: 'button' | 'submit'
  disabled?: boolean
  onClick?: React.MouseEventHandler<HTMLButtonElement>
  title?: string
  testId?: string
  'aria-label'?: string
  children?: Node
}

export interface PageHeaderProps {
  title?: Node
  supporting?: Node
  actions?: Node
  className?: string
  titleId?: string
  crumbs?: Node
  titleAside?: Node
  description?: string
}

export interface SectionProps {
  title?: Node
  description?: Node
  actions?: Node
  testId?: string
  children?: Node
}

export interface FieldProps {
  label?: Node
  help?: Node
  unit?: Node
  error?: Node
  testId?: string
  children?: Node
}

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps {
  value?: string
  onChange?: (value: string) => void
  options?: SelectOption[]
  disabled?: boolean
  label?: string
  testId?: string
}

export interface TextInputProps {
  value?: string | number
  onChange?: (value: string) => void
  type?: 'text' | 'password' | 'number' | 'url' | 'search'
  placeholder?: string
  disabled?: boolean
  label?: string
  autoComplete?: string
  min?: number | string
  max?: number | string
  mono?: boolean
  testId?: string
}

export interface CalloutProps {
  tone?: 'info' | 'ok' | 'warn' | 'error'
  title?: Node
  actions?: Node
  role?: 'alert'
  testId?: string
  children?: Node
}

export interface StatusChipProps {
  tone?: 'ok' | 'warn' | 'error' | 'idle' | 'accent'
  title?: string | number
  testId?: string
  children?: Node
}

export interface EmptyStateProps {
  icon?: string
  title?: Node
  text?: Node
  role?: string
  children?: Node
}

export interface TabSwitchProps {
  tabs: Array<{ id: string; label: Node; icon?: string }>
  value: string
  onChange?: (id: string) => void
  label?: string
  idPrefix?: string
}

export interface ModalProps {
  onClose?: () => void
  maxWidth?: string
  ariaLabel?: string
  children?: Node
}

export interface CodeProps {
  testId?: string
  children?: Node
}

export interface ActionsProps {
  children?: Node
}

/** The host component kit injected as `sdk.ui` (SDK version 2). */
export interface HostUI {
  Button: React.ComponentType<ButtonProps>
  PageHeader: React.ComponentType<PageHeaderProps>
  Section: React.ComponentType<SectionProps>
  Field: React.ComponentType<FieldProps>
  Select: React.ComponentType<SelectProps>
  TextInput: React.ComponentType<TextInputProps>
  Callout: React.ComponentType<CalloutProps>
  StatusChip: React.ComponentType<StatusChipProps>
  EmptyState: React.ComponentType<EmptyStateProps>
  TabSwitch: React.ComponentType<TabSwitchProps>
  Modal: React.ComponentType<ModalProps>
  Code: React.ComponentType<CodeProps>
  Actions: React.ComponentType<ActionsProps>
  Text: React.ComponentType<{ muted?: boolean; children?: Node }>
  Stack: React.ComponentType<{ gap?: 'sm' | 'md' | 'lg'; children?: Node }>
  Badge: React.ComponentType<{ tone?: 'healthy' | 'warning' | 'error' | 'idle' | 'loading'; children?: Node }>
  Spinner: React.ComponentType<{ size?: 'sm' | 'md' | 'lg' }>
  Notice: React.ComponentType<{
    severity?: 'info' | 'warn' | 'error'
    title?: Node
    reason?: Node
    fixLabel?: string
    onFix?: () => void
    testId?: string
    children?: Node
  }>
  ExternalLink: React.ComponentType<{ href?: string; testId?: string; children?: Node }>
  [name: string]: React.ComponentType<any>
}

export interface AddonSdk {
  React: typeof React
  ui: HostUI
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
