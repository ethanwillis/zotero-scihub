export abstract class UrlUtil {
  public static urlToHttps(url: string): URL {
    // Default to the secure connection for fetching PDFs
    // Handles special case if URL starts with "//"
    const safeUrl = new URL(url.replace(/^\/\//, 'https://'))
    safeUrl.protocol = 'https'
    return safeUrl
  }

  // The DOI in a field which may hold "10.1/x", "doi:10.1/x" or "https://doi.org/10.1/x".
  // Null for any other web address, even one which mentions doi.org
  public static parseDoi(rawDoi: string): string | null {
    if (!/^https?:/i.test(rawDoi.trim())) return rawDoi.trim().replace(/^doi:\s*/i, '') || null
    let url: URL
    try {
      url = new URL(rawDoi.trim())
    } catch {
      return null
    }
    if (!/^(dx\.|www\.)?doi\.org$/i.test(url.hostname)) return null
    const path = url.pathname.slice(1)
    try {
      return decodeURIComponent(path) || null
    } catch {
      return path
    }
  }

  // The page of a DOI on a site which takes it as its path (Sci-Hub, Sci-Net).
  // "#" and "?" are valid in a DOI, such as 10.1002/(SICI)1097-0258(19980815/30)17:15/16<1661::AID-SIM968>3.0.CO;2-#
  public static doiPage(doi: string, baseUrl: string): URL {
    return new URL(doi.replace(/[%?#]/g, encodeURIComponent), baseUrl)
  }

  public static extractFileNameFromUrl(url: URL): string | null {
    // Keeps the last token of the pathname supposing it is filename, eg
    // https://example.com/path/<filename.pdf>?params
    return url.pathname.split('/').pop() || null
  }
}
