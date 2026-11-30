import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { parseArkCard } from '../src/client/utils/arkCard'
import { ArkElement } from '../src/client/components/WebQQ/message/ArkElement'

const rich = (text: string) => ({ contents: [{ type: 1, text_content: { text } }] })
// Same field structure as the captured com.tencent.forum card; identities and URLs are synthetic.
const forum = {
  app: 'com.tencent.forum', desc: '频道帖子', prompt: '[频道帖子]测试帖子', view: 'rank',
  meta: { detail: {
    channel_info: { guild_name: '测试频道', channel_name: '帖子广场', guild_icon: 'https://example.com/icon.png', str_guild_id: '123' },
    feed: { title: rich('测试帖子'), contents: rich('测试帖子'), sub_title: {},
      videos: [{ cover: { pic_url: 'https://example.com/cover.jpg', width: 918, height: 720 } }],
      view_count: 97743, prefer_count: 1479, comment_count: 35 },
    poster: { nick: '测试作者' }, jump_url: 'https://pd.qq.com/qqweb/qunpro/share?contentID=fixture',
  } },
}
const render = (data: unknown) => renderToStaticMarkup(React.createElement(ArkElement, { content: JSON.stringify(data) }))

describe('Ark card parsing and rendering', () => {
  it('renders the captured channel-post structure with nested title, video cover and channel source', () => {
    expect(parseArkCard(JSON.stringify(forum))).toMatchObject({
      kind: 'forum', title: '测试帖子', description: '', author: '测试作者', source: '测试频道 · 帖子广场',
      cover: 'https://example.com/cover.jpg', video: true, url: forum.meta.detail.jump_url,
    })
    const html = render(forum)
    for (const value of ['测试帖子', '测试频道', '帖子广场', '测试作者', '9.8万', '1479', '35', 'cover.jpg']) expect(html).toContain(value)
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).not.toContain('[卡片消息]')
  })
  it('supports non-video channel posts and missing optional fields', () => {
    const data = { ...forum, meta: { detail: { feed: { title: rich('图文帖子'), contents: rich('正文'), images: [{ pic_url: '//example.com/image.png' }] } } } }
    expect(parseArkCard(JSON.stringify(data))).toMatchObject({ title: '图文帖子', description: '正文', cover: 'https://example.com/image.png', video: false })
    expect(render(data)).not.toContain('<a ')
  })
  it.each([
    ['com.tencent.structmsg', 'news', { title: '网页标题', desc: '简介', preview: 'example.com/cover.png', tag: '新闻', jumpUrl: 'https://example.com/page' }, 'link'],
    ['com.tencent.miniapp_01', 'detail_1', { title: '小程序标题', desc: '简介', preview: '//example.com/cover.png', qqdocurl: 'https://example.com/app' }, 'miniapp'],
    ['com.tencent.music', 'music', { title: '歌曲', desc: '歌手', preview: 'https://example.com/cover.png', jumpUrl: 'https://example.com/song' }, 'music'],
    ['com.tencent.contact', 'contact', { nickname: '联系人', avatar: 'https://example.com/cover.png' }, 'contact'],
  ])('extracts common display fields for %s', (app, key, detail, kind) => {
    const parsed = parseArkCard(JSON.stringify({ app, meta: { [key]: detail } }))!
    expect(parsed.kind).toBe(kind)
    expect(parsed.cover).toBe('https://example.com/cover.png')
    expect(parsed.title).toBe(detail.title || detail.nickname)
    expect(render({ app, meta: { [key]: detail } })).not.toContain('[卡片消息]')
  })
  it('retains readable unknown card metadata and ignores config secrets', () => {
    const data = { app: 'unknown', config: { title: 'secret', token: 'secret-token' }, prompt: '提示', meta: { custom: { title: '自定义卡片', summary: '摘要', items: [{ text: '第一段' }, { text: '第二段' }] } } }
    expect(parseArkCard(JSON.stringify(data))).toMatchObject({ kind: 'generic', title: '自定义卡片', description: '摘要', lines: ['第一段', '第二段'] })
    expect(render(data)).not.toContain('secret')
    expect(render({ app: 'unknown', prompt: '仅有提示' })).toContain('仅有提示')
  })
  it('escapes card text and filters unsafe links and image URLs', () => {
    const data = { meta: { detail: { title: '<img src=x onerror=alert(1)>', jumpUrl: 'javascript:alert(1)', preview: 'data:image/svg+xml,test' } } }
    const html = render(data)
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<a ')
    expect(parseArkCard(JSON.stringify(data))?.url).toBeUndefined()
  })
  it('handles malformed, oversized and deeply nested data without crashing', () => {
    expect(parseArkCard('{')).toBeNull()
    expect(parseArkCard('[]')).toBeNull()
    expect(parseArkCard('x'.repeat(256 * 1024 + 1))).toBeNull()
    let meta: unknown = { title: 'deep' }
    for (let i = 0; i < 100; i++) meta = { child: meta }
    expect(parseArkCard(JSON.stringify({ meta, prompt: '外层摘要' }))?.title).toBe('外层摘要')
  })
  it('allows new app adapters and falls back if an adapter fails', () => {
    expect(parseArkCard('{}', [() => ({ kind: 'generic', label: '扩展', title: '已适配' })])?.title).toBe('已适配')
    expect(parseArkCard('{"prompt":"保留摘要"}', [() => { throw new Error('bad adapter') }])?.title).toBe('保留摘要')
  })
})
