type Headers = Record<string, string[]>

// Change the disposition of the original response, without refetching
// a URL (possibly a POST, a redirect or a document generated just once).
// Preserve the server's full filename parameters and all other headers.
export function pdfAttachment(headers: Headers, status: number): Headers | undefined {
  if (status < 200 || status >= 300 || status === 204 || status === 205 || status === 206) return
  const keys = Object.keys(headers)
  const type = keys.filter((name) => name.toLowerCase() === 'content-type')
  if (type.length !== 1 || headers[type[0]].length !== 1) return
  const mime = headers[type[0]][0].split(';', 1)[0].trim().toLowerCase()
  if (mime !== 'application/pdf') return
  const names = keys.filter((name) => name.toLowerCase() === 'content-disposition')
  if (!names.length) return { ...headers, 'Content-Disposition': ['attachment'] }
  const key = names[0]
  if (names.length !== 1 || headers[key].length !== 1) return
  const value = headers[key][0]
  if (!/^\s*inline\s*(;|$)/i.test(value)) return
  return { ...headers, [key]: [value.replace(/^\s*inline/i, 'attachment')] }
}
