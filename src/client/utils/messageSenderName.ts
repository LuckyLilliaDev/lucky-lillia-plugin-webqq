import type { RawMessage } from '../types/webqq'

type Sender = Pick<RawMessage, 'senderUid' | 'senderUin' | 'sendMemberName' | 'sendNickName'>

export function resolveMessageSenderName(message: Sender, self: { uid: string | null, uin: string | null, nick: string }): string {
  const isSelf = message.senderUid
    ? !!self.uid && message.senderUid === self.uid
    : !!self.uin && String(message.senderUin) === self.uin
  return message.sendMemberName || message.sendNickName || (isSelf ? self.nick : '') || String(message.senderUin)
}
