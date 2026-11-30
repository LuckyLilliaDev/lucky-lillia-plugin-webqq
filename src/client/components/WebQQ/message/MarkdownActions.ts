import { createContext } from 'react'
import type { QQInline } from '../../../utils/qqMarkdown'
import type { RawMessage } from '../../../types/webqq'

export const MarkdownActionsContext = createContext<{
  unavailable: (value: QQInline, message?: RawMessage) => string | undefined
  command: (value: QQInline, message: RawMessage) => Promise<void>
  previewImage: (url: string) => void
  mention: (id: string, message: RawMessage) => void
  mentionName: (id: string) => string | undefined
} | null>(null)
