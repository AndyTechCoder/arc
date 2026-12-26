;(() => {
  const list = document.querySelector('ul')
  const rows = [...list.children]
  const order = document.querySelector('#sort')
  const group = document.querySelector('#filter')
  const collator = new Intl.Collator(undefined, { sensitivity: 'base' })
  function draw() {
    const key = order.value
    const sorted = rows
      .slice()
      .sort((a, b) =>
        key === 'title'
          ? collator.compare(a.dataset.title, b.dataset.title)
          : Number(b.dataset[key]) - Number(a.dataset[key]),
      )
    for (const row of sorted) row.hidden = group.value !== 'all' && group.value !== row.dataset.group
    list.replaceChildren(...sorted)
    document.querySelector('[role=status]').hidden = sorted.some((row) => !row.hidden)
  }
  window.addEventListener('pageshow', draw)
  document.querySelector('nav').addEventListener('change', draw)
  draw()
})()
