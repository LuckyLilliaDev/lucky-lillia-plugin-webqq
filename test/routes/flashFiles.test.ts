import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFlashFilesRoutes } from '../../src/flashFiles'

function fixture() {
  const getFlashFileList = vi.fn(async () => [{ fileList: [{ cliFileId: 'uuid', name: '文档.zip', fileSize: '123', sha1Hex: 'aa', md5Hex: 'bb', fileId: 'private-token' }] }])
  const getFlashFileDownloadUrl = vi.fn(async () => ({ fullUrl: 'https://example.com/download?key=signed' }))
  const app = createFlashFilesRoutes({ ntFileApi: { getFlashFileList, getFlashFileDownloadUrl } } as any)
  return { app, getFlashFileList, getFlashFileDownloadUrl }
}
describe('Flash transfer browsing and download URLs', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
  it('lists metadata without exposing transfer tokens or downloading files', async () => {
    const { app, getFlashFileDownloadUrl } = fixture()
    const response = await app.request('/flash-files?fileSetId=set')
    expect(await response.json()).toEqual({ success: true, data: [{ id: 'uuid', name: '文档.zip', size: '123' }] })
    expect(getFlashFileDownloadUrl).not.toHaveBeenCalled()
  })
  it('resolves actual server file metadata for the selected file', async () => {
    const { app, getFlashFileDownloadUrl } = fixture()
    const response = await app.request('/flash-file-url?fileSetId=set&fileUuid=uuid&fileName=spoofed')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(getFlashFileDownloadUrl).toHaveBeenCalledWith({ fileSetId: 'set', fileUuid: 'uuid', fileName: '文档.zip', fileSize: 123, fileId: 'private-token' })
  })
  it('does not pass binary digests that produce OIDB invalid UTF-8 errors', async () => {
    const { app, getFlashFileList, getFlashFileDownloadUrl } = fixture()
    getFlashFileList.mockResolvedValueOnce([{ fileList: [{
      cliFileId: 'uuid', name: 'tingyin-0.1.0-windows-x64.zip', fileSize: '22175866',
      sha1Hex: 'ff'.repeat(20), md5Hex: 'ff'.repeat(16), fileId: 'private-token',
    }] }])
    const response = await app.request('/flash-file-url?fileSetId=set&fileUuid=uuid')
    expect(response.status).toBe(200)
    const sent = getFlashFileDownloadUrl.mock.calls[0][0] as Record<string, unknown>
    expect(sent).toMatchObject({ fileSetId: 'set', fileUuid: 'uuid', fileName: 'tingyin-0.1.0-windows-x64.zip', fileSize: 22175866, fileId: 'private-token' })
    expect(sent).not.toHaveProperty('fileSha1Hex')
    expect(sent).not.toHaveProperty('fileMd5Hex')
  })
  it('rejects missing parameters and unknown files', async () => {
    const { app, getFlashFileDownloadUrl } = fixture()
    expect((await app.request('/flash-files')).status).toBe(400)
    expect((await app.request('/flash-file-url?fileSetId=set')).status).toBe(400)
    expect((await app.request('/flash-file-url?fileSetId=set&fileUuid=other')).status).toBe(404)
    expect(getFlashFileDownloadUrl).not.toHaveBeenCalled()
  })
  it('surfaces expired files and blocks unsafe download URLs', async () => {
    const { app, getFlashFileList, getFlashFileDownloadUrl } = fixture()
    getFlashFileList.mockRejectedValueOnce(new Error('文件已过期'))
    expect((await (await app.request('/flash-files?fileSetId=set')).json()).message).toBe('文件已过期')
    getFlashFileDownloadUrl.mockResolvedValue({ fullUrl: 'javascript:alert(1)' })
    expect((await app.request('/flash-file-url?fileSetId=set&fileUuid=uuid')).status).toBe(500)
  })
  it.each(['tingyin-0.1.0-windows-x64.zip', '听音 100% (测试).zip'])('downloads with original filename %s instead of the upstream default', async name => {
    const { app, getFlashFileList } = fixture()
    getFlashFileList.mockResolvedValueOnce([{ fileList: [{ cliFileId: 'uuid', name, fileSize: '3', sha1Hex: '', md5Hex: '', fileId: 'token' }] }])
    vi.stubGlobal('fetch', vi.fn(async () => new Response('zip', { headers: { 'Content-Disposition': 'attachment; filename="download"', 'Content-Length': '3' } })))
    const prepared = await (await app.request('/flash-file-url?fileSetId=set&fileUuid=uuid')).json()
    const response = await app.request(prepared.data.downloadPath.replace('/api/webqq', ''))
    const disposition = response.headers.get('Content-Disposition')!
    expect(decodeURIComponent(disposition.split("filename*=UTF-8''")[1])).toBe(name)
    expect(response.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(response.headers.get('Content-Length')).toBe('3')
    expect(await response.text()).toBe('zip')
  })
  it('starts streaming before the entire upstream file arrives and forwards ranges', async () => {
    const { app } = fixture()
    let producer!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({ start(controller) { producer = controller; controller.enqueue(new TextEncoder().encode('first')) } })
    const upstream = vi.fn(async () => new Response(stream, { status: 206, headers: { 'Content-Range': 'bytes 0-4/100' } }))
    vi.stubGlobal('fetch', upstream)
    const prepared = await (await app.request('/flash-file-url?fileSetId=set&fileUuid=uuid')).json()
    const response = await app.request(prepared.data.downloadPath.replace('/api/webqq', ''), { headers: { Range: 'bytes=0-4' } })
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Range')).toBe('bytes 0-4/100')
    const reader = response.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('first')
    producer.close()
    expect((await reader.read()).done).toBe(true)
    expect((upstream.mock.calls[0] as any)[1].headers.get('Range')).toBe('bytes=0-4')
  })
  it('rejects expired or invented tickets without requesting external URLs', async () => {
    const { app } = fixture()
    const upstream = vi.fn(); vi.stubGlobal('fetch', upstream)
    vi.useFakeTimers()
    const prepared = await (await app.request('/flash-file-url?fileSetId=set&fileUuid=uuid')).json()
    vi.setSystemTime(Date.now() + 121_000)
    expect((await app.request(prepared.data.downloadPath.replace('/api/webqq', ''))).status).toBe(410)
    expect((await app.request('/flash-file-download?ticket=invented')).status).toBe(410)
    expect(upstream).not.toHaveBeenCalled()
  })
})
