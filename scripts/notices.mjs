import { readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { writeCredits } from './credits.mjs'

// Follow actual esbuild inputs, including transitive dependencies. Runtime
// packages outside the bundle are tracked separately by npm's lock file.
export async function writeNotices(results) {
  const { packages } = JSON.parse(await readFile('package-lock.json', 'utf8'))
  const modules = Object.keys(packages).filter((path) => path.startsWith('node_modules/'))
  // esbuild resolves symlinks. When multiple checkouts share a dependency
  // directory, translate that real path back to the lockfile's spelling.
  const root = await realpath('node_modules')
  const inputs = new Set(
    results.flatMap((r) =>
      Object.keys(r.metafile.inputs).map((file) => {
        if (file.startsWith('node_modules/')) return file
        const name = relative(root, file).split(sep).join('/')
        return name.startsWith('../') ? file : 'node_modules/' + name
      }),
    ),
  )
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
        /^(?:licen[cs]e|copying|notice|thirdpartynotices)(?:[.\-_].*)?$/i.test(file),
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
  const notices = [
    'Chromium Credits styles and internal page icons\n' +
      'https://github.com/chromium/chromium/blob/main/components/webui/about/resources/about_credits.css\n' +
      'Built-in Profile avatars and labels from Chromium 156.0.8078.159\n' +
      'https://github.com/chromium/chromium/blob/156.0.8078.159/components/vector_icons/account_circle.icon\n' +
      'https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/app/theme/webui_theme_resources.grd\n' +
      'https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/app/profiles_strings.grdp\n' +
      'Favicons from Chromium 156.0.8078.159\n' +
      'https://github.com/chromium/chromium/tree/156.0.8078.159/ui/resources\n' +
      'https://github.com/chromium/chromium/tree/156.0.8078.159/components/resources\n' +
      'https://github.com/chromium/chromium/tree/156.0.8078.159/chrome/app/theme\n' +
      'https://github.com/chromium/chromium/tree/156.0.8078.159/extensions/browser/resources\n' +
      (await readFile('assets/credits/LICENSE', 'utf8')),
    'OpenAI glyph from Simple Icons 13.21.0 (CC0)\nhttps://github.com/simple-icons/simple-icons/blob/13.21.0/icons/openai.svg\nBrand names and trademarks belong to their respective owners.',
    'Setup and Getting Started photographs, used under the Pexels License (https://www.pexels.com/license/)\n' +
      'Josh Sorenson, High-angle View of Beach and Houses, https://www.pexels.com/photo/1034804/\n' +
      'K, Modern Interior with Lamps and Glass Walls, https://www.pexels.com/photo/19085076/\n' +
      'Abenezer Muluken, Modern Architectural Pathway with Trimmed Hedges, https://www.pexels.com/photo/36713682/\n' +
      'Vincent Rivaud, A Swimming Pool at the Bab Al Nojoum Bateen Liwa Resort in Adu Dhabi, https://www.pexels.com/photo/21856166/\n' +
      'JIMENA C.C, Beautiful Blue Sky with Fluffy Clouds, https://www.pexels.com/photo/36700745/\n' +
      'Bilal Mansuri, Photo of a Kitchen, https://www.pexels.com/photo/13722878/\n' +
      'Chris Flaten, A Stack of Bowls, https://www.pexels.com/photo/5514833/\n' +
      'Cem Nisan, Minimalist Handmade Ceramic Bowls on Wooden Surface, https://www.pexels.com/photo/29312155/\n' +
      'Sami Aksu, Glass Window on Concrete Wall, https://www.pexels.com/photo/11109953/\n' +
      'Steve Pancrate, A Concrete Building Under the Blue Sky, https://www.pexels.com/photo/4328661/\n' +
      'Pixabay, Upholstered Bed Near Cabinet, https://www.pexels.com/photo/262048/\n' +
      'Tobias Bjørkli, Brown Wooden House Near Trees, https://www.pexels.com/photo/2360673/\n' +
      'Ella Olsson, Close-Up Photo Of Stacked Brownies, https://www.pexels.com/photo/3026804/',
    'Gemoji emoji catalogue\nhttps://github.com/github/gemoji/tree/fadaeaf1f1a9be82b321316a6c5502e43138b2f6\n' +
      (await readFile('assets/emoji/LICENSE', 'utf8')),
    await readFile('assets/filters/NOTICE.txt', 'utf8'),
    'Chromium page menu translations and Settings icons\n' +
      'Settings icons copyright 2024 and 2026 The Chromium Authors\n' +
      'https://chromium.googlesource.com/chromium/src/+/156.0.8078.159/\n' +
      (await readFile('assets/page-menu/LICENSE', 'utf8')),
    'JSON Formatter styles\nhttps://github.com/callumlocke/json-formatter/tree/0e71cdcf4c0d6eb32b83374160822f245568a014\n' +
      (await readFile('assets/json-formatter/LICENSE', 'utf8')),
    'Open Screen Cast, Eureka and Cast CRL public root certificates\nhttps://chromium.googlesource.com/openscreen/+/refs/heads/main/cast/common/certificate/\n' +
      (await readFile('assets/cast/LICENSE', 'utf8')),
    ...entries,
  ]
  await writeCredits(notices)
  await writeFile(
    'dist/THIRD-PARTY-NOTICES.txt',
    [heading, ...notices].join('\n\n' + '-'.repeat(72) + '\n\n') + '\n',
  )
}
