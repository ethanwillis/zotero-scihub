/* eslint-disable @typescript-eslint/no-unused-expressions */
/* eslint-disable @typescript-eslint/no-magic-numbers */
import { PdfUtil } from '../content/pdfUtil'
import { expect } from 'chai'

const encode = (text: string) => new TextEncoder().encode(text)
const decode = (data: Uint8Array | null) => data && new TextDecoder().decode(data)

describe('PdfUtil test', () => {
  describe('trimToHeader', () => {
    it('keeps a PDF that starts with its header as is', () => {
      const data = encode('%PDF-1.4\n%âãÏÓ')
      expect(PdfUtil.trimToHeader(data)).to.equal(data)
    })

    it('drops the bytes before the header, such as the newline Sci-Hub adds', () => {
      expect(decode(PdfUtil.trimToHeader(encode('\n%PDF-1.4\r\n%')))).to.equal('%PDF-1.4\r\n%')
      expect(decode(PdfUtil.trimToHeader(encode('\r\n  %PDF-1.7')))).to.equal('%PDF-1.7')
    })

    it('rejects HTML pages and empty bodies', () => {
      expect(PdfUtil.trimToHeader(encode('<html><body>Вы робот?</body></html>'))).to.be.null
      expect(PdfUtil.trimToHeader(encode('   '))).to.be.null
      expect(PdfUtil.trimToHeader(new Uint8Array(0))).to.be.null
    })

    it('only looks for the header in the first 1024 bytes', () => {
      expect(decode(PdfUtil.trimToHeader(encode(`${' '.repeat(1019)}%PDF-`)))).to.equal('%PDF-')
      expect(PdfUtil.trimToHeader(encode(`${' '.repeat(1020)}%PDF-`))).to.be.null
    })
  })
})
