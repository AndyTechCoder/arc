;(() => {
  const bundle = document.getElementById('easel-pictures')
  if (bundle) {
    const pictures = JSON.parse(bundle.textContent)
    for (const image of document.querySelectorAll('img[data-picture]')) {
      const encoded = pictures[image.dataset.picture]
      if (typeof encoded === 'string') image.src = 'data:image/png;base64,' + encoded
    }
  }

  // Set a complete pass of font sizes before measuring. This avoids
  // a layout for every single paragraph in a large collection.
  const labels = [...document.querySelectorAll('.text[data-size]')]
  function adjust() {
    const ranges = labels.map((element) => {
      const high = Number(element.dataset.size)
      element.style.fontSize = high + 'rem'
      return { element, high, low: Math.min(1, high) }
    })
    const tall = ({ element }) =>
      element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1
    const clipped = ranges.filter(tall)
    for (let pass = 0; pass < 10 && clipped.length; pass++) {
      for (const { element, high, low } of clipped) element.style.fontSize = (high + low) / 2 + 'rem'
      for (const r of clipped) r[tall(r) ? 'high' : 'low'] = (r.high + r.low) / 2
    }
    for (const { element, low } of clipped) element.style.fontSize = low + 'rem'
  }
  let frame = 0
  function redraw() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(adjust)
  }
  window.addEventListener('resize', redraw)
  document.fonts.ready.then(redraw)

  for (const button of document.querySelectorAll('button[data-page]')) {
    const card = button.closest('.media')
    const area = button.parentElement
    const close = card.querySelector('.bar button')
    function stop() {
      area.querySelector('iframe')?.remove()
      card.classList.remove('active')
      close.hidden = true
      button.hidden = false
      button.focus({ preventScroll: true })
    }
    button.addEventListener('click', () => {
      if (button.hidden) return
      const url = new URL(button.dataset.page)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return
      const view = document.createElement('iframe')
      view.title = button.getAttribute('aria-label')
      view.referrerPolicy = 'no-referrer'
      view.setAttribute('sandbox', 'allow-forms allow-scripts allow-presentation')
      view.allow = 'fullscreen; picture-in-picture'
      view.src = url.href
      area.append(view)
      card.classList.add('active')
      button.hidden = true
      close.hidden = false
      close.focus({ preventScroll: true })
    })
    close.addEventListener('click', stop)
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && button.hidden) stop()
    })
  }
})()
