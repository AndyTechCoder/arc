// The Command Bar and chrome.history expose the same per-URL count.
// Count the partial index as usual, then apply only the sparse exceptions
// recorded in the source Profile. Both follow deletion of the exact visit.
export function typedCountSQL(owner: 'history' | 'h') {
  return `((SELECT count(*) FROM visitTypes t
          WHERE t.profile=${owner}.profile AND t.url=${owner}.url AND t.kind=1)
    + coalesce((SELECT sum(a.delta) FROM visitTypedAdjustments a
          WHERE a.profile=${owner}.profile AND a.url=${owner}.url),0))`
}
