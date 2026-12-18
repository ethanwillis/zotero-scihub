import type { ZoteroItem, IZotero } from '../typings/zotero'
import { PdfUtil } from './pdfUtil'
import { UrlUtil } from './urlUtil'

declare const Zotero: IZotero

const PDF_CONTENT_TYPE = 'application/pdf'
// Zotero.HTTP.request times out after 30 s by default, short for a large PDF
const PDF_DOWNLOAD_TIMEOUT_MS = 120000

export abstract class ZoteroUtil {
  // Downloads the PDF and attaches it to the item, as Zotero.Attachments.importFromURL()
  // would (imported URL attachment, file named by the user's renaming settings), but
  // without its file type check, which rejects the PDFs Sci-Hub serves (see PdfUtil)
  public static async attachRemotePDFToItem(pdfUrl: URL, item: ZoteroItem): Promise<void> {
    const xhr = await Zotero.HTTP.request('GET', pdfUrl.href, {
      responseType: 'arraybuffer',
      noCache: true,
      timeout: PDF_DOWNLOAD_TIMEOUT_MS,
    })
    const pdf = PdfUtil.trimToHeader(new Uint8Array(xhr.response as ArrayBuffer))
    if (!pdf) throw new Error(`Not a PDF: ${pdfUrl}`)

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
