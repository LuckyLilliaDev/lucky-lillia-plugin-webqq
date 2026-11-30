import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MarkdownElement } from '../src/client/components/WebQQ/message/MarkdownElement'
import { hasValidContent } from '../src/client/utils/messageContent'
import { parseQQCard, parseQQMarkdown, plainText, qqImage, safeWebUrl } from '../src/client/utils/qqMarkdown'
import type { MessageElement } from '../src/client/types/webqq'

// Synthetic fixtures, not a capture of the user's truncated flash-transfer message.
const url = (card: unknown) => 'mqqapi://markdown/node?nodeType=richui&json=' + encodeURIComponent(JSON.stringify(card))
const markdown = (card: unknown, label = '闪传') => '[' + label + '](' + url(card) + ')'
const card = (title = '测试文件.zip') => ({ busId: 'FlashTransfer', attributes: { attributes: [
  { viewId: 'file', schema: 'mqqapi://file/open?fileset_id=fixture&scene_type=2', attributes: [
    { viewId: 'title', text: title }, { viewId: 'subtitle', text: '共 2 个文件' },
  ] },
] } })
const render = (content: string) => renderToStaticMarkup(React.createElement(MarkdownElement, { content }))

describe('QQ Markdown rendering', () => {
  it('renders public Markdown syntax, including QQ underline-bold', () => {
    const html = render('# 标题\n\n## 副标题\n\n**粗体** __下划线粗体__ _斜体_ ~~删除~~\n下一行\n\n> 引用\n\n---\n\n1. 有序\n    - 嵌套\n\n[链接](https://example.com) <https://example.com/a>')
    for (const tag of ['h1', 'h2', 'strong', 'em', 's', 'br', 'blockquote', 'hr', 'ol', 'ul', 'li', 'a']) expect(html).toMatch(new RegExp('<' + tag + '(?: |>)'))
    expect(html).toContain('underline">下划线粗体')
    expect(html).toContain('rel="noopener noreferrer"')
  })

  it('preserves code, escaped syntax, references, balanced URL parentheses and tables', () => {
    const code = String.fromCharCode(96)
    const html = render(code + '<qqbot-at-everyone />' + code + '\n\n' + code.repeat(3) + 'js\n**literal**\n' + code.repeat(3) + '\n\n\\*literal\\* [ref][x]\n\n[x]: https://example.com/a_(b)\n\n| A | B |\n| --- | --- |\n| 1 | 2 |')
    expect(html).toContain('&lt;qqbot-at-everyone /&gt;')
    expect(html).toContain('**literal**')
    expect(html).toContain('*literal*')
    expect(html).toContain('https://example.com/a_(b)')
    expect(html).toContain('<table')
    expect(html).toContain('<pre')
    expect(render('\\<qqbot-at-everyone />')).not.toContain('@全体成员')
  })

  it('supports QQ dimensions and keeps images within the bubble', () => {
    expect(qqImage('img#208px #320px', 'https://example.com/a.png')).toMatchObject({ alt: 'img', width: 208, height: 320 })
    expect(render('![图片 #640px #320px](https://example.com/a.png)')).toContain('width="320" height="160"')
    expect(render('![内部素材](qqbot-media://resource)')).toContain('[图片：内部素材]')
    expect(qqImage('img #0px #99999px', 'https://example.com/a.png').width).toBeUndefined()
  })

  it('recognizes official tags without activating commands or guessing identities', () => {
    const content = '<qqbot-at-user id="member_openid" /> <qqbot-at-everyone /> <@123> <#456> <emoji:14> <qqbot-cmd-input text="%2Fhello%20world" show="%E6%9F%A5%E8%AF%A2" reference="true" /> <qqbot-cmd-enter text="%2Fhelp" />'
    const nodes = parseQQMarkdown(content)
    const html = render(content)
    for (const label of ['@member_openid', '@全体成员', '@123', '#456', '[表情 14]', '查询', '/help']) expect(html).toContain(label)
    expect(JSON.stringify(nodes)).toContain('"reference":true')
    expect(JSON.stringify(nodes)).toContain('"text":"/hello world"')
    expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(2)
    expect(html).toContain('src="/face/14.png"')
    expect(render('<qqbot-cmd-input text="%ZZ" />')).toContain('%ZZ')
  })

  it('renders flash cards mixed with text, formatting and other cards', () => {
    const content = '前面 **加粗** ' + markdown(card()) + '\n\n' + markdown(card('第二个.zip')) + ' 后面'
    expect(hasValidContent({ elementType: 14, markdownElement: { content } } as MessageElement)).toBe(true)
    expect(parseQQCard(url(card()), '闪传')).toMatchObject({ kind: 'flash', title: '测试文件.zip', description: '共 2 个文件', fileSetId: 'fixture', sceneType: '2' })
    const html = render(content)
    for (const value of ['前面', '加粗', '测试文件.zip', '第二个.zip', '共 2 个文件', '后面']) expect(html).toContain(value)
    expect(html).not.toContain('mqqapi:')
    expect(html).not.toContain('%7B')
  })

  it('does not double-decode percent signs, plus signs, parentheses or Unicode', () => {
    expect(parseQQCard(url(card('中文(100%25)+资料.zip')), '闪传')?.title).toBe('中文(100%25)+资料.zip')
    expect(render(markdown(card('中文(100%25)+资料.zip')))).toContain('中文(100%25)+资料.zip')
  })

  it('falls back to text for unknown businesses and accepts additional adapters', () => {
    const data = { busId: 'OtherCard', attributes: { attributes: [{ viewId: 'heading', text: '活动标题' }, { attributes: [{ text: '活动详情' }] }] } }
    expect(parseQQCard(url(data), '活动')).toMatchObject({ kind: 'generic', title: '活动标题', lines: ['活动详情'] })
    expect(render(markdown(data, '活动'))).toContain('活动详情')
    expect(parseQQCard(url(data), '活动', [() => ({ kind: 'generic', label: '自定义', title: '适配器' })])?.title).toBe('适配器')
    expect(parseQQCard(url(data), '活动', [() => { throw new Error('bad adapter') }])?.title).toBe('活动标题')
  })

  it.each(['[闪传](mqqapi://markdown/node?nodeType=richui&json=%7B)', markdown({ busId: 'FlashTransfer', attributes: { attributes: {} } }), '[未知](mqqapi://other/action?a=1)', '[未知](mqqapi://markdown/node?nodeType=unknown&json=%7B%7D)'])('keeps malformed or unsupported cards readable: %s', content => {
    const html = render(content)
    expect(html).toMatch(/闪传|未知/)
    expect(html).not.toContain('href="mqqapi:')
    expect(html).not.toContain('%7B')
  })

  it('escapes HTML and blocks unsafe URLs', () => {
    expect(render('<script>alert(1)</script>')).toContain('&lt;script&gt;')
    const html = render(markdown(card('<img src=x onerror=alert(1)>')))
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('<img')
    for (const target of ['javascript:alert(1)', 'data:text/html,test', 'file:///C:/secret', '//example.com', 'https://user:pass@example.com', 'https://example.com/\nfoo']) expect(safeWebUrl(target)).toBeUndefined()
    expect(render('[bad](javascript:alert%281%29) ![bad](data:image/svg+xml,test)')).not.toMatch(/(?:href|src)="(?:javascript|data):/)
    expect(render('[bad](jav&#x61;script:alert%281%29)')).not.toContain('href=')
  })

  it('bounds oversized and deeply nested inputs while retaining text', () => {
    const huge = '**' + 'a'.repeat(128 * 1024) + '**'
    expect(parseQQMarkdown(huge)).toEqual([{ type: 'text', text: huge }])
    expect(plainText(parseQQMarkdown('> '.repeat(100) + '内容'))).toContain('内容')
    expect(hasValidContent({ elementType: 14, markdownElement: { content: '  ' } } as MessageElement)).toBe(false)
  })
})
