/* eslint-disable @typescript-eslint/no-unused-expressions */
import { Zotero, FakeLocalFile } from './zotero.mock'
import { regularItem1 } from './zoteroItem.mock'
import { ZoteroUtil } from '../content/zoteroUtil'
import { expect } from 'chai'
import { spy, stub } from 'sinon'

globalThis.Zotero = Zotero

describe('ZoteroUtil test', () => {
  describe('attachRemotePDFToItem', () => {
    const pdf = new TextEncoder().encode('%PDF-1.4 content')
    const pdfUrl = new URL('https://example.com/some%20paper.pdf#view=FitH')
    let attachmentSpy
    let writeSpy
    let directory: FakeLocalFile
    let directoryStub
    let requestStub

    beforeEach(() => {
      attachmentSpy = spy(Zotero.Attachments, 'createURLAttachmentFromTemporaryStorageDirectory')
      writeSpy = spy(Zotero.File, 'putContentsAsync')
      directory = new FakeLocalFile('/zotero/storage/tmp-123456')
      directoryStub = stub(Zotero.Attachments, 'createTemporaryStorageDirectory').resolves(directory)
      requestStub = stub(Zotero.HTTP, 'request').resolves({ response: new TextEncoder().encode('\n%PDF-1.4 content').buffer } as XMLHttpRequest)
    })

    afterEach(() => {
      attachmentSpy.restore()
      writeSpy.restore()
      directoryStub.restore()
      requestStub.restore()
    })

    it('writes the PDF into a temporary storage directory and attaches it to the item', async () => {
      await ZoteroUtil.attachRemotePDFToItem(pdfUrl, regularItem1)

      expect(writeSpy.calledOnce).to.be.true
      expect(writeSpy.firstCall.args[0].path).to.equal('/zotero/storage/tmp-123456/Renamed - regularItemTitle1.pdf')
      const written = new Uint8Array(await (writeSpy.firstCall.args[1] as Blob).arrayBuffer())
      expect(written).to.deep.equal(pdf)

      expect(attachmentSpy.calledOnce).to.be.true
      const options = attachmentSpy.firstCall.args[0]
      expect(options.directory).to.equal('/zotero/storage/tmp-123456')
      expect(options.filename).to.equal('Renamed - regularItemTitle1.pdf')
      expect(options.url).to.equal('https://example.com/some%20paper.pdf#view=FitH')
      expect(options.title).to.equal('regularItemTitle1')
      expect(options.parentItemID).to.equal(regularItem1.id)
      expect(options.libraryID).to.equal(regularItem1.libraryID)
      expect(options.contentType).to.equal('application/pdf')
    })

    it('rejects a response which is not a PDF', async () => {
      requestStub.resolves({ response: new TextEncoder().encode('<html></html>').buffer } as XMLHttpRequest)

      let error: Error | undefined
      try {
        await ZoteroUtil.attachRemotePDFToItem(pdfUrl, regularItem1)
      } catch (err) {
        error = err as Error
      }

      expect(error?.message).to.equal(`Not a PDF: ${pdfUrl}`)
      expect(attachmentSpy.notCalled).to.be.true
    })

    it('keeps the file name from the URL when renaming is disabled for PDFs', async () => {
      const renameStub = stub(Zotero.Attachments, 'isRenameAllowedForType').returns(false)

      await ZoteroUtil.attachRemotePDFToItem(pdfUrl, regularItem1)
      await ZoteroUtil.attachRemotePDFToItem(new URL('https://example.com/download?id=1'), regularItem1)

      expect(attachmentSpy.firstCall.args[0].filename).to.equal('some paper.pdf')
      expect(attachmentSpy.secondCall.args[0].filename).to.equal('download.pdf')

      renameStub.restore()
    })

    it('removes the temporary directory when the attachment cannot be created', async () => {
      attachmentSpy.restore()
      attachmentSpy = stub(Zotero.Attachments, 'createURLAttachmentFromTemporaryStorageDirectory').rejects(new Error('disk full'))

      let error: Error | undefined
      try {
        await ZoteroUtil.attachRemotePDFToItem(pdfUrl, regularItem1)
      } catch (err) {
        error = err as Error
      }

      expect(error?.message).to.equal('disk full')
      expect(directory.removed).to.be.true
    })
  })
})
