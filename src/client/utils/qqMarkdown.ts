import MarkdownIt, { type Token } from 'markdown-it'

// Public syntax: https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/type/markdown.html
// QQ tags: https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/trans/text-chain.html
// richui is a client extension; only known fields are interpreted, never arbitrary HTML/styles.
const MAX_CONTENT = 128 * 1024
const MAX_NODES = 10000
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => typeof value === 'string' ? value : ''

export interface QQCard {
  kind: 'flash' | 'generic'
  label: string
  title: string
  description?: string
  lines?: string[]
  fileSetId?: string
  sceneType?: string
}

/** Add a business-specific adapter without modifying the Markdown grammar or renderer. */
export type QQCardAdapter = (card: Record<string, unknown>, label: string) => QQCard | null
export type QQInline = { kind: 'mention' | 'channel' | 'emoji' | 'command'; label: string; id?: string; text?: string; action?: 'input' | 'enter'; reference?: boolean }
export type QQMarkdownNode =
  | { type: 'text'; text: string }
  | { type: 'element'; tag: string; children: QQMarkdownNode[]; start?: number; underline?: boolean }
  | { type: 'link'; href?: string; children: QQMarkdownNode[]; unsupported?: boolean }
  | { type: 'image'; src?: string; alt: string; width?: number; height?: number }
  | { type: 'card'; card: QQCard }
  | { type: 'qq'; value: QQInline }

export function safeWebUrl(value: string): string | undefined {
  if (!/^https?:\/\//i.test(value) || /[\u0000-\u0020\u007f]/.test(value)) return
  try {
    const url = new URL(value)
    if (!url.username && !url.password) return url.href
  } catch { /* show label when a URL cannot be opened */ }
}

export function qqImage(alt: string, src: string): Extract<QQMarkdownNode, { type: 'image' }> {
  const match = /\s*#(\d{1,5})px\s+#(\d{1,5})px\s*$/.exec(alt)
  const width = match ? +match[1] : 0
  const height = match ? +match[2] : 0
  return {
    type: 'image', src: safeWebUrl(src), alt: match ? alt.slice(0, match.index).trim() : alt,
    ...(width > 0 && height > 0 && width <= 16384 && height <= 16384 ? { width, height } : {}),
  }
}

const attributeNodes = (card: Record<string, unknown>) => {
  const attributes = object(card.attributes) ? card.attributes.attributes : undefined
  return Array.isArray(attributes) ? attributes.filter(object) : []
}

export const flashTransferAdapter: QQCardAdapter = (card) => {
  if (card.busId !== 'FlashTransfer') return null
  const file = attributeNodes(card).find(item => item.viewId === 'file')
  if (!file || !Array.isArray(file.attributes)) return null
  const fields = file.attributes.filter(object)
  const field = (id: string) => fields.find(item => item.viewId === id)
  let fileSetId: string | undefined, sceneType: string | undefined
  try {
    const url = new URL(text(file.schema))
    fileSetId = url.searchParams.get('fileset_id') || undefined
    sceneType = url.searchParams.get('scene_type') || undefined
  } catch { /* title remains useful without a valid file action */ }
  return {
    kind: 'flash', label: '闪传', title: text(field('title')?.text).trim() || '闪传文件',
    description: text((field('subtitle') ?? field('desc'))?.text).trim(), fileSetId, sceneType,
  }
}

/** Plain text fallback for unfamiliar richui businesses. Do not guess layout/action semantics. */
function genericCard(card: Record<string, unknown>, label: string): QQCard {
  const lines: string[] = []
  let visited = 0
  const visit = (value: unknown, depth: number) => {
    if (depth > 12 || ++visited > 512 || lines.length >= 20) return
    if (Array.isArray(value)) { for (const item of value.slice(0, 128)) visit(item, depth + 1); return }
    if (!object(value)) return
    const line = text(value.text).trim().slice(0, 2000)
    if (line && !lines.includes(line)) lines.push(line)
    visit(value.attributes, depth + 1)
  }
  visit(card.attributes, 0)
  return { kind: 'generic', label: label || 'QQ 卡片', title: lines.shift() || label || 'QQ 卡片', lines }
}

export function parseQQCard(href: string, label: string, adapters: readonly QQCardAdapter[] = []): QQCard | null {
  try {
    const url = new URL(href)
    if (url.protocol !== 'mqqapi:' || url.hostname !== 'markdown' || url.pathname !== '/node') return null
    if (url.searchParams.get('nodeType') !== 'richui') return null
    const json = url.searchParams.get('json')
    if (!json || json.length > MAX_CONTENT) return null
    // URLSearchParams decodes once. Double-decoding corrupts literal percent signs in titles.
    const card: unknown = JSON.parse(json)
    if (!object(card)) return null
    for (const adapter of [...adapters, flashTransferAdapter]) {
      try { const result = adapter(card, label); if (result) return result } catch { /* try fallback */ }
    }
    return genericCard(card, label)
  } catch { return null }
}

const decode = (value: string) => { try { return decodeURIComponent(value) } catch { return value } }
const md = new MarkdownIt({ html: false, linkify: true, breaks: true, maxNesting: 20 })
const defaultValidateLink = md.validateLink.bind(md)
md.validateLink = url => /^(?:mqqapi|qqbot-media):/i.test(url) || defaultValidateLink(url)

// Run as an inline rule: escaped tags, fenced code and inline code must remain literal.
md.inline.ruler.before('autolink', 'qq_inline', (state, silent) => {
  if (state.src[state.pos] !== '<') return false
  const remaining = state.src.slice(state.pos, Math.min(state.posMax, state.pos + 2048))
  const legacy = /^<(?:@!?(\w+)|#(\w+)|emoji:(\d+))>/.exec(remaining)
  const tag = /^<(qqbot-at-user|qqbot-at-everyone|qqbot-cmd-input|qqbot-cmd-enter)\b([^<>]*?)\/>/.exec(remaining)
  let value: QQInline | undefined, length = 0
  if (legacy) {
    value = legacy[1] ? { kind: 'mention', label: '@' + legacy[1], id: legacy[1] }
      : legacy[2] ? { kind: 'channel', label: '#' + legacy[2], id: legacy[2] }
      : { kind: 'emoji', label: '[表情 ' + legacy[3] + ']', id: legacy[3] }
    length = legacy[0].length
  } else if (tag) {
    const attrs = new Map<string, string>()
    const rest = tag[2].replace(/\s+([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, key, a, b) => {
      attrs.set(key, md.utils.unescapeAll(a ?? b)); return ''
    })
    if (rest.trim()) return false
    if (tag[1] === 'qqbot-at-everyone') value = { kind: 'mention', label: '@全体成员' }
    else if (tag[1] === 'qqbot-at-user' && attrs.get('id')) value = { kind: 'mention', label: '@' + attrs.get('id'), id: attrs.get('id') }
    else if (tag[1].startsWith('qqbot-cmd-') && attrs.get('text')) value = {
      kind: 'command', label: decode(attrs.get('show') || attrs.get('text')!), text: decode(attrs.get('text')!),
      action: tag[1] === 'qqbot-cmd-enter' ? 'enter' : 'input', reference: attrs.get('reference') === 'true',
    }
    length = tag[0].length
  }
  if (!value) return false
  if (!silent) { const token = state.push('qq_inline', '', 0); token.meta = value }
  state.pos += length
  return true
})

/** An inert tree, shared by renderers/tests. No HTML injection, fetches or actions during parsing. */
export function parseQQMarkdown(content: string, adapters: readonly QQCardAdapter[] = []): QQMarkdownNode[] {
  const fallback: QQMarkdownNode[] = [{ type: 'text', text: content }]
  if (content.length > MAX_CONTENT) return fallback
  let count = 0
  const convert = (tokens: Token[], depth = 0): QQMarkdownNode[] => {
    if (depth > 24) throw new Error('Markdown nesting limit')
    let index = 0
    const sequence = (): QQMarkdownNode[] => {
      const nodes: QQMarkdownNode[] = []
      while (index < tokens.length) {
        const token = tokens[index++]
        if (++count > MAX_NODES) throw new Error('Markdown node limit')
        // markdown-it stops consuming deeply nested blocks at maxNesting. Return the original
        // message instead of silently dropping text inside those blocks.
        if (token.level >= 19) throw new Error('Markdown nesting limit')
        if (token.nesting === -1) break
        if (token.nesting === 1) {
          const children = sequence()
          if (token.type === 'link_open') {
            const href = String(token.attrGet('href') || '')
            const label = plainText(children)
            const card = parseQQCard(href, label, adapters)
            nodes.push(card ? { type: 'card', card } : { type: 'link', href: safeWebUrl(href), children, unsupported: !safeWebUrl(href) })
          } else if (token.hidden) nodes.push(...children)
          else nodes.push({ type: 'element', tag: token.tag, children,
            ...(token.tag === 'ol' ? { start: +(token.attrGet('start') || '1') } : {}),
            ...(token.tag === 'strong' && token.markup === '__' ? { underline: true } : {}),
          })
        } else if (token.type === 'inline') nodes.push(...convert(token.children || [], depth + 1))
        else if (token.type === 'image') nodes.push(qqImage(plainText(convert(token.children || [], depth + 1)) || token.content, String(token.attrGet('src') || '')))
        else if (token.type === 'qq_inline') nodes.push({ type: 'qq', value: token.meta as QQInline })
        else if (token.type === 'softbreak' || token.type === 'hardbreak') nodes.push({ type: 'element', tag: 'br', children: [] })
        else if (token.type === 'hr') nodes.push({ type: 'element', tag: 'hr', children: [] })
        else if (token.type === 'fence' || token.type === 'code_block') nodes.push({ type: 'element', tag: 'pre', children: [{ type: 'element', tag: 'code', children: [{ type: 'text', text: token.content }] }] })
        else if (token.type === 'code_inline') nodes.push({ type: 'element', tag: 'code', children: [{ type: 'text', text: token.content }] })
        else nodes.push({ type: 'text', text: token.content })
      }
      return nodes
    }
    return sequence()
  }
  try { return convert(md.parse(content, {})) } catch { return fallback }
}

export function plainText(nodes: QQMarkdownNode[]): string {
  return nodes.map(node => node.type === 'text' ? node.text : node.type === 'image' ? node.alt
    : node.type === 'qq' ? node.value.label : node.type === 'card' ? node.card.title : plainText(node.children)).join('')
}
