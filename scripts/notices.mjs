import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Follow actual esbuild inputs, including transitive dependencies. Runtime
// packages outside the bundle are tracked separately by npm's lock file.
export async function writeNotices(results) {
  const { packages } = JSON.parse(await readFile('package-lock.json', 'utf8'))
  const modules = Object.keys(packages).filter((path) => path.startsWith('node_modules/'))
  const inputs = new Set(results.flatMap((r) => Object.keys(r.metafile.inputs)))
  const included = modules.filter(
    (path) =>
      !packages[path].dev ||
      path === 'node_modules/electron' ||
      path === 'node_modules/node-api-headers' ||
      path === 'node_modules/@browsermt/bergamot-translator' ||
      [...inputs].some(
        (file) => file.startsWith(path + '/') && !file.slice(path.length).includes('/node_modules/'),
      ),
  )
  const entries = await Promise.all(
    included.sort().map(async (path) => {
      const { name, version, license } = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'))
      const licenses = (await readdir(path)).filter((file) =>
        /^(?:licen[cs]e|copying|notice)(?:[.\-_].*)?$/i.test(file),
      )
      const texts = await Promise.all(licenses.sort().map((file) => readFile(join(path, file), 'utf8')))
      const link = 'https://www.npmjs.com/package/' + name + '/v/' + version
      const sources = packages[path].resolved
      return [
        name + ' ' + version + ' (' + (license || packages[path].license || 'see package') + ')',
        link,
        sources,
        ...(name === '@browsermt/bergamot-translator'
          ? [
              'Unmodified translation worker and WebAssembly',
              'Source: https://github.com/browsermt/bergamot-translator/tree/4917c11',
              'License: https://www.mozilla.org/MPL/2.0/',
            ]
          : []),
        ...texts.map((s) => s.trim()),
      ]
        .filter(Boolean)
        .join('\n')
    }),
  )
  const heading =
    'Third-party software in Arc Rebuilt\n\nSource packages for these dependencies are available at the respective links below. See also the Electron and Chromium notices distributed with the desktop application.'
  await writeFile(
    'dist/THIRD-PARTY-NOTICES.txt',
    [
      heading,
      'OpenAI glyph from Simple Icons 13.21.0 (CC0)\nhttps://github.com/simple-icons/simple-icons/blob/13.21.0/icons/openai.svg\nBrand names and trademarks belong to their respective owners.',
      'Getting Started photographs, used under the Pexels License (https://www.pexels.com/license/)\n' +
        'Pixabay, Upholstered Bed Near Cabinet, https://www.pexels.com/photo/262048/\n' +
        'Tobias Bjørkli, Brown Wooden House Near Trees, https://www.pexels.com/photo/2360673/\n' +
        'Ella Olsson, Close-Up Photo Of Stacked Brownies, https://www.pexels.com/photo/3026804/',
      await readFile('assets/filters/NOTICE.txt', 'utf8'),
      'Open Screen Cast, Eureka and Cast CRL public root certificates\nhttps://chromium.googlesource.com/openscreen/+/refs/heads/main/cast/common/certificate/\n' +
        (await readFile('assets/cast/LICENSE', 'utf8')),
      ...entries,
    ].join('\n\n' + '-'.repeat(72) + '\n\n') + '\n',
  )
}
