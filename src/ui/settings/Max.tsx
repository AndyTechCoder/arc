import { useState, type ReactNode } from 'react'
import { keyFor, shortcutText } from '../../shared/commands'
import { maxFeatures, type MaxFeature } from '../../shared/max'
import { isMac, patchWorkspace, useUI } from '../store'
import { Toggle } from '../common/Controls'
import { Card, Row, preference, Sheet } from './Fields'
import { Banner, MaxArt, MaxTile } from './MaxArt'

function DataSheet({ close }: { close: () => void }) {
  return (
    <Sheet title="What Max sends" close={close} className="max-data" width={458}>
      <p>
        The original Arc Max service closed on December 3, 2026. Arc Rebuilt uses Apple Intelligence on
        supported Macs and local rules elsewhere.
      </p>
      <h3>Instant Links</h3>
      <p>
        Shift-Return sends one or more queries to your search engine. If Google results can’t be read,
        Bing also receives the query. Option-Shift-Return searches Perplexity. Matched pages open with
        your usual site permissions and cookies.
      </p>
      <h3>5-Second Previews</h3>
      <p>
        Hovering can contact a linked site before you click. The site sees your IP address and the full
        request path, including search terms in the URL. The preview skips cookies, runs no page scripts
        and summarizes the page on this device.
      </p>
      <h3>ChatGPT in the Command Bar</h3>
      <p>
        Sending a message opens ChatGPT with your text in the address. The site can associate the message
        with your account. The address can appear in History and sidebar backups.
      </p>
      <h3>Tidy features</h3>
      <p>
        Tab titles, site names and download names stay on this device for these features. Tidy Downloads
        changes the name on disk after an automatic save. It doesn’t read the file.
      </p>
      <button className="pref-button" onClick={close} autoFocus>
        Done
      </button>
    </Sheet>
  )
}

export function Max() {
  const s = useUI((state) => state.data.settings)
  const managed = useUI((state) => state.maxDisabledByPolicy)
  const shortcut = shortcutText(keyFor('gptMessage', s.shortcuts, isMac()), isMac())
  const [info, setInfo] = useState<'privacy' | 'instant' | 'sites'>()
  const count = managed ? 0 : maxFeatures.filter(([key]) => s[key]).length
  const all = count === maxFeatures.length
  const help: Record<MaxFeature, ReactNode> = {
    tidyTabs: (
      <>
        Press the{' '}
        <svg width="12" height="13" viewBox="0 0 14 14" aria-label="Tidy" className="max-broom">
          <path d="M10 1.25 7.7 6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
          <path
            fill="currentColor"
            d="M6.45 5.4c.32-.14 2.94 1.08 3.1 1.48l.15 1-4.14-2zM5 6.6 9.65 8.8c-.12 1.87-.54 3.25-1.26 4.16a12.2 12.2 0 0 1-2.58-.86l1-2.28-1.65 2a14 14 0 0 1-1.74-.97l1.44-1.86-2.02 1.46-1.13-.93C2.75 9 4.07 7.98 5 6.6Z"
          />
        </svg>{' '}
        icon to let your Sidebar organize itself whenever you have six or more Today Tabs.
      </>
    ),
    instantLinks: (
      <>
        Press Shift + Enter for any web search to instantly open the top result.{' '}
        <button className="max-more" onClick={() => setInfo('instant')}>
          You can also search multiple queries!
        </button>
      </>
    ),
    hoverCards: (
      <>
        Instant summaries appear when you hover over links on{' '}
        <button className="max-more" onClick={() => setInfo('sites')}>
          certain websites.
        </button>{' '}
        Or hold Shift while hovering to preview any link.
      </>
    ),
    tidyTitles: 'Have your tabs automatically renamed with tidier, shorter titles when you Pin them.',
    tidyDownloads:
      'Keep your many files more organized with smartly renamed downloads — and make them a little easier to find later.',
    chatGPT: shortcut
      ? 'Add ChatGPT to your Search suggestions, or press ' +
        shortcut +
        ' to ask any question instantly.'
      : 'Add ChatGPT to your Search suggestions, or type ChatGPT and press Tab.',
  }
  const toggleAll = () =>
    patchWorkspace((d) => {
      for (const [key] of maxFeatures) d.settings[key] = !all
    })
  return (
    <>
      <Banner />
      {managed ? (
        <p role="status">
          Your organization has turned off Arc Max. Your choices are saved and will be available again if
          this restriction is removed.
        </p>
      ) : (
        <p>
          Let Arc do more for you with Max. Tidy features run on your device. Previews contact sites
          before you click. Instant Links may send Google searches to Bing.
        </p>
      )}
      <Card className="max-master">
        <div className="pref-field">
          <MaxTile />
          <span className="pref-name">Enable Max</span>
          <button className="max-button" disabled={managed} onClick={toggleAll}>
            {all ? 'Turn Off Max' : count ? 'Turn On All' : 'Turn On Max'}
          </button>
        </div>
        <Row short label="Automatically enable future Arc Max features">
          <Toggle
            label="Automatically enable future Arc Max features"
            disabled={managed}
            checked={!managed && s.maxAutoOptIn}
            onChange={(v) => preference('maxAutoOptIn', v)}
          />
        </Row>
      </Card>
      <Card className="max-features">
        {maxFeatures.map(([key, label]) => (
          <div className="pref-field" key={key}>
            <MaxArt feature={key} />
            <span className="pref-name">
              {label}
              <small>{help[key]}</small>
            </span>
            <Toggle
              disabled={managed}
              checked={!managed && s[key]}
              label={label}
              onChange={(v) => preference(key, v)}
            />
          </div>
        ))}
      </Card>
      <p className="pref-note">
        Previews, searches and ChatGPT messages can contact other sites.
        <br />
        <button className="max-more" onClick={() => setInfo('privacy')}>
          Learn more about what we send
        </button>
      </p>
      {info === 'privacy' && <DataSheet close={() => setInfo(undefined)} />}
      {info === 'instant' && (
        <Sheet title="Search for several pages" close={() => setInfo(undefined)} className="max-data">
          <p>
            Press Shift + Enter after typing a search in New Tab. Try “Paris and Rome in split view” or
            “a folder of 3 museums in Milan”.
          </p>
          <p>
            Close the searching row to cancel. If Google results are unavailable, Bing also receives the
            query.
          </p>
          <button className="pref-button" onClick={() => setInfo(undefined)} autoFocus>
            Done
          </button>
        </Sheet>
      )}
      {info === 'sites' && (
        <Sheet title="Preview links" close={() => setInfo(undefined)} className="max-data">
          <p>
            Pause on a Google search result, a link in a post on X, or a story on Hacker News. On other
            sites, hold Shift as you move onto a link.
          </p>
          <p>
            Previews contact public sites without sending your cookies. Some sites, including pages that
            require a login, may not work.
          </p>
          <button className="pref-button" onClick={() => setInfo(undefined)} autoFocus>
            Done
          </button>
        </Sheet>
      )}
    </>
  )
}
