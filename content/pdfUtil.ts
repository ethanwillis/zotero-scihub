const PDF_HEADER = new TextEncoder().encode('%PDF-')
// PDF readers accept the header anywhere in the first 1024 bytes (PDF 1.7, annex H.3)
const HEADER_SEARCH_LIMIT = 1024

export abstract class PdfUtil {
  // Returns the file from its "%PDF-" header on, or null if it is not a PDF.
  // Sci-Hub serves PDFs with a newline before the header, which Zotero's own
  // file type check rejects since it expects the header at offset 0
  public static trimToHeader(data: Uint8Array): Uint8Array | null {
    const lastStart = Math.min(data.length, HEADER_SEARCH_LIMIT) - PDF_HEADER.length
    for (let start = 0; start <= lastStart; start++) {
      if (PDF_HEADER.every((byte, offset) => data[start + offset] === byte)) {
        return start === 0 ? data : data.subarray(start)
      }
    }
    return null
  }

  // Normalises an XHR body (ArrayBuffer in Zotero, possibly a string in tests) to bytes
  public static toBytes(response: unknown): Uint8Array {
    if (response instanceof ArrayBuffer) return new Uint8Array(response)
    if (ArrayBuffer.isView(response)) {
      const view = response
      return new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    }
    // Binary strings from XHR hold one byte per character (Latin-1)
    if (typeof response === 'string') return Uint8Array.from(response, char => char.charCodeAt(0))
    return new Uint8Array(0)
  }
}
