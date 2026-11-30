import React, { useMemo, useState } from 'react'
import { FileText, Hash, Play } from 'lucide-react'
import { parseArkCard } from '../../../utils/arkCard'

function CardImage({ src, icon = false, video = false }: { src: string; icon?: boolean; video?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  const image = <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer"
    className={icon ? 'w-4 h-4 rounded flex-shrink-0' : 'block w-full max-h-48 object-cover'}
    onError={() => setFailed(true)} />
  return icon ? image : <span className="block relative overflow-hidden">{image}
    {video && <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
      <span className="rounded-full bg-black/40 p-2 text-white"><Play size={24} fill="currentColor" aria-hidden="true" /></span>
    </span>}
  </span>
}

const count = (value: number) => value >= 10000 ? `${Number((value / 10000).toFixed(1))}万` : String(value)

export function ArkElement({ content }: { content: string }) {
  const card = useMemo(() => parseArkCard(content), [content])
  if (!card) return <span>[卡片消息]</span>
  const body = <>
    {card.cover && <CardImage key={card.cover} src={card.cover} video={card.video} />}
    <span className="block px-3 py-2.5">
      <span className="block text-sm font-medium leading-snug break-words line-clamp-3">{card.title}</span>
      {card.description && <span className="block mt-1 text-xs opacity-70 whitespace-pre-wrap break-words line-clamp-4">{card.description}</span>}
      {card.lines?.map((line, index) => <span key={index} className="block mt-1 text-xs break-words line-clamp-2">{line}</span>)}
      {card.author && <span className="block mt-2 text-xs opacity-70">{card.author}</span>}
      {!!card.stats?.length && <span className="flex flex-wrap gap-3 mt-1 text-xs opacity-60">
        {card.stats.map(item => <span key={item.label}>{count(item.value)} {item.label}</span>)}
      </span>}
      <span className={'flex items-center gap-1.5 mt-2 text-xs opacity-70' + (card.kind === 'forum' ? '' : ' border-t border-current/10 pt-2')}>
        {card.icon ? <CardImage key={card.icon} src={card.icon} icon /> : <FileText size={14} className="flex-shrink-0" aria-hidden="true" />}
        <span className="min-w-0 break-words">{card.source || card.label}</span>
      </span>
      {card.kind === 'forum' && <span className="flex items-center gap-1.5 border-t border-current/10 mt-2 pt-2 text-xs">
        <Hash size={15} strokeWidth={2.5} className="flex-shrink-0 text-sky-500" aria-hidden="true" />
        <span className="opacity-80">腾讯频道</span>
      </span>}
    </span>
  </>
  const className = 'block max-w-full rounded-xl border border-current/10 bg-black/5 dark:bg-white/5 overflow-hidden text-inherit no-underline whitespace-normal'
  return card.url ? <a href={card.url} target="_blank" rel="noopener noreferrer" aria-label={`打开${card.label}：${card.title}`}
    className={className + ' hover:opacity-90'} style={{ width: 280 }} onClick={event => event.stopPropagation()}>{body}</a>
    : <div className={className} style={{ width: 280 }}>{body}</div>
}
