export const projectId = 'DC2475FF-11A5-450D-8CB7-D64A06F299AE'
export const otherId = 'AC2475FF-11A5-450D-8CB7-D64A06F299AB'
export const projectSpace = { id: projectId, title: 'Studio', profile: { default: {} } }
export const recent = { space: { _0: { mostRecent: {} } } }
export const little = { littleArc: { _0: { mostRecent: {} } } }
export const named = (id: string) => ({ space: { _0: { space: { _0: id } } } })
export const rule = (pattern: string, destination: unknown, style = 'contains') => ({
  id: crypto.randomUUID(),
  sourceComponents: [
    { id: crypto.randomUUID(), componentType: { urlMatch: { _0: { [style]: {} }, _1: pattern } } },
  ],
  destination,
})
export const routing = (url = 'https://review.example.org/') => ({
  version: 1,
  rules: [
    rule('meet.google.com', recent),
    rule(url + 'next', named(projectId.toLowerCase()), 'matches'),
    rule(url, little),
    rule('docs.arc.net', named(otherId)),
    rule('unsupported.com', { space: { _0: { profile: { _0: 'Other' } } } }),
  ],
  defaultDestination: named(projectId),
})
export function profileDestination(profile: unknown, little = false) {
  const entry = { _0: { profile: { _0: profile } } }
  return little ? { littleArc: entry } : { space: entry }
}
