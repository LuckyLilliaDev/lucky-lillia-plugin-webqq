import { describe, expect, it } from 'vitest'
import { resolveMessageSenderName } from '../src/client/utils/messageSenderName'

const self = { uid: 'self', uin: '10001', nick: '我的昵称' }
const message = { senderUid: 'self', senderUin: 10001, sendNickName: '', sendMemberName: '' }

describe('消息发送者昵称', () => {
  it('自己的私聊回显和历史消息缺少昵称时使用登录账号昵称', () => {
    expect(resolveMessageSenderName(message, self)).toBe('我的昵称')
    expect(resolveMessageSenderName({ ...message, senderUid: '' }, self)).toBe('我的昵称')
  })
  it('保留消息昵称和群名片优先级', () => {
    expect(resolveMessageSenderName({ ...message, sendNickName: '消息昵称' }, self)).toBe('消息昵称')
    expect(resolveMessageSenderName({ ...message, sendNickName: '消息昵称', sendMemberName: '群名片' }, self)).toBe('群名片')
  })
  it('其他发送者及切换账号后不使用原账号昵称', () => {
    expect(resolveMessageSenderName({ ...message, senderUid: 'other' }, self)).toBe('10001')
    expect(resolveMessageSenderName(message, { uid: 'other', uin: '20002', nick: '另一个账号' })).toBe('10001')
    expect(resolveMessageSenderName(message, { uid: null, uin: null, nick: '' })).toBe('10001')
  })
})
