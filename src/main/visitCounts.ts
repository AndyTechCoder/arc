// The Command Bar and chrome.history expose the same per-URL count.
// Count the partial index as usual, then apply only the sparse exceptions
// recorded in the source Profile. Both follow deletion of the exact visit.
export function typedCountSQL(owner: 'history' | 'h') {
  return `((SELECT count(*) FROM visitTypes t
          WHERE t.profile=${owner}.profile AND t.url=${owner}.url AND t.kind=1)
    + coalesce((SELECT sum(a.delta) FROM visitAdjustments a
          WHERE a.profile=${owner}.profile AND a.url=${owner}.url),0))`
}

// A new URL starts at one even if its first remaining visit is a reload.
// Subsequent reloads update the time and visit log, not the URL count.
export function urlCountSQL(owner: 'history' | 'h') {
  return `iif(${owner}.visits=1,1,${owner}.visits - (
    SELECT count(*) FROM visitTypes r
    WHERE r.profile=${owner}.profile AND r.url=${owner}.url AND r.kind=8
      AND r.visited>(SELECT min(l.visited) FROM visitLog l
        WHERE l.profile=${owner}.profile AND l.url=${owner}.url)))`
}
