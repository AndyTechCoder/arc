import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { EllipsisVertical, Search, X } from 'lucide-react'
import { languageCode, targetLanguage } from '../../shared/languages'
import { preferredLanguages, webLanguages, languageOrder } from '../../shared/webLanguages'
import { request, useUI } from '../store'
import { SettingsDialog } from './SettingsDialog'
import { editProfile, Group, Row, type SectionProps } from './Rows'

const english = new Intl.DisplayNames('en', { type: 'language', languageDisplay: 'standard' })
const names = new Map<string, { name: string; local: string }>()
function label(code: string) {
  let result = names.get(code)
  if (!result) {
    const name = english.of(code) ?? code
    const local =
      new Intl.DisplayNames(code, { type: 'language', languageDisplay: 'standard' }).of(code) ?? name
    result = { name, local }
    names.set(code, result)
  }
  return result
}
function fold(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

type PickerProps = {
  available: string[]
  save: (codes: string[]) => void
  close: () => void
  title?: string
}
export function LanguagePicker({ available, save, close, title = 'Add languages' }: PickerProps) {
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [picked, choose] = useState<string[]>([])
  const [query, search] = useState('')
  const term = fold(query.trim())
  const choices = available
    .map((code) => ({ code, ...label(code) }))
    .filter(({ code, name, local }) => fold([name, local, code].join(' ')).includes(term))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
  const adding = picked.filter((code) => available.includes(code))
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [term])
  return (
    <SettingsDialog
      className="ws-active-dialog ws-language-picker"
      title={title}
      close={() => {
        if (query) {
          search('')
          input.current?.focus()
        } else close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (adding.length) save(adding)
        }}
      >
        <header>
          <h2>{title}</h2>
          <div className="ws-language-search">
            <Search size={16} aria-hidden />
            <input
              ref={input}
              aria-label="Search languages"
              placeholder="Search languages"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query && (
              <button
                className="ws-round"
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  search('')
                  input.current?.focus()
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>
        </header>
        <div ref={list} className="ws-active-choices">
          {choices.map(({ code, name, local }) => (
            <label key={code}>
              <input
                type="checkbox"
                checked={picked.includes(code)}
                aria-label={'Add ' + name}
                onChange={(e) =>
                  choose(e.target.checked ? [...picked, code] : picked.filter((v) => v !== code))
                }
              />
              <span>
                {name}
                {name !== local && (
                  <>
                    {' '}
                    - <bdi lang={code}>{local}</bdi>
                  </>
                )}
              </span>
            </label>
          ))}
          {!choices.length && <p role="status">No results found</p>}
        </div>
        <div className="ws-actions">
          <button type="button" className="ws-button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="ws-button main" disabled={!adding.length}>
            Add
          </button>
        </div>
      </form>
    </SettingsDialog>
  )
}

export function PreferredLanguages({ profile }: Pick<SectionProps, 'profile'>) {
  const locale = navigator.language
  const target = useUI((s) => targetLanguage(s.data.settings, locale, profile))
  const [open, show] = useState(false)
  const list = preferredLanguages(profile.webLanguages, locale)
  const available = webLanguages.filter((code) => !list.includes(code))
  function update(change: (current: string[]) => string[]) {
    editProfile(profile.id, (p) => {
      const current = preferredLanguages(p.webLanguages, locale)
      const next = languageOrder(change([...current]))
      if (next.length && next.join() !== current.join()) p.webLanguages = next
    })
  }
  async function options(e: MouseEvent<HTMLButtonElement>, code: string, index: number) {
    const box = e.currentTarget.getBoundingClientRect()
    const result = await request('menu', {
      point: { x: box.left, y: box.bottom + 2 },
      items: [
        ...(index ? [{ id: 'top', label: 'Move to the top' }] : []),
        ...(index > 1 ? [{ id: 'up', label: 'Move up' }] : []),
        ...(index < list.length - 1 ? [{ id: 'down', label: 'Move down' }] : []),
        { id: 'remove', label: 'Remove', disabled: list.length === 1 },
      ],
    })
    if (!result) return
    update((order) => {
      const at = order.indexOf(code)
      if (at < 0) return order
      order.splice(at, 1)
      if (result !== 'remove') {
        const to = result === 'top' ? 0 : result === 'up' ? Math.max(at - 1, 0) : at + 1
        order.splice(to, 0, code)
      }
      return order
    })
  }
  return (
    <Group title="Preferred languages">
      <Row
        label="Websites in your languages"
        detail="Let websites know the languages you speak. They'll show content in those languages, when possible."
      >
        <button className="ws-button" disabled={!available.length} onClick={() => show(true)}>
          Add languages
        </button>
      </Row>
      <div role="list" aria-label="Preferred languages" className="ws-active-sites ws-language-order">
        {list.map((code, index) => {
          const { name, local } = label(code)
          return (
            <div className="ws-active-row" key={code} role="listitem">
              <span className="ws-name">
                <span title={local}>
                  {index + 1}. {name}
                </span>
                {languageCode(code) === target && (
                  <span className="ws-detail">This language is used when translating pages</span>
                )}
              </span>
              <button
                aria-haspopup="menu"
                aria-label={'More actions for ' + name}
                title="More actions"
                className="ws-round"
                onClick={(e) => void options(e, code, index)}
              >
                <EllipsisVertical size={18} />
              </button>
            </div>
          )
        })}
      </div>
      {open && (
        <LanguagePicker
          available={available}
          save={(codes) => {
            update((current) => [...current, ...codes])
            show(false)
          }}
          close={() => show(false)}
        />
      )}
    </Group>
  )
}
