// A one-page PDF with an edge-to-edge green field and a white postcard.
// Rendering tests should depend on the built-in viewer, not the availability
// of the OS print service while the CI desktop starts up.
export function postcardPDF() {
  const commands = [
    '0.043 0.561 0.451 rg 0 0 612 792 re f',
    '1 1 1 rg 95 350 422 202 re f',
    '0.055 0.23 0.19 rg BT /Font1 28 Tf 129 480 Td (A postcard from Rome) Tj ET',
    '0.043 0.561 0.451 rg 129 428 299 1 re f 129 402 244 1 re f',
    '',
  ].join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /Font1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(commands) + ' >>\nstream\n' + commands + 'endstream',
  ]
  let file = '%PDF-1.4\n'
  const table = ['0000000000 65535 f ']
  for (const [index, body] of objects.entries()) {
    table.push(String(Buffer.byteLength(file)).padStart(10, '0') + ' 00000 n ')
    file += index + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const offset = Buffer.byteLength(file)
  file += 'xref\n0 ' + table.length + '\n' + table.join('\n') + '\n'
  file += 'trailer\n<< /Size ' + table.length + ' /Root 1 0 R >>\nstartxref\n' + offset + '\n%%EOF\n'
  return Buffer.from(file)
}
