// The PDF file itself could not be downloaded (storage node error, timeout, or not a PDF).
// Unlike a captcha, this only affects the current item, so the batch can go on
export class PdfDownloadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PdfDownloadError'
    Object.setPrototypeOf(this, PdfDownloadError.prototype)
  }
}

// The storage node answered 5xx (e.g. 502/503/504), did not answer, or timed out.
// Sci-Hub picks a storage backend per page load, so reloading the DOI page may give a working node
export class PdfStorageUnavailableError extends PdfDownloadError {
  constructor(message: string) {
    super(message)
    this.name = 'PdfStorageUnavailableError'
    Object.setPrototypeOf(this, PdfStorageUnavailableError.prototype)
  }
}
