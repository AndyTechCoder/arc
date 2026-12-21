import { useState, type FormEvent } from 'react'
import { asAddress, displayURL, webURL } from '../../shared/urls'
import { activePage, tabById, titleOf } from '../../shared/workspace'
import { dismiss, hidePanel, organize, useUI } from '../store'
import { resetTab } from '../browser/navigation'
import { Modal, Popover } from '../common/Controls'
import { Favicon } from '../common/Icons'

export function PinnedEditor({ id }: { id: string }) {
  const tab = useUI((s) => tabById(s.data, id))
  const page = tab && activePage(tab)
  const pin = page?.home
  const [value, edit] = useState(pin?.url ?? '')
  const address = asAddress(value)
  const valid = address && webURL(address)
  function save(event: FormEvent) {
    event.preventDefault()
    if (!pin || !valid || !page) return
    let follow = false
    organize('Edit Pinned Tab', (d) => {
      hidePanel(d)
      const item = tabById(d.data, id)
      if (!item || item.pages.length !== 1) return
      const p = activePage(item)
      if (p.id !== page.id || !p.home || p.home.url === valid.href) return
      // An edited pin is the next reset destination, even if it redirects.
      // A different page already open in that tab can keep its form state.
      follow = !!item.sleeping || p.url === p.home.url
      p.home = {
        url: valid.href,
        title: p.url === valid.href ? p.title : displayURL(valid.href),
        favicon: p.url === valid.href ? p.favicon : undefined,
      }
    })
    if (follow) resetTab(id, page.id)
  }
  return (
    <Modal className="edit-pin" label="Edit Pinned URL">
      <form onSubmit={save}>
        <h2>{pin && <Favicon {...pin} size={21} />} Edit Pinned URL</h2>
        <input
          aria-label="Pinned URL"
          type="text"
          spellCheck={false}
          autoComplete="off"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          value={value}
          onChange={(e) => edit(e.target.value)}
          maxLength={8192}
          aria-invalid={!valid}
        />
        {!valid && <div role="alert">Enter a website address.</div>}
        <div className="actions">
          <button className="secondary" type="button" onClick={dismiss}>
            Cancel
          </button>
          <button className="primary" disabled={!valid || !pin} type="submit">
            Save
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function RenameFavorite({ id }: { id: string }) {
  const item = useUI((s) => tabById(s.data, id))
  const [title, setTitle] = useState(item ? titleOf(item) : '')
  function submit(e: FormEvent) {
    e.preventDefault()
    organize('Rename Favorite', (s) => {
      const t = tabById(s.data, id)
      if (t) t.name = title.trim() || undefined
      hidePanel(s)
    })
  }
  return (
    <Popover width={232} height={78} className="rename-favorite edit-pin">
      <form onSubmit={submit}>
        <label>
          Rename Favorite
          <input
            type="text"
            autoFocus
            onFocus={(e) => e.target.select()}
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
      </form>
    </Popover>
  )
}
