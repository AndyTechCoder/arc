import { useEffect, type MouseEvent } from 'react'
import { Languages, LoaderCircle } from 'lucide-react'
import { languageName, languages } from '../../shared/languages'
import { webURL } from '../../shared/urls'
import type { Page } from '../../shared/types'
import { SystemSymbol } from '../common/SystemSymbol'
import { IconButton, Popover } from '../common/Controls'
import { dismiss, get, pageById, patchWorkspace, present, request, useUI } from '../store'
import { settings } from './actions'
import { defaultLanguage, original, translate, translationAvailable } from './translate'
import './translation.css'

export function TranslationButton({
  page,
  sidebar = false,
  activate,
}: {
  page: Page
  sidebar?: boolean
  activate?: () => void
}) {
  const state = useUI()
  if (!translationAvailable(state, page)) return null
  const language = state.awake[page.id].language!
  const open = (event: MouseEvent) => {
    activate?.()
    present({ kind: 'translate', id: page.id }, event.currentTarget)
  }
  if (sidebar) {
    const text = language.pending
      ? 'Translating…'
      : language.translated
        ? 'Translated'
        : 'Translation Available'
    return (
      <button className="translation-available" aria-label={text} onClick={open}>
        {text}
      </button>
    )
  }
  return (
    <IconButton
      label="Translation Options"
      className={'translate-button' + (language.translated ? ' applied' : '')}
      onClick={open}
    >
      {language.pending ? (
        <LoaderCircle className="translating" size={16} />
      ) : (
        <SystemSymbol name={language.translated ? 'siteTranslated' : 'siteTranslate'}>
          <Languages size={16} strokeWidth={1.7} />
        </SystemSymbol>
      )}
    </IconButton>
  )
}

export function TranslateBubble({ id }: { id: string }) {
  const state = useUI()
  const page = pageById(state, id)
  const lang = state.awake[id]?.language
  const anchor = state.anchor
  const available = translationAvailable(state, page)
  useEffect(() => {
    if (!available || !anchor) dismiss()
  }, [available, anchor])
  if (!page || !lang || !anchor || !available) return null
  const target = lang.translated || lang.pending || defaultLanguage(state, page)
  const host = webURL(page.url)!.hostname
  async function options(event: MouseEvent) {
    const rect = event.currentTarget.getBoundingClientRect()
    const selection = await request('menu', {
      point: { x: rect.x + 15, y: rect.y + 8 },
      items: [
        {
          label: 'Choose Another Language',
          submenu: languages
            .filter((code) => code !== lang!.code)
            .map((code) => ({ label: languageName(code), id: code, checked: target === code })),
        },
        { label: 'Never Translate This Site', id: 'never' },
        {},
        { label: 'Language Settings', id: 'settings' },
      ],
    })
    if (!selection || lang?.document !== get().awake[id]?.language?.document) return
    dismiss()
    if (selection === 'never') {
      if (lang?.translated || lang?.pending) original(id, false)
      const profileId = get().awake[id]?.profileId
      patchWorkspace((d) => {
        const profile = d.profiles.find((p) => p.id === profileId)
        if (!profile) return
        const sites = ((profile.translation ??= {}).sites ??= [])
        if (!sites.includes(host)) sites.push(host)
      })
    } else if (selection === 'settings') settings('Advanced/Languages')
    else if (languages.includes(selection)) void translate(page!, selection)
  }
  const message = lang.translated
    ? 'Translated from ' + languageName(lang.code) + '.'
    : lang.pending
      ? 'Translating to ' + languageName(target) + '…'
      : 'Translate this page to ' + languageName(target) + '?'
  const point = { x: anchor.x + anchor.width / 2 - 118, y: anchor.y + anchor.height + 13 }
  return (
    <Popover width={236} height={102} className="translate-bubble" arrow point={point}>
      <div role="dialog" aria-label="Translation Options">
        <div className="translate-prompt">
          <i aria-hidden>
            <SystemSymbol name="siteTranslateBadge">Aa</SystemSymbol>
          </i>
          <span>{message}</span>
        </div>
        <div className="translate-actions">
          <button onClick={options}>Options</button>
          <button
            onClick={() => {
              dismiss()
              if (lang.translated || lang.pending) original(id, !lang.pending)
              else void translate(page, target)
            }}
          >
            {lang.pending ? 'Cancel' : lang.translated ? 'Use Original' : 'Translate'}
          </button>
        </div>
      </div>
    </Popover>
  )
}
