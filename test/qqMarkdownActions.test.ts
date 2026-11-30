import { describe, expect, it, vi } from 'vitest'
import { commandUnavailable, executeQQCommand } from '../src/client/utils/qqMarkdownActions'
import type { ChatSession, RawMessage } from '../src/client/types/webqq'
import type { QQInline } from '../src/client/utils/qqMarkdown'

const message = { chatType: 1, peerUin: 10001, peerUid: 'u_peer', msgId: 'original' } as RawMessage
const session = { chatType: 1, peerId: '10001' } as ChatSession
const command: QQInline = { kind: 'command', label: '查询', text: '/query', action: 'input', reference: true }
const target = () => ({ session, insertText: vi.fn(), reply: vi.fn(), sendText: vi.fn(async () => true) })

describe('QQ command actions', () => {
  it('fills text and quotes the source without sending', async () => {
    const t = target()
    await executeQQCommand(command, message, t)
    expect(t.insertText).toHaveBeenCalledWith('/query')
    expect(t.reply).toHaveBeenCalledWith(message)
    expect(t.sendText).not.toHaveBeenCalled()
  })
  it('only adds a quote when reference is true', async () => {
    const t = target()
    await executeQQCommand({ ...command, reference: false }, message, t)
    expect(t.reply).not.toHaveBeenCalled()
  })
  it('sends only command text, leaving the draft and existing quote untouched', async () => {
    const t = target()
    await executeQQCommand({ ...command, action: 'enter' }, message, t)
    expect(t.sendText).toHaveBeenCalledExactlyOnceWith('/query')
    expect(t.insertText).not.toHaveBeenCalled()
    expect(t.reply).not.toHaveBeenCalled()
  })
  it('reports failure so the user can retry', async () => {
    const t = target(); t.sendText.mockResolvedValue(false)
    await expect(executeQQCommand({ ...command, action: 'enter' }, message, t)).rejects.toThrow('发送失败')
  })
  it('rejects stale, forwarded, absent or mismatched chat context', async () => {
    for (const invalid of [null, { ...session, peerId: '20002' }, { ...session, chatType: 2 }]) {
      const t = { ...target(), session: invalid as ChatSession | null }
      await expect(executeQQCommand(command, message, t)).rejects.toThrow('所属会话')
      expect(t.sendText).not.toHaveBeenCalled(); expect(t.insertText).not.toHaveBeenCalled()
    }
    expect(commandUnavailable(command, undefined, session)).toContain('所属会话')
  })
  it('allows group input but follows the documented private-only enter action', () => {
    const group = { ...session, chatType: 2 } as ChatSession
    const source = { ...message, chatType: 2 } as RawMessage
    expect(commandUnavailable(command, source, group)).toBeUndefined()
    expect(commandUnavailable({ ...command, action: 'enter' }, source, group)).toContain('仅支持私聊')
  })
  it('rejects empty/oversized commands, counts Unicode codepoints, and accepts exact 100', () => {
    expect(commandUnavailable({ ...command, text: '  ' }, message, session)).toBe('无效指令')
    expect(commandUnavailable({ ...command, text: 'a'.repeat(101) }, message, session)).toContain('100')
    expect(commandUnavailable({ ...command, text: '😀'.repeat(100) }, message, session)).toBeUndefined()
  })
})
