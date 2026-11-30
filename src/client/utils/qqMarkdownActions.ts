import type { ChatSession, RawMessage } from '../types/webqq'
import type { QQInline } from './qqMarkdown'

export function messageInSession(message: RawMessage | undefined, session: ChatSession | null): boolean {
  if (!message || !session || message.chatType !== session.chatType) return false
  return String(message.peerUin || message.peerUid) === session.peerId
}

export function commandUnavailable(command: QQInline, message: RawMessage | undefined, session: ChatSession | null): string | undefined {
  if (command.kind !== 'command' || !command.text?.trim() || !['input', 'enter'].includes(command.action || '')) return '无效指令'
  if (Array.from(command.text).length > 100) return '指令超过 100 字符'
  if (!messageInSession(message, session)) return '请在消息所属会话中使用'
  if (command.action === 'enter' && session!.chatType !== 1) return '回车指令仅支持私聊'
}

export async function executeQQCommand(command: QQInline, message: RawMessage, target: {
  session: ChatSession | null
  insertText: (text: string) => void
  reply: (message: RawMessage) => void
  sendText: (text: string) => Promise<boolean>
}): Promise<void> {
  const unavailable = commandUnavailable(command, message, target.session)
  if (unavailable) throw new Error(unavailable)
  if (command.action === 'input') {
    target.insertText(command.text!)
    if (command.reference) target.reply(message)
  } else if (!await target.sendText(command.text!)) throw new Error('发送失败，请重试')
}
