import React, { useRef, useState } from 'react'
import { apiFetch } from '../../../utils/api'
import { webui } from '../../../context'

interface FlashFile { id: string; name: string; size: string }

function formatSize(value: string): string {
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes < 0) return '大小未知'
  if (bytes < 1024) return `${bytes} B`
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${Number((bytes / 1024 ** unit).toFixed(2))} ${units[unit]}`
}

function FlashDownload({ fileSetId, file }: { fileSetId: string; file: FlashFile }) {
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  return <span className="block mt-2 border-t border-current/10 pt-2">
    <span className="block break-all">{file.name}</span>
    <span className="block text-xs opacity-60" title={`${file.size} 字节`}>{formatSize(file.size)}</span>
    <button type="button" disabled={pending} className="text-blue-500 hover:underline disabled:opacity-50" onClick={async e => {
        e.stopPropagation()
        if (busy.current) return
        busy.current = true; setPending(true); setError('')
        try {
          const params = new URLSearchParams({ fileSetId, fileUuid: file.id })
          const res = await apiFetch<{ downloadPath: string }>(`/api/webqq/flash-file-url?${params}`)
          const path = res.data?.downloadPath || ''
          if (!res.success || !/^\/api\/webqq\/flash-file-download\?ticket=[a-f0-9]{48}$/.test(path)) throw new Error(res.message || '下载地址无效')
          const url = webui().authUrl(path)
          // The same-origin attachment route supplies the real filename. A download link
          // starts it without opening a blank tab or buffering the entire file in JavaScript.
          const link = document.createElement('a')
          link.href = url
          link.download = file.name
          link.referrerPolicy = 'no-referrer'
          document.body.appendChild(link)
          link.click()
          link.remove()
        } catch (error) {
          setError(error instanceof Error ? error.message : '下载失败')
        }
        finally { busy.current = false; setPending(false) }
      }}>{pending ? '准备下载…' : '下载'}</button>
    {error && <span role="alert" className="block text-xs text-red-500">{error}</span>}
  </span>
}

export function FlashFiles({ fileSetId }: { fileSetId: string }) {
  const [files, setFiles] = useState<FlashFile[] | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [open, setOpen] = useState(false)
  const busy = useRef(false)
  return <span className="block mt-2 text-sm">
    <button type="button" className="text-blue-500 hover:underline disabled:opacity-50" disabled={pending} aria-expanded={open}
      onClick={async event => {
        event.stopPropagation()
        if (busy.current) return
        if (files) { setOpen(!open); return }
        busy.current = true; setPending(true); setError('')
        try {
          const res = await apiFetch<FlashFile[]>(`/api/webqq/flash-files?${new URLSearchParams({ fileSetId })}`)
          if (!res.success) throw new Error(res.message || '获取文件失败')
          setFiles(res.data); setOpen(true)
        } catch (error) { setError(error instanceof Error ? error.message : '获取文件失败') }
        finally { busy.current = false; setPending(false) }
      }}>{pending ? '加载中…' : open ? '收起文件' : error ? '重试加载文件' : '查看文件'}</button>
    {error && <span role="alert" className="block text-xs text-red-500">{error}</span>}
    {open && files?.length === 0 && <span className="block opacity-60">暂无文件，可能已过期</span>}
    {open && files?.map(file => <FlashDownload key={file.id} fileSetId={fileSetId} file={file} />)}
  </span>
}
