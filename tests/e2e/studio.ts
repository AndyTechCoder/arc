import type { Desktop } from './browser'

export async function addStudioProfile(d: Desktop) {
  const main = d.page
  // Set up a separate Work partition through the sidebar transaction.
  // Relaunch so this shell reads the committed snapshot as well.
  await main.evaluate(async () => {
    const { revision, data } = await window.arc.request('bootstrap', undefined)
    const profile = { ...data.profiles[0], id: crypto.randomUUID(), name: 'Studio', favorites: [] }
    window.arc.commit(revision, [
      { op: 'add', path: ['profiles', 1], value: profile },
      { op: 'replace', path: ['spaces', 1, 'profileId'], value: profile.id },
    ])
  })
  await d.restart()
}
