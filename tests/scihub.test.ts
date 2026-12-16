/* eslint-disable @typescript-eslint/no-unused-expressions */
/* eslint-disable @typescript-eslint/no-magic-numbers */

import { expect } from 'chai'
import { spy, stub, FakeXMLHttpRequest, fakeServer, useFakeTimers } from 'sinon'
// DOMParser is requited to support sinon fake xhr document parser
import { JSDOM } from 'jsdom'
globalThis.DOMParser = new JSDOM().window.DOMParser

import { Zotero, progressWindowSpy } from './zotero.mock'
import { collectionItem, itemWithoutDOI, itemWithPdf, regularItem1, regularItem2, DOIinExtraItem, DOIinUrlItem, captchaItem, unavailableItem } from './zoteroItem.mock'
globalThis.Zotero = Zotero

import { Scihub } from '../content/scihub'
Zotero.Scihub = new Scihub()

describe('Scihub test', () => {
  describe('updateItems', () => {
    let attachmentSpy
    let server

    beforeEach(() => {
      attachmentSpy = spy(Zotero.Attachments, 'importFromURL')

      // Allows sinon to enable FakeXHR module, since xhr is not available otherwise
      globalThis.XMLHttpRequest = FakeXMLHttpRequest
      server = fakeServer.create({ respondImmediately: true })
      server.respondWith('GET', 'https://sci-hub.ru/10.1037/a0023781', [
        200, { 'Content-Type': 'text/html+xml' },
        '<html><body><iframe id="pdf" src="http://example.com/regular_item_1.pdf" /></body></html>',
      ])
      server.respondWith('GET', 'https://sci-hub.ru/10.1029/2018JA025877', [
        200, { 'Content-Type': 'application/xml' },
        '<html><body><iframe id="pdf" src="https://example.com/doi_in_extra_item.pdf?param=val#tag" /></body></html>',
      ])
      // 2026 sci-hub.ru layout: no #pdf element, citation_pdf_url meta with a protocol-relative url
      server.respondWith('GET', 'https://sci-hub.ru/10.1080/00224490902775827', [
        200, { 'Content-Type': 'application/xml' },
        '<html><head><meta name="citation_pdf_url" content="//example.com/doi_in_url_item.pdf"/></head>' +
        '<body><object type="application/pdf" data="//example.com/doi_in_url_item.pdf#view=FitH"></object>' +
        '<altcha-widget></altcha-widget></body></html>',
      ])
      // sci-hub.ru "are you a robot?" page
      server.respondWith('GET', 'https://sci-hub.ru/captcha', [
        200, { 'Content-Type': 'application/xml' },
        '<html><body><div class="question"><div class="ask">Вы робот?</div><div class="answer">Нет</div></div>' +
        '<altcha-widget></altcha-widget></body></html>',
      ])
      server.respondWith('GET', 'https://sci-hub.ru/42.0/69', [
        404, { 'Content-Type': 'application/xml' },
        '<html><body>статьи по запросу не найдены</body></html>',
      ])
      server.respondWith([
        200, { 'Content-Type': 'application/xml' },
        '   '])
    })

    afterEach(() => {
      attachmentSpy.restore()
      server.restore()
      progressWindowSpy.resetHistory()
    })

    it('does nothing if there is no items to update', async () => {
      await Zotero.Scihub.updateItems([])
      expect(attachmentSpy.notCalled).to.be.true
    })

    it('skips collection items', async () => {
      await Zotero.Scihub.updateItems([collectionItem])
      expect(attachmentSpy.notCalled).to.be.true
    })

    it('skips items without DOI', async () => {
      await Zotero.Scihub.updateItems([itemWithoutDOI])
      expect(attachmentSpy.notCalled).to.be.true
    })

    it('skips items which already have a PDF attachment', async () => {
      await Zotero.Scihub.updateItems([itemWithPdf])
      expect(attachmentSpy.notCalled).to.be.true
    })

    it('treats the "article not in the database" page as not available and tries Sci-Net', async () => {
      server.respondWith('GET', 'https://sci-hub.ru/10.1119/1.2805241', [
        200, { 'Content-Type': 'application/xml' },
        '<html><body><div class="explanation">Полного текста этой статьи нет в моей базе. Статья относительно новая</div></body></html>',
      ])
      server.respondWith('GET', 'https://sci-net.xyz/10.1119/1.2805241', [
        200, { 'Content-Type': 'application/xml' },
        '<html><body><div class="pdf"><iframe src="/storage/2024/paper.pdf"></iframe></div></body></html>',
      ])

      await Zotero.Scihub.updateItems([regularItem2])

      expect(attachmentSpy.calledOnce).to.be.true
      expect(attachmentSpy.firstCall.args[0].url).to.equal('https://sci-net.xyz/storage/2024/paper.pdf')
    })

    it('attaches PDFs to items it processes', async () => {
      await Zotero.Scihub.updateItems([regularItem1, DOIinExtraItem, DOIinUrlItem])

      expect(attachmentSpy.callCount).to.equals(3)

      expect(attachmentSpy.firstCall.args[0].url).to.equal('https://example.com/regular_item_1.pdf')
      expect(attachmentSpy.firstCall.args[0].renameIfAllowedType).to.equal(true)
      expect(attachmentSpy.firstCall.args[0].title).to.equal('regularItemTitle1')

      expect(attachmentSpy.secondCall.args[0].url).to.equal('https://example.com/doi_in_extra_item.pdf?param=val#tag')
      expect(attachmentSpy.secondCall.args[0].renameIfAllowedType).to.equal(true)
      expect(attachmentSpy.secondCall.args[0].title).to.equal('DOIinExtraItemTitle')

      expect(attachmentSpy.thirdCall.args[0].url).to.equal('https://example.com/doi_in_url_item.pdf')
      expect(attachmentSpy.thirdCall.args[0].renameIfAllowedType).to.equal(true)
      expect(attachmentSpy.thirdCall.args[0].title).to.equal('DOIinUrlItemTitle')
    })

    it('unavailable item shows popup and continues execution', async () => {
      // regularItem2 has no PDF available
      await Zotero.Scihub.updateItems([regularItem2, regularItem1])

      expect(progressWindowSpy.calledWith('Error')).to.be.true
      expect(attachmentSpy.calledOnce).to.be.true
    })

    it('unavailable item with rich error message shows popup and continues execution', async () => {
      // unavailableItem has no PDF available, but reports different error
      await Zotero.Scihub.updateItems([unavailableItem, regularItem1])

      expect(progressWindowSpy.calledWith('Error')).to.be.true
      expect(attachmentSpy.calledOnce).to.be.true
    })

    it('falls back to Sci-Net when Sci-Hub does not have the PDF', async () => {
      // regularItem2 has no PDF on Sci-Hub; Sci-Net shows it in an iframe
      server.respondWith('GET', 'https://sci-net.xyz/10.1119/1.2805241', [
        200, { 'Content-Type': 'application/xml' },
        '<html><body><div class="pdf"><iframe src="/storage/2024/paper.pdf#view=FitH"></iframe></div></body></html>',
      ])

      await Zotero.Scihub.updateItems([regularItem2])

      expect(attachmentSpy.calledOnce).to.be.true
      expect(attachmentSpy.firstCall.args[0].url).to.equal('https://sci-net.xyz/storage/2024/paper.pdf#view=FitH')
      expect(attachmentSpy.firstCall.args[0].renameIfAllowedType).to.equal(true)
    })

    it('attaches an open-access copy when neither Sci-Hub nor Sci-Net have the PDF', async () => {
      const openAccessStub = stub(Zotero.Attachments, 'addAvailableFile').resolves(regularItem2)

      // regularItem2 is on neither site
      await Zotero.Scihub.updateItems([regularItem2])

      expect(openAccessStub.calledOnceWith(regularItem2)).to.be.true
      expect(attachmentSpy.notCalled).to.be.true
      expect(progressWindowSpy.calledWith('Error')).to.be.false

      openAccessStub.restore()
    })

    it('stops the batch when the viewer cannot be opened', async () => {
      const openInViewerSpy = spy(Zotero, 'openInViewer')
      const alertStub = stub(Zotero, 'alert')

      await Zotero.Scihub.updateItems([captchaItem, regularItem1])

      expect(openInViewerSpy.calledOnce).to.be.true
      expect(attachmentSpy.notCalled).to.be.true

      openInViewerSpy.restore()
      alertStub.restore()
    })

    describe('verification in Zotero', () => {
      let clock
      let viewer
      let browser: { currentURI: { spec: string }, browsingContext: { currentWindowGlobal: object } }
      let sendQuery
      let openViewer
      const pdfPage = '<object type="application/pdf" data="/storage/verified.pdf"></object>'

      beforeEach(() => {
        clock = useFakeTimers()
        sendQuery = stub().resolves(pdfPage)
        browser = {
          currentURI: { spec: 'https://sci-hub.ru/captcha' },
          browsingContext: { currentWindowGlobal: { getActor: () => ({ sendQuery }) } },
        }
        viewer = { closed: false, close: spy(), document: { querySelector: () => browser } }
        openViewer = stub(Zotero, 'openInViewer').returns(viewer)
      })

      afterEach(() => {
        openViewer.restore()
        clock.restore()
      })

      it('resumes the original item and batch after the user verifies, without retrying the article request', async () => {
        sendQuery.onFirstCall().resolves('<div class="question"><button class="answer">No</button></div>')
        const task = Zotero.Scihub.updateItems([captchaItem, regularItem1])
        await clock.tickAsync(1000)
        expect(attachmentSpy.notCalled).to.be.true
        await Zotero.Scihub.updateItems([captchaItem])
        await clock.tickAsync(1000)
        await task
        expect(server.requests).to.have.length(2)
        expect(openViewer.calledOnce).to.be.true
        expect(viewer.close.calledOnce).to.be.true
        expect(attachmentSpy.calledTwice).to.be.true
        expect(attachmentSpy.firstCall.args[0]).to.include({
          url: 'https://sci-hub.ru/storage/verified.pdf', parentItemID: captchaItem.id, renameIfAllowedType: true,
        })
        expect(attachmentSpy.secondCall.args[0].parentItemID).to.equal(regularItem1.id)
      })

      it('handles an article HTTP 403 and a viewer navigation during the query', async () => {
        server.respondWith('GET', 'https://sci-hub.ru/10.1037/a0023781', [
          403, { 'Content-Type': 'application/xml' }, '<html><body>Forbidden</body></html>',
        ])
        browser.currentURI.spec = 'https://sci-hub.ru/10.1037/a0023781'
        sendQuery.onFirstCall().rejects(new Error('Document replaced'))
        const task = Zotero.Scihub.updateItems([regularItem1])
        await clock.tickAsync(2000)
        await task
        expect(attachmentSpy.calledOnce).to.be.true
        expect(openViewer.calledOnce).to.be.true
      })

      it('ignores unrelated pages and cancels when the user closes the window', async () => {
        browser.currentURI.spec = 'https://example.org/captcha'
        const task = Zotero.Scihub.updateItems([captchaItem, regularItem1])
        await clock.tickAsync(1000)
        browser.currentURI.spec = 'https://sci-hub.ru/unrelated'
        await clock.tickAsync(1000)
        viewer.closed = true
        await clock.tickAsync(1000)
        await task
        expect(sendQuery.notCalled).to.be.true
        expect(attachmentSpy.notCalled).to.be.true
        expect(clock.countTimers()).to.equal(0)
      })

      it('times out even when the viewer does not respond', async () => {
        sendQuery.returns(new Promise(() => undefined))
        const task = Zotero.Scihub.updateItems([captchaItem])
        await clock.tickAsync(180000)
        await task
        expect(attachmentSpy.notCalled).to.be.true
        expect(clock.countTimers()).to.equal(0)
      })

      it('stops waiting on plugin shutdown', async () => {
        const task = Zotero.Scihub.updateItems([captchaItem])
        await clock.tickAsync(500)
        Zotero.Scihub.shutdown()
        await clock.tickAsync(500)
        await task
        expect(sendQuery.notCalled).to.be.true
        expect(attachmentSpy.notCalled).to.be.true
        expect(clock.countTimers()).to.equal(0)
      })

      it('supports a viewer with a directly readable document', async () => {
        viewer.document.querySelector = () => ({
          currentURI: browser.currentURI,
          contentDocument: new DOMParser().parseFromString(pdfPage, 'text/html'),
        })
        const task = Zotero.Scihub.updateItems([captchaItem])
        await clock.tickAsync(1000)
        await task
        expect(attachmentSpy.calledOnce).to.be.true
        expect(viewer.close.calledOnce).to.be.true
      })

      it('does not attach a second PDF if another download finishes first', async () => {
        const item: typeof captchaItem = Object.create(captchaItem)
        const task = Zotero.Scihub.updateItems([item])
        await clock.tickAsync(500)
        item.getAttachments = () => itemWithPdf.getAttachments()
        await clock.tickAsync(500)
        await task
        expect(attachmentSpy.notCalled).to.be.true
      })

      it('does not reopen verification on a PDF import error', async () => {
        attachmentSpy.restore()
        attachmentSpy = stub(Zotero.Attachments, 'importFromURL').rejects(new Error('403 Forbidden'))
        const task = Zotero.Scihub.updateItems([captchaItem])
        await clock.tickAsync(1000)
        await task
        expect(attachmentSpy.calledOnce).to.be.true
        expect(progressWindowSpy.calledWith('Error')).to.be.true
        expect(openViewer.calledOnce).to.be.true
      })
    })
  })
})
