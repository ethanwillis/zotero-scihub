import type { ZoteroItem, IZotero } from '../typings/zotero'
import { PdfDownloadError, PdfStorageUnavailableError } from './pdfDownloadError'
import { PdfUtil } from './pdfUtil'
import { UrlUtil } from './urlUtil'

declare const Zotero: IZotero

const PDF_CONTENT_TYPE = 'application/pdf'
const USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 11_3_1 like Mac OS X) AppleWebKit/603.1.30 (KHTML, like Gecko) Version/10.0 Mobile/14E304 Safari/602.1'
// Only the first bytes are needed to see whether the storage node answers and serves a PDF
const PROBE_RANGE = 'bytes=0-1023'
// A dead Sci-Hub storage node can take a minute to answer 504: give up on it after this
const PROBE_TIMEOUT_MS = 20000
// Zotero.HTTP.request times out after 30 s by default, short for a large PDF
const PDF_DOWNLOAD_TIMEOUT_MS = 120000
const HTTP_OK = 200
const HTTP_PARTIAL_CONTENT = 206
const HTTP_SERVER_ERROR = 500
const HTTP_NOT_FOUND = 404
const HTTP_RANGE_NOT_SATISFIABLE = 416

interface PdfProbe {
  // The whole file, when the server ignored the Range header and sent it with a 200
  completePdf: Uint8Array | null
}

export abstract class ZoteroUtil {
  // Downloads the PDF and attaches it to the item, as Zotero.Attachments.importFromURL()
  // would (imported URL attachment, file named by the user's renaming settings).
  //
  // importFromURL() is not used because Zotero.HTTP.download() retries 5xx answers with
  // backoff, so a Sci-Hub storage node answering 504 holds the sequential batch for a long
  // time, and because its file type check rejects PDFs served with a leading newline.
  // Instead the node is probed with a short, bounded ranged GET (no retries), and the file
  // is downloaded with a single request that does not retry 5xx either.
  //
  // Throws PdfStorageUnavailableError on 5xx, no response or timeout, PdfDownloadError otherwise
  public static async attachRemotePDFToItem(pdfUrl: URL, item: ZoteroItem): Promise<void> {
    const probe = await ZoteroUtil.probePdf(pdfUrl)
    const data = probe.completePdf ?? await ZoteroUtil.downloadPdf(pdfUrl)
    const pdf = PdfUtil.trimToHeader(data)
    if (!pdf) {
      Zotero.debug(`scihub: "${pdfUrl}" did not return a PDF`)
      throw new PdfDownloadError(`Not a PDF: ${pdfUrl}`)
    }

    const title = item.getField('title')
    const filename = ZoteroUtil.getPdfFileName(item, pdfUrl, title)
    const directory = await Zotero.Attachments.createTemporaryStorageDirectory()
    try {
      const file = directory.clone()
      file.append(filename)
      await Zotero.File.putContentsAsync(file, new Blob([pdf]))
      // Moves the directory into the attachment's storage location
      await Zotero.Attachments.createURLAttachmentFromTemporaryStorageDirectory({
        directory: directory.path,
        libraryID: item.libraryID,
        parentItemID: item.id,
        title,
        filename,
        url: pdfUrl.href,
        contentType: PDF_CONTENT_TYPE,
      })
    } catch (error) {
      try {
        if (directory.exists()) directory.remove(true)
      } catch (cleanupError) {
        Zotero.debug(`scihub: cannot remove "${directory.path}": ${cleanupError}`)
      }
      throw error
    }
    Zotero.debug(`scihub: attached "${pdfUrl}" to "${title}" as "${filename}"`)
  }

  private static async probePdf(pdfUrl: URL): Promise<PdfProbe> {
    const xhr = await ZoteroUtil.requestPdf(pdfUrl, PROBE_TIMEOUT_MS, { Range: PROBE_RANGE })
    const status = xhr.status
    if (status === HTTP_OK || status === HTTP_PARTIAL_CONTENT) {
      const bytes = PdfUtil.toBytes(xhr.response)
      if (!PdfUtil.trimToHeader(bytes)) {
        const contentType = xhr.getResponseHeader('Content-Type') ?? ''
        Zotero.debug(`scihub: "${pdfUrl}" answered ${status} without a PDF header (Content-Type: ${contentType})`)
        throw new PdfDownloadError(`Not a PDF: ${pdfUrl}`)
      }
      // 200 to a ranged request: the server ignored Range and sent the whole file
      return { completePdf: status === HTTP_OK ? bytes : null }
    }
    if (status === HTTP_RANGE_NOT_SATISFIABLE) {
      // Tiny file or Range refused: let the full download decide
      return { completePdf: null }
    }
    ZoteroUtil.throwForStatus(pdfUrl, xhr)
  }

  private static async downloadPdf(pdfUrl: URL): Promise<Uint8Array> {
    const xhr = await ZoteroUtil.requestPdf(pdfUrl, PDF_DOWNLOAD_TIMEOUT_MS)
    if (xhr.status === HTTP_OK) return PdfUtil.toBytes(xhr.response)
    ZoteroUtil.throwForStatus(pdfUrl, xhr)
  }

  private static async requestPdf(pdfUrl: URL, timeout: number, headers: Record<string, string> = {}): Promise<XMLHttpRequest> {
    try {
      return await Zotero.HTTP.request('GET', pdfUrl.href, {
        responseType: 'arraybuffer',
        noCache: true,
        // Any status is handed back instead of thrown, so 5xx answers are not retried by Zotero
        successCodes: false,
        // Belt and braces: never spend time retrying 429/5xx on a storage node
        errorDelayMax: 0,
        timeout,
        headers: { 'User-Agent': USER_AGENT, ...headers },
      })
    } catch (error) {
      // Timeouts (Zotero.HTTP.TimeoutException) and dropped connections reject the promise
      Zotero.debug(`scihub: cannot download "${pdfUrl}": ${error instanceof Error ? error.message : String(error)}`)
      throw new PdfStorageUnavailableError(`Cannot download ${pdfUrl}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  private static throwForStatus(pdfUrl: URL, xhr: XMLHttpRequest): never {
    const status = xhr.status
    Zotero.debug(`scihub: "${pdfUrl}" answered ${status} ${xhr.statusText}`)
    // 0: no response; 404: this storage node no longer has the file, another one may
    if (status === 0 || status === HTTP_NOT_FOUND || status >= HTTP_SERVER_ERROR) {
      throw new PdfStorageUnavailableError(`PDF storage answered ${status} for ${pdfUrl}`)
    }
    throw new PdfDownloadError(`PDF download failed with ${status} for ${pdfUrl}`)
  }

  private static getPdfFileName(item: ZoteroItem, pdfUrl: URL, title: string): string {
    if (Zotero.Attachments.isRenameAllowedForType(PDF_CONTENT_TYPE, item.libraryID)) {
      return `${Zotero.Attachments.getFileBaseNameFromItem(item, { attachmentTitle: title })}.pdf`
    }
    // Renaming is disabled for PDFs: keep the name from the URL
    let fileName = UrlUtil.extractFileNameFromUrl(pdfUrl) ?? 'file'
    try {
      fileName = decodeURIComponent(fileName)
    } catch {
      // Malformed percent-encoding: keep the name as it is
    }
    return Zotero.File.getValidFileName(/\.pdf$/i.test(fileName) ? fileName : `${fileName}.pdf`)
  }

  // eslint-disable-next-line @typescript-eslint/no-magic-numbers
  public static showPopup(title: string, body: string, isError = false, timeout = 5): void {
    // Shows user-friendly Zotero popup
    const seconds = 1000
    const pw = new Zotero.ProgressWindow()
    if (isError) {
      pw.changeHeadline('Error', undefined, `Sci-Hub: ${title}`)
    } else {
      pw.changeHeadline(`Sci-Hub: ${title}`)
    }
    pw.addDescription(body)
    pw.show()
    pw.startCloseTimer(timeout * seconds)
  }
}
