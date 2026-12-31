import { useState } from 'react'
import { X } from 'lucide-react'
import { languages, languageName, setTranslationRule, targetLanguage } from '../../shared/languages'
import { useUI, patchWorkspace } from '../store'
import { useExtensions } from '../browser/Utility'
import { LanguagePicker } from './PreferredLanguages'
import { Row, Switch, editProfile, type SectionProps } from './Rows'

type Props = Pick<SectionProps, 'profile'>

function LanguageList({ profile, kind }: Props & { kind: 'automatic' | 'never' }) {
  const [adding, add] = useState(false)
  const rules = profile.translation
  const auto = kind === 'automatic'
  const title = auto
    ? 'Automatically translate these languages'
    : 'Never offer to translate these languages'
  const prompt = auto
    ? 'Add languages to automatically translate'
    : 'Add languages to never offer translation'
  const list = auto ? Object.keys(rules?.automatic ?? {}) : (rules?.never ?? [])
  const available = languages.filter((code) => !list.includes(code))
  return (
    <>
      <Row label={title} detail={!list.length ? 'No languages added' : undefined}>
        <button
          className="ws-button"
          aria-label={prompt}
          onClick={() => add(true)}
          disabled={!available.length}
        >
          Add languages
        </button>
      </Row>
      {!!list.length && (
        <div role="list" aria-label={title} className="ws-active-sites">
          {list.map((code) => {
            const name = languageName(code)
            const to = auto && rules?.automatic?.[code]
            return (
              <div role="listitem" key={code} className="ws-active-row">
                <span className="ws-name">
                  {name}
                  {to && <span className="ws-detail">Translate to {languageName(to)}</span>}
                </span>
                <button
                  className="ws-round"
                  title="Remove"
                  aria-label={
                    'Remove ' +
                    name +
                    (auto
                      ? ' from automatically translated languages'
                      : ' from never offer translation languages')
                  }
                  onClick={() => editProfile(profile.id, (p) => setTranslationRule(p, code, 'ask'))}
                >
                  <X size={18} />
                </button>
              </div>
            )
          })}
        </div>
      )}
      {adding && (
        <LanguagePicker
          title={prompt}
          available={available}
          close={() => add(false)}
          save={(codes) => {
            editProfile(profile.id, (p) => {
              for (const code of codes) setTranslationRule(p, code, kind)
            })
            add(false)
          }}
        />
      )}
    </>
  )
}

function SiteList({ profile }: Props) {
  // Early versions and the Arc application preference file store a
  // shared list. Keep it separate from per-Profile Chromium choices.
  const shared = useUI((s) => s.data.settings.translateNeverHosts)
  const sites = [...new Set([...(profile.translation?.sites ?? []), ...shared])]
  function remove(site?: string) {
    patchWorkspace((data) => {
      const current = data.profiles.find((p) => p.id === profile.id)
      if (!current) return
      const keep = (entry: string) => !!site && site !== entry
      if (current.translation?.sites) current.translation.sites = current.translation.sites.filter(keep)
      data.settings.translateNeverHosts = data.settings.translateNeverHosts.filter(keep)
    })
  }
  return (
    <>
      <Row
        label="Never offer to translate these sites"
        detail={sites.length ? undefined : 'No sites added'}
      >
        {sites.length > 0 && (
          <button className="ws-button" onClick={() => remove()}>
            Reset
          </button>
        )}
      </Row>
      {sites.length > 0 && (
        <div role="list" aria-label="Never offer to translate these sites" className="ws-active-sites">
          {sites.map((site) => (
            <div className="ws-active-row" role="listitem" key={site}>
              <span className="ws-name">
                <bdi>{site}</bdi>
                {shared.includes(site) && <span className="ws-detail">All Profiles</span>}
              </span>
              <button
                className="ws-round"
                title="Remove"
                aria-label={'Remove ' + site}
                onClick={() => remove(site)}
              >
                <X size={18} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function TranslationOptions({ profile }: Props) {
  const fallback = useUI((s) => s.data.settings.translateTarget)
  const rules = profile.translation
  const { items } = useExtensions(profile.id, true, true)
  const controller = items.find((item) =>
    item.privacyRestrictions?.includes('translationServiceEnabled'),
  )
  const enabled = !controller && !rules?.disabled
  const imported = Object.entries(rules?.suggestions ?? {})
  return (
    <>
      <Switch
        label="Offer to translate pages"
        detail="Translation runs on this device. Arc downloads language packs from Mozilla on first use, including for automatic translation."
        value={enabled}
        disabled={!!controller}
        enforcedBy={controller?.name}
        change={(on) =>
          editProfile(profile.id, (p) => {
            ;(p.translation ??= {}).disabled = !on
          })
        }
      />
      {enabled && (
        <>
          <Row label="Translate into this language">
            <select
              aria-label="Translate into this language"
              value={rules?.target ?? fallback}
              onChange={(e) => {
                const value = e.target.value
                editProfile(profile.id, (p) => {
                  ;(p.translation ??= {}).target = value
                })
              }}
            >
              <option value="">
                Automatic ({languageName(targetLanguage({ translateTarget: '' }, navigator.language))})
              </option>
              {languages.map((code) => (
                <option key={code} value={code}>
                  {languageName(code)}
                </option>
              ))}
            </select>
          </Row>
          <LanguageList profile={profile} kind="automatic" />
          {imported.map(([from, to]) => {
            const label =
              languageName(from) + ' to ' + (to ? languageName(to) : 'your preferred language')
            return (
              <Row
                key={from}
                label={label}
                detail="Automatic translation from Arc is off until you enable it here."
              >
                <button
                  className="ws-button"
                  aria-label={'Enable ' + label}
                  onClick={() =>
                    editProfile(profile.id, (p) => {
                      if (p.translation?.suggestions?.[from] === to)
                        setTranslationRule(p, from, 'automatic', to)
                    })
                  }
                >
                  Enable
                </button>
                <button
                  className="ws-round"
                  aria-label={'Dismiss ' + label}
                  onClick={() =>
                    editProfile(profile.id, (p) => {
                      delete p.translation?.suggestions?.[from]
                    })
                  }
                >
                  <X size={18} />
                </button>
              </Row>
            )
          })}
          <LanguageList profile={profile} kind="never" />
          <SiteList profile={profile} />
        </>
      )}
    </>
  )
}
