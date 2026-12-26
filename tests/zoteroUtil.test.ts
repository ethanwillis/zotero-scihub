/* eslint-disable @typescript-eslint/no-magic-numbers */
import { Zotero } from './zotero.mock'
import { regularItem1 } from './zoteroItem.mock'
import { ZoteroUtil } from '../content/zoteroUtil'
import { PdfDownloadError, PdfStorageUnavailableError } from '../content/pdfDownloadError'
import { expect } from 'chai'
import { spy, stub, FakeXMLHttpRequest, fakeServer } from 'sinon'

globalThis.Zotero = Zotero

/* eslint-disable @typescript-eslint/no-unused-expressions */

describe('ZoteroUtil test', () => {
  describe('attachRemotePDFToItem', () => {
    let attachmentSpy
    let server
    let importFromURLSpy

    beforeEach(() => {
      attachmentSpy = spy(Zotero.Attachments, 'createURLAttachmentFromTemporaryStorageDirectory')
      importFromURLSpy = spy(Zotero.Attachments, 'importFromURL')
      globalThis.XMLHttpRequest = FakeXMLHttpRequest
      server = fakeServer.create({ respondImmediately: true })
    })

    afterEach(() => {
      attachmentSpy.restore()
      importFromURLSpy.restore()
      server.restore()
    })

    it('should download the PDF itself and attach it with the user renaming settings', async () => {
      server.respondWith('GET', 'https://example.com/filename.pdf', [200, { 'Content-Type': 'application/pdf' }, '%PDF-1.4'])
      const pdfUrl = new URL('https://example.com/filename.pdf')

      await ZoteroUtil.attachRemotePDFToItem(pdfUrl, regularItem1)

      expect(attachmentSpy.calledOnce).to.be.true
      expect(attachmentSpy.firstCall.args[0].url).to.equal('https://example.com/filename.pdf')
      expect(attachmentSpy.firstCall.args[0].filename).to.equal('Renamed - regularItemTitle1.pdf')
      expect(attachmentSpy.firstCall.args[0].fileBaseName).to.equal(undefined)
      expect(attachmentSpy.firstCall.args[0].title).to.equal('regularItemTitle1')
      expect(attachmentSpy.firstCall.args[0].parentItemID).to.equal(regularItem1.id)
      // importFromURL() retries 5xx with backoff and rejects PDFs with a leading newline
      expect(importFromURLSpy.notCalled).to.be.true
    })

    it('downloads the whole file when the server answers a ranged request with 206', async () => {
      const requests: { range: string | null }[] = []
      server.respondWith('GET', 'https://example.com/ranged.pdf', xhr => {
        const range = xhr.requestHeaders.Range ?? null
        requests.push({ range })
        if (range) {
          xhr.respond(206, { 'Content-Type': 'application/pdf', 'Content-Range': 'bytes 0-1023/5000' }, '%PDF-1.4 partial')
        } else {
          xhr.respond(200, { 'Content-Type': 'application/pdf' }, '%PDF-1.4 full file')
        }
      })

      await ZoteroUtil.attachRemotePDFToItem(new URL('https://example.com/ranged.pdf'), regularItem1)

      expect(requests.map(r => r.range)).to.deep.equal(['bytes=0-1023', null])
      expect(attachmentSpy.calledOnce).to.be.true
    })

    it('reports a 504 from the storage node as PdfStorageUnavailableError without attaching', async () => {
      server.respondWith('GET', 'https://sci-hub.ru/storage/moscow/paper.pdf', [504, { 'Content-Type': 'text/html' }, 'Gateway Time-out'])

      let caught: unknown
      try {
        await ZoteroUtil.attachRemotePDFToItem(new URL('https://sci-hub.ru/storage/moscow/paper.pdf'), regularItem1)
      } catch (error) {
        caught = error
      }
      expect(caught).to.be.instanceOf(PdfStorageUnavailableError)
      expect(attachmentSpy.notCalled).to.be.true
    })

    it('reports a timeout as PdfStorageUnavailableError', async () => {
      const timeout = new Error('HTTP request to https://sci-hub.ru/storage/moscow/paper.pdf timed out after 20000 ms')
      timeout.name = 'TimeoutException'
      const requestStub = stub(Zotero.HTTP, 'request').rejects(timeout)

      let caught: unknown
      try {
        await ZoteroUtil.attachRemotePDFToItem(new URL('https://sci-hub.ru/storage/moscow/paper.pdf'), regularItem1)
      } catch (error) {
        caught = error
      }
      requestStub.restore()
      expect(caught).to.be.instanceOf(PdfStorageUnavailableError)
      expect(attachmentSpy.notCalled).to.be.true
    })

    it('asks Zotero not to retry 5xx answers and bounds the probe', async () => {
      server.respondWith('GET', 'https://example.com/filename.pdf', [200, { 'Content-Type': 'application/pdf' }, '%PDF-1.4'])
      const requestSpy = spy(Zotero.HTTP, 'request')

      await ZoteroUtil.attachRemotePDFToItem(new URL('https://example.com/filename.pdf'), regularItem1)

      expect(requestSpy.calledOnce).to.be.true
      const options = requestSpy.firstCall.args[2]
      expect(options.successCodes).to.equal(false)
      expect(options.errorDelayMax).to.equal(0)
      expect(options.timeout).to.equal(20000)
      expect(options.noCache).to.equal(true)
      expect(options.headers.Range).to.equal('bytes=0-1023')
      requestSpy.restore()
    })

    it('reports a 200 answer that is not a PDF as PdfDownloadError', async () => {
      server.respondWith('GET', 'https://example.com/captcha.pdf', [200, { 'Content-Type': 'text/html' }, '<html><body>not a pdf</body></html>'])

      let caught: unknown
      try {
        await ZoteroUtil.attachRemotePDFToItem(new URL('https://example.com/captcha.pdf'), regularItem1)
      } catch (error) {
        caught = error
      }
      expect(caught).to.be.instanceOf(PdfDownloadError)
      expect(caught).not.to.be.instanceOf(PdfStorageUnavailableError)
      expect(attachmentSpy.notCalled).to.be.true
    })
  })
})
