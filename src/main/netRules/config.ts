import type { Resource } from './lists'

// Enabled IDs and individually disabled rules are the only state we
// retain outside Chromium. A new package version gets its new defaults.
export type Selection = {
  version: string
  path: string
  lists: { id: string; enabled: boolean; disabled?: number[] }[]
}
const names = (input: unknown) =>
  Array.isArray(input) ? input.filter((i): i is string => typeof i === 'string') : []

export function declarations(manifest: Record<string, unknown>, saved?: Selection) {
  const permissions = names(manifest.permissions)
  if (
    manifest.manifest_version !== 3 ||
    (!permissions.includes('declarativeNetRequest') &&
      !permissions.includes('declarativeNetRequestWithHostAccess'))
  )
    return
  const hosts = permissions.includes('declarativeNetRequest')
    ? undefined
    : names(manifest.host_permissions)
  const dnr = manifest.declarative_net_request as { rule_resources?: unknown } | undefined
  const resources = dnr?.rule_resources
  const sets: Resource[] = []
  if (Array.isArray(resources))
    for (const item of resources.slice(0, 100)) {
      if (
        typeof item?.id !== 'string' ||
        !item.id ||
        item.id.length > 256 ||
        item.id.startsWith('_') ||
        typeof item.path !== 'string' ||
        item.path.length > 1024 ||
        sets.some((s) => s.id === item.id)
      )
        continue
      const pref = saved?.lists.find((l) => l.id === item.id)
      sets.push({
        id: item.id,
        path: item.path.replace(/^(?:\/|\.\/)/, ''),
        enabled: pref?.enabled ?? item.enabled === true,
        disabled: pref?.disabled,
      })
    }
  return { hosts, sets, hostPermissions: names(manifest.host_permissions) }
}

export function changeLists(sets: Resource[], input: unknown) {
  const change = input as { disableRulesetIds?: unknown; enableRulesetIds?: unknown }
  const disable = names(change?.disableRulesetIds)
  const enable = names(change?.enableRulesetIds)
  for (const set of sets) {
    if (disable.includes(set.id)) set.enabled = false
    if (enable.includes(set.id)) set.enabled = true
  }
}

export function skipRules(sets: Resource[], input: unknown) {
  const change = input as { id?: unknown; disabled?: unknown }
  const set = sets.find((s) => s.id === change?.id)
  const ids = change?.disabled
  if (
    set &&
    Array.isArray(ids) &&
    ids.length <= 5000 &&
    ids.every((v) => Number.isSafeInteger(v) && v > 0)
  )
    set.disabled = ids
}
