// A PDF with a white postcard on green and optional solid-color pages.
// Rendering tests should depend on the built-in viewer, not the availability
// of the OS print service while the CI desktop starts up.
export function postcardPDF({ field = false, padding = 0, extraPages = [] as string[] } = {}) {
  const commands = [
    '0.043 0.561 0.451 rg 0 0 612 792 re f',
    '1 1 1 rg 95 350 422 202 re f',
    '0.055 0.23 0.19 rg BT /Font1 28 Tf 129 480 Td (A postcard from Rome) Tj ET',
    '0.043 0.561 0.451 rg 129 428 299 1 re f 129 402 244 1 re f',
    '',
  ].join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R ' + (field ? '/AcroForm 6 0 R ' : '') + '>>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /Font1 4 0 R >> >> /Contents 5 0 R ' +
      (field ? '/Annots [7 0 R] ' : '') +
      '>>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(commands) + ' >>\nstream\n' + commands + 'endstream',
  ]
  if (field)
    objects.push(
      '<< /Fields [7 0 R] /NeedAppearances true /DR << /Font << /Font1 4 0 R >> >> /DA (/Font1 20 Tf 0 g) >>',
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Recipient) /P 3 0 R /Rect [129 431 480 475] /F 4 /V () >>',
    )
  if (extraPages.length) {
    const pages = ['3 0 R']
    for (const rgb of extraPages) {
      const body = rgb + ' rg 0 0 612 792 re f\n'
      const id = objects.length + 1
      pages.push(id + ' 0 R')
      objects.push(
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents ' +
          (id + 1) +
          ' 0 R >>',
        '<< /Length ' + Buffer.byteLength(body) + ' >>\nstream\n' + body + 'endstream',
      )
    }
    objects[1] = '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.join(' ') + '] >>'
  }
  if (padding)
    objects.push('<< /Length ' + padding + ' >>\nstream\n' + ' '.repeat(padding) + '\nendstream')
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
