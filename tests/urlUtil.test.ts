/* eslint-disable @typescript-eslint/no-unused-expressions */
import { UrlUtil } from '../content/urlUtil'
import { expect } from 'chai'

describe('UrlUtil test', () => {
  describe('urlToHttps', () => {
    it('converts url string to URL object with https protocol', () => {
      const url = UrlUtil.urlToHttps('http://example.com')
      expect(url.href).to.equal('https://example.com/')
    })

    it('converts to https even if protocol is not set', () => {
      const url = UrlUtil.urlToHttps('//example.com')
      expect(url.href).to.equal('https://example.com/')
    })

    it('keeps https as is', () => {
      const url = UrlUtil.urlToHttps('https://example.com')
      expect(url.href).to.equal('https://example.com/')
    })
  })

  describe('parseDoi', () => {
    it('reads the forms a DOI is written in', () => {
      for (const raw of ['10.1/x', ' doi:10.1/x ', 'DOI: 10.1/x', 'https://doi.org/10.1/x', 'http://dx.doi.org/10.1%2Fx?nosfx=y']) {
        expect(UrlUtil.parseDoi(raw)).to.equal('10.1/x')
      }
    })

    it('finds none in other addresses, even if they mention doi.org', () => {
      expect(UrlUtil.parseDoi('')).to.be.null
      expect(UrlUtil.parseDoi('https://doi.org/')).to.be.null
      expect(UrlUtil.parseDoi('https://journal.example/article/view/55?ref=https://doi.org/10.1/x')).to.be.null
    })
  })

  describe('doiPage', () => {
    it('keeps the characters of the DOI which have a meaning in an address', () => {
      expect(UrlUtil.doiPage('10.1002/a<1::AID-B2>3.0.CO;2-#', 'https://sci-hub.ru/').href)
        .to.equal('https://sci-hub.ru/10.1002/a%3C1::AID-B2%3E3.0.CO;2-%23')
      expect(UrlUtil.doiPage('10.1/a?b%c', 'https://sci-hub.ru/').href).to.equal('https://sci-hub.ru/10.1/a%3Fb%25c')
    })
  })

  describe('extractFileNameFromUrl', () => {
    it('returns the last part of the path', () => {
      const url = new URL('http://example.com/long/ass/path/filename.pdf?param=val#section')
      const filename = UrlUtil.extractFileNameFromUrl(url)
      expect(filename).to.equal('filename.pdf')
    })

    it('is undefined if no filename is present', () => {
      const url = new URL('http://example.com')
      const filename = UrlUtil.extractFileNameFromUrl(url)
      expect(filename).to.be.null
    })
  })
})
