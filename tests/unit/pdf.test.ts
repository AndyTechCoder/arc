import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pdfAttachment } from '../../src/shared/pdf'
import { settingsPages } from '../../src/shared/browserSettings'

test('PDF documents changes only the disposition of a complete inline PDF', () => {
  const headers = {
    'content-type': ['Application/PDF; charset=binary'],
    'Content-disposition': ['Inline; filename="Guide; 1.pdf"; filename*=UTF-8\'\'Guide%201.pdf'],
    'Content-Security-Policy': ["frame-ancestors 'none'"],
    'Referrer-Policy': ['no-referrer'],
  }
  assert.equal(settingsPages['content/pdfDocuments'], 'PDF documents')
  const result = pdfAttachment(headers, 200)
  assert.deepEqual(result, {
    ...headers,
    'Content-disposition': ['attachment; filename="Guide; 1.pdf"; filename*=UTF-8\'\'Guide%201.pdf'],
  })
  assert.ok(headers['Content-disposition'][0].startsWith('Inline;'))
  const unnamed = { 'Content-Type': ['application/pdf'] }
  assert.deepEqual(pdfAttachment(unnamed, 200), { ...unnamed, 'Content-Disposition': ['attachment'] })
})

test('non-PDFs, existing downloads, redirects, failures and ambiguous responses retain their headers', () => {
  const pdf = { 'Content-Type': ['application/pdf'] }
  for (const code of [100, 204, 205, 206, 301, 304, 400, 500])
    assert.equal(pdfAttachment(pdf, code), undefined)
  for (const headers of [
    {},
    { 'Content-Type': ['text/html'] },
    { 'Content-Type': ['application/pdf+xml'] },
    { 'Content-Type': ['text/plain', 'application/pdf'] },
    { ...pdf, 'content-TYPE': ['text/html'] },
    { ...pdf, 'Content-Disposition': ['attachment; filename="name.pdf"'] },
    { ...pdf, 'Content-Disposition': ['inline', 'attachment'] },
    { ...pdf, 'Content-Disposition': ['inlineX'] },
  ] as Record<string, string[]>[])
    assert.equal(pdfAttachment(headers, 200), undefined)
})
