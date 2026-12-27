import { addStudioProfile } from './studio'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Desktop } from './browser'

export async function notebook(
  d: Desktop,
  secondProfile = false,
  worker?: string,
  search: boolean | 'groups' | string[] = false,
) {
  await d.skip()
  if (secondProfile) await addStudioProfile(d)
  const directory = join(d.profile, 'Notebook')
  await mkdir(directory)
  if (worker) await writeFile(join(directory, 'worker.js'), worker)
  await writeFile(
    join(directory, 'start.html'),
    '<!doctype html><title>Notebook welcome</title><p>Notebook setup</p><input>',
  )
  await writeFile(
    join(directory, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Notebook',
      version: '1.0',
      permissions: Array.isArray(search)
        ? search
        : search === 'groups'
          ? ['tabs', 'tabGroups']
          : search
            ? ['tabs', 'search']
            : ['tabs'],
      options_ui: { page: 'options.html', open_in_tab: false },
      background: worker ? { service_worker: 'worker.js' } : undefined,
    }),
  )
  await writeFile(
    join(directory, 'options.html'),
    '<!doctype html><title>Notebook</title><p>Notebook settings</p>',
  )
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, directory)
  const profileId = (await d.snapshot()).profiles[0].id
  const id = await d.page.evaluate(async (profileId) => {
    const list = await window.arc.request('extensions', { op: 'add', profileId })
    return list.find((item) => item.name === 'Notebook')!.id
  }, profileId)
  await d.open()
  await d.ready('Hotel de Russie')
  const opening = d.app.waitForEvent('window')
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'options', profileId, id }),
    { profileId, id },
  )
  const options = await opening
  await expect(options.getByText('Notebook settings')).toBeVisible()
  return options
}
