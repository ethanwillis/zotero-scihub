/* eslint-disable @typescript-eslint/no-unused-expressions */
/* eslint-disable @typescript-eslint/no-magic-numbers */

import { expect } from 'chai'
import { spy, stub, FakeXMLHttpRequest, fakeServer } from 'sinon'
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
      attachmentSpy = spy(Zotero.Attachments, 'createURLAttachmentFromTemporaryStorageDirectory')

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
      // PDFs linked from the pages above and below; Sci-Hub serves them with a newline before the header
      for (const url of ['https://example.com/regular_item_1.pdf', 'https://example.com/doi_in_extra_item.pdf?param=val#tag',
        'https://example.com/doi_in_url_item.pdf', 'https://sci-net.xyz/storage/2024/paper.pdf', 'https://sci-net.xyz/storage/2024/paper.pdf#view=FitH']) {
        server.respondWith('GET', url, [200, { 'Content-Type': 'application/pdf' }, '\n%PDF-1.4'])
      }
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
      expect(attachmentSpy.firstCall.args[0].filename).to.equal('Renamed - regularItemTitle1.pdf')
      expect(attachmentSpy.firstCall.args[0].title).to.equal('regularItemTitle1')

      expect(attachmentSpy.secondCall.args[0].url).to.equal('https://example.com/doi_in_extra_item.pdf?param=val#tag')
      expect(attachmentSpy.secondCall.args[0].filename).to.equal('Renamed - DOIinExtraItemTitle.pdf')
      expect(attachmentSpy.secondCall.args[0].title).to.equal('DOIinExtraItemTitle')

      expect(attachmentSpy.thirdCall.args[0].url).to.equal('https://example.com/doi_in_url_item.pdf')
      expect(attachmentSpy.thirdCall.args[0].filename).to.equal('Renamed - DOIinUrlItemTitle.pdf')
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
      expect(attachmentSpy.firstCall.args[0].filename).to.equal('Renamed - regularItemTitle2.pdf')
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

    describe('PDF storage node failures', function() {
      // two 1 s delays between the three Sci-Hub attempts
      this.timeout(10000)
      const doiPage = (node: string) =>
        `<html><head><meta name="citation_pdf_url" content="/storage/${node}/regular_item_1.pdf"/></head><body></body></html>`

      it('reloads the Sci-Hub page when the PDF storage node answers 504 and attaches the PDF from the next node', async () => {
        let pageLoads = 0
        server.respondWith('GET', 'https://sci-hub.ru/10.1037/a0023781', xhr => {
          pageLoads++
          // first load is served by the broken moscow node, the reload by the working dace node
          xhr.respond(200, { 'Content-Type': 'application/xml' }, doiPage(pageLoads === 1 ? 'moscow' : 'dace'))
        })
        server.respondWith('GET', 'https://sci-hub.ru/storage/moscow/regular_item_1.pdf',
          [504, { 'Content-Type': 'text/html' }, '<html><body>504 Gateway Time-out</body></html>'])
        server.respondWith('GET', 'https://sci-hub.ru/storage/dace/regular_item_1.pdf',
          [200, { 'Content-Type': 'application/pdf' }, '%PDF-1.5'])

        await Zotero.Scihub.updateItems([regularItem1])

        expect(pageLoads).to.equal(2)
        expect(attachmentSpy.calledOnce).to.be.true
        expect(attachmentSpy.firstCall.args[0].url).to.equal('https://sci-hub.ru/storage/dace/regular_item_1.pdf')
        expect(progressWindowSpy.calledWith('Error')).to.be.false
      })

      it('retries a storage node that times out', async () => {
        let pageLoads = 0
        server.respondWith('GET', 'https://sci-hub.ru/10.1037/a0023781', xhr => {
          pageLoads++
          xhr.respond(200, { 'Content-Type': 'application/xml' }, doiPage(pageLoads === 1 ? 'moscow' : 'dace'))
        })
        server.respondWith('GET', 'https://sci-hub.ru/storage/dace/regular_item_1.pdf',
          [200, { 'Content-Type': 'application/pdf' }, '%PDF-1.5'])
        const fakeRequest = Zotero.HTTP.request.bind(Zotero.HTTP)
        const requestStub = stub(Zotero.HTTP, 'request').callsFake((method, url, options) => {
          if (url.includes('/storage/moscow/')) {
            const timeout = new Error(`HTTP request to ${url} timed out after 20000 ms`)
            timeout.name = 'TimeoutException'
            return Promise.reject(timeout)
          }
          return fakeRequest(method as string, url as string, options as Parameters<typeof fakeRequest>[2])
        })

        try {
          await Zotero.Scihub.updateItems([regularItem1])
        } finally {
          requestStub.restore()
        }

        expect(pageLoads).to.equal(2)
        expect(attachmentSpy.calledOnce).to.be.true
        expect(attachmentSpy.firstCall.args[0].url).to.equal('https://sci-hub.ru/storage/dace/regular_item_1.pdf')
      })

      it('falls back to Sci-Net when the Sci-Hub storage node keeps answering 504', async () => {
        let pageLoads = 0
        server.respondWith('GET', 'https://sci-hub.ru/10.1037/a0023781', xhr => {
          pageLoads++
          xhr.respond(200, { 'Content-Type': 'application/xml' }, doiPage('moscow'))
        })
        server.respondWith('GET', 'https://sci-hub.ru/storage/moscow/regular_item_1.pdf',
          [504, { 'Content-Type': 'text/html' }, '504 Gateway Time-out'])
        server.respondWith('GET', 'https://sci-net.xyz/10.1037/a0023781', [
          200, { 'Content-Type': 'application/xml' },
          '<html><body><div class="pdf"><iframe src="/storage/2024/paper.pdf"></iframe></div></body></html>',
        ])

        await Zotero.Scihub.updateItems([regularItem1])

        expect(pageLoads).to.equal(3)
        expect(attachmentSpy.calledOnce).to.be.true
        expect(attachmentSpy.firstCall.args[0].url).to.equal('https://sci-net.xyz/storage/2024/paper.pdf')
      })

      it('persistent 504: skips the item without a captcha alert and continues with the next item', async () => {
        const openInViewerSpy = spy(Zotero, 'openInViewer')
        const alertStub = stub(Zotero, 'alert')
        const openAccessStub = stub(Zotero.Attachments, 'addAvailableFile').resolves(false)
        let pageLoads = 0
        // regularItem1: Sci-Hub always points to the broken moscow node
        server.respondWith('GET', 'https://sci-hub.ru/10.1037/a0023781', xhr => {
          pageLoads++
          xhr.respond(200, { 'Content-Type': 'application/xml' }, doiPage('moscow'))
        })
        server.respondWith('GET', 'https://sci-hub.ru/storage/moscow/regular_item_1.pdf',
          [504, { 'Content-Type': 'text/html' }, '504 Gateway Time-out'])
        // regularItem2 follows and is served by a working node
        server.respondWith('GET', 'https://sci-hub.ru/10.1119/1.2805241',
          [200, { 'Content-Type': 'application/xml' }, doiPage('dace').replace('regular_item_1', 'regular_item_2')])
        server.respondWith('GET', 'https://sci-hub.ru/storage/dace/regular_item_2.pdf',
          [200, { 'Content-Type': 'application/pdf' }, '%PDF-1.5'])

        try {
          await Zotero.Scihub.updateItems([regularItem1, regularItem2])
        } finally {
          openAccessStub.restore()
        }

        expect(pageLoads).to.equal(3)
        // Sci-Net and the open-access lookup were tried for the failed item
        expect(openAccessStub.calledOnceWith(regularItem1)).to.be.true
        // no captcha alert, no page opened
        expect(alertStub.notCalled).to.be.true
        expect(openInViewerSpy.notCalled).to.be.true
        // an error popup for the failed item, and the second item got its PDF
        expect(progressWindowSpy.calledWith('Error')).to.be.true
        expect(attachmentSpy.calledOnce).to.be.true
        expect(attachmentSpy.firstCall.args[0].url).to.equal('https://sci-hub.ru/storage/dace/regular_item_2.pdf')
        expect(attachmentSpy.firstCall.args[0].parentItemID).to.equal(regularItem2.id)

        openInViewerSpy.restore()
        alertStub.restore()
      })
    })

    it('captcha redirects user and stops execution', async () => {
      const openInViewerSpy = spy(Zotero, 'openInViewer')
      const alertStub = stub(Zotero, 'alert')

      // captachItem has weird response
      await Zotero.Scihub.updateItems([captchaItem, regularItem1])

      expect(openInViewerSpy.calledOnce).to.be.true
      expect(attachmentSpy.notCalled).to.be.true

      openInViewerSpy.restore()
      alertStub.restore()
    })
  })
})
