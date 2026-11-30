import { Context } from 'cordis'
import { Hono } from 'hono'
import { randomBytes } from 'node:crypto'

function attachmentName(name: string): string {
  const clean = Buffer.from(name).toString('utf8').replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim() || 'download'
  const ascii = clean.replace(/[^\x20-\x7e]|["%]/g, '_')
  const encoded = encodeURIComponent(clean).replace(/[!'()*]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase())
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

/** Stream attachments with the original name; no disk files or whole-file buffering. */
export function createFlashFilesRoutes(ctx: Context): Hono {
  const router = new Hono()
  const tickets = new Map<string, { url: string; name: string; expires: number }>()
  const validId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\u0000-\u0020]/.test(value)
  const files = async (fileSetId: string) => (await ctx.ntFileApi.getFlashFileList(fileSetId)).flatMap(page => page.fileList)
  router.get('/flash-files', async c => {
    const fileSetId = c.req.query('fileSetId')
    if (!validId(fileSetId)) return c.json({ success: false, message: '无效的闪传文件集合 ID' }, 400)
    try {
      const list = await files(fileSetId)
      return c.json({ success: true, data: list.map(file => ({ id: file.cliFileId, name: file.name, size: file.fileSize })) })
    } catch (error) {
      return c.json({ success: false, message: error instanceof Error ? error.message : '获取闪传文件失败' }, 500)
    }
  })
  router.get('/flash-file-url', async c => {
    const fileSetId = c.req.query('fileSetId'), fileUuid = c.req.query('fileUuid')
    if (!validId(fileSetId) || !validId(fileUuid)) return c.json({ success: false, message: '无效的闪传文件参数' }, 400)
    try {
      // Look up name, size and transfer tokens server-side. The client supplies only identities.
      const file = (await files(fileSetId)).find(file => file.cliFileId === fileUuid)
      if (!file) return c.json({ success: false, message: '文件不存在或已过期' }, 404)
      const extra = file as typeof file & { fileId?: string }
      const result = await ctx.ntFileApi.getFlashFileDownloadUrl({
        fileSetId, fileUuid, fileName: file.name, fileSize: Number(file.fileSize),
        // Match OneBot GetFlashFileDownloadUrls: the server can interpret these optional
        // digest fields as UTF-8 strings, so raw MD5/SHA-1 bytes cause OIDB error 155.
        // The file identities and history token are sufficient for this request.
        fileId: extra.fileId,
      })
      const url = new URL(result.fullUrl)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('下载地址无效')
      c.header('Cache-Control', 'no-store')
      for (const [key, ticket] of tickets) if (ticket.expires <= Date.now()) tickets.delete(key)
      if (tickets.size >= 128) tickets.delete(tickets.keys().next().value!)
      const ticket = randomBytes(24).toString('hex')
      tickets.set(ticket, { url: url.href, name: file.name, expires: Date.now() + 120_000 })
      return c.json({ success: true, data: { url: url.href, downloadPath: `/api/webqq/flash-file-download?ticket=${ticket}` } })
    } catch (error) {
      return c.json({ success: false, message: error instanceof Error ? error.message : '获取下载链接失败' }, 500)
    }
  })
  // This route uses the same WebUI authentication as the other API routes. The short-lived
  // ticket refers only to a URL obtained from QQ; callers cannot submit an arbitrary proxy URL.
  router.get('/flash-file-download', async c => {
    const key = c.req.query('ticket') || ''
    const ticket = tickets.get(key)
    if (!ticket || ticket.expires <= Date.now()) {
      tickets.delete(key)
      return c.text('下载已过期，请返回 WebQQ 重新点击下载。', 410)
    }
    try {
      const headers = new Headers({ 'Accept-Encoding': 'identity' })
      const range = c.req.header('Range')
      if (range) headers.set('Range', range)
      const upstream = await fetch(ticket.url, { headers, signal: c.req.raw.signal })
      if (!upstream.ok || !upstream.body) {
        await upstream.body?.cancel()
        return c.text('下载失败，请返回 WebQQ 重试。', 502)
      }
      const responseHeaders = new Headers({
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': attachmentName(ticket.name),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      })
      for (const name of ['Content-Length', 'Content-Range', 'Accept-Ranges']) {
        const value = upstream.headers.get(name)
        if (value && !upstream.headers.get('Content-Encoding')) responseHeaders.set(name, value)
      }
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders })
    } catch {
      return c.text('下载失败，请返回 WebQQ 重试。', 502)
    }
  })
  return router
}
