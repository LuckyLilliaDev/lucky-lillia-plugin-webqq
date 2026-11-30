import React, { useContext, useMemo, useRef, useState } from 'react'
import { FileText } from 'lucide-react'
import { parseQQMarkdown, type QQCard, type QQInline, type QQMarkdownNode } from '../../../utils/qqMarkdown'
import { MarkdownActionsContext } from './MarkdownActions'
import { assetUrl } from '../../../context'
import type { RawMessage } from '../../../types/webqq'
import { FlashFiles } from './FlashFiles'

function Card({ card }: { card: QQCard }) {
  return <span className="inline-flex align-middle items-center gap-3 px-3 py-2.5 my-1 rounded-lg bg-black/5 dark:bg-white/5 border border-current/10 min-w-0 max-w-full" style={{ width: 280 }}>
    <span className="flex-1 min-w-0">
      <span className="block text-xs opacity-60 mb-1">{card.label}</span>
      <span className="block text-sm font-medium leading-snug break-all">{card.title}</span>
      {card.description && <span className="block text-xs opacity-60 mt-1 break-all">{card.description}</span>}
      {card.lines?.map((line, index) => <span key={index} className="block text-sm mt-1 whitespace-pre-wrap break-all">{line}</span>)}
      {card.kind === 'flash' && card.fileSetId && <FlashFiles key={card.fileSetId} fileSetId={card.fileSetId} />}
    </span>
    {card.kind === 'flash' && <FileText className="w-8 h-8 flex-shrink-0 opacity-70" aria-hidden="true" />}
  </span>
}

function MarkdownImage({ node, preview = true }: { node: Extract<QQMarkdownNode, { type: 'image' }>; preview?: boolean }) {
  const [failed, setFailed] = useState(false)
  const actions = useContext(MarkdownActionsContext)
  if (!node.src || failed) return <span className="text-xs opacity-70">[图片：{node.alt || '暂无法显示'}]</span>
  const scale = node.width && node.height ? Math.min(1, 320 / node.width, 320 / node.height) : 1
  const img = <img src={node.src} alt={node.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
    width={node.width ? Math.round(node.width * scale) : undefined}
    height={node.height ? Math.round(node.height * scale) : undefined}
    className="inline-block max-w-full max-h-80 h-auto object-contain rounded align-middle"
    onError={() => setFailed(true)} />
  return preview && actions ? <button type="button" className="inline-block max-w-full cursor-zoom-in" aria-label={`预览图片：${node.alt || '图片'}`}
    onClick={event => { event.stopPropagation(); actions.previewImage(node.src!) }}>{img}</button> : img
}

function QQTag({ value, message }: { value: QQInline; message?: RawMessage }) {
  const actions = useContext(MarkdownActionsContext)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [faceError, setFaceError] = useState(false)
  const style = 'inline-block rounded px-1 bg-black/5 text-blue-500 dark:text-blue-300 break-all'
  if (value.kind === 'emoji' && /^\d{1,4}$/.test(value.id || '') && !faceError) return <img
    src={assetUrl(`/face/${value.id}.png`)} alt={value.label} title={value.label}
    className="inline-block w-6 h-6 align-text-bottom" onError={() => setFaceError(true)} />
  if (value.kind === 'command') {
    const unavailable = actions ? actions.unavailable(value, message) : '请在消息所属会话中使用'
    return <span><button type="button" className={style + ' hover:underline disabled:opacity-50 disabled:cursor-not-allowed'}
      disabled={!!unavailable || pending} title={unavailable || (value.action === 'enter' ? `发送：${value.text}` : `填入：${value.text}`)}
      onClick={async event => {
        event.stopPropagation()
        if (!actions || !message || unavailable || busy.current) return
        busy.current = true; setPending(true); setError('')
        try { await actions.command(value, message) }
        catch (e) { setError(e instanceof Error ? e.message : '指令执行失败') }
        finally { busy.current = false; setPending(false) }
      }}>{pending ? '发送中…' : value.label}</button>
      {error && <span role="alert" className="text-xs text-red-500 ml-1">{error}</span>}
    </span>
  }
  const name = value.kind === 'mention' && value.id ? actions?.mentionName(value.id) : undefined
  if (name && message) return <button type="button" className={style + ' hover:underline'} title="在输入框中提及"
    onClick={event => { event.stopPropagation(); actions?.mention(value.id!, message) }}>{name}</button>
  return <span className={style}>{value.label}</span>
}

// Remote card attributes never become DOM properties or CSS.
const tags: Record<string, string> = {
  p: 'my-1 whitespace-pre-wrap', h1: 'text-xl font-bold my-2', h2: 'text-lg font-bold my-2',
  h3: 'text-base font-bold my-2', h4: 'font-bold my-1', h5: 'font-bold my-1', h6: 'font-bold my-1',
  strong: 'font-bold', em: 'italic', s: 'line-through',
  ul: 'list-disc pl-5 my-1', ol: 'list-decimal pl-5 my-1', li: 'my-0.5',
  blockquote: 'border-l-2 border-current/30 pl-3 my-2 opacity-80',
  pre: 'bg-black/10 rounded p-2 my-2 overflow-x-auto whitespace-pre font-mono text-xs',
  code: 'font-mono bg-black/5 rounded px-0.5', hr: 'border-current/20 my-3', br: '',
  table: 'border-collapse text-sm my-2', thead: '', tbody: '', tr: '',
  th: 'border border-current/20 p-1 font-bold', td: 'border border-current/20 p-1',
}

function renderNodes(nodes: QQMarkdownNode[], message?: RawMessage, inLink = false): React.ReactNode[] {
  return nodes.map((node, index) => {
    if (node.type === 'text') return node.text
    if (node.type === 'card') return <Card key={index} card={node.card} />
    if (node.type === 'image') return <MarkdownImage key={index + ':' + node.src} node={node} preview={!inLink} />
    if (node.type === 'qq') return inLink ? <span key={index}>{node.value.label}</span> : <QQTag key={index} value={node.value} message={message} />
    if (node.type === 'link') return node.href
      ? <a key={index} href={node.href} target="_blank" rel="noopener noreferrer" className="text-blue-500 dark:text-blue-300 underline break-all" onClick={event => event.stopPropagation()}>{renderNodes(node.children, message, true)}</a>
      : <span key={index} className="break-all" title={node.unsupported ? '此链接暂不支持在 WebQQ 中打开' : undefined}>{renderNodes(node.children, message, true)}</span>
    const children = renderNodes(node.children, message, inLink)
    if (!Object.hasOwn(tags, node.tag)) return <React.Fragment key={index}>{children}</React.Fragment>
    return React.createElement(node.tag, {
      key: index, className: tags[node.tag] + (node.underline ? ' underline' : ''),
      ...(node.tag === 'ol' ? { start: node.start } : {}),
    }, node.tag === 'br' || node.tag === 'hr' ? undefined : children)
  })
}

export function MarkdownElement({ content, message }: { content: string; message?: RawMessage }) {
  const nodes = useMemo(() => parseQQMarkdown(content), [content])
  return <div className="min-w-0 max-w-full overflow-x-auto whitespace-normal" style={{ overflowWrap: 'anywhere' }}>{renderNodes(nodes, message)}</div>
}
