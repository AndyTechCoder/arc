import { useState } from 'react'
import { ArrowDown, ArrowRight, Columns2, Keyboard, PackageOpen, Pin, Plus, Star } from 'lucide-react'
import type { Page } from '../../shared/types'
import { execute } from './actions'
import { openBar, openURL } from './navigation'
import { Keys } from '../common/Controls'
import { useUI } from '../store'
import { Tour } from '../setup/tour/Tour'
import { TaskManager } from './Utility'
import { Notices } from '../webui/Notices'
import { ExtensionsPage } from '../webui/Extensions'
import { SharedPage } from '../sidebar/Share'
import { SharedBoost } from '../tools/BoostShare'
import { isShareURL, isBoostShareURL } from '../../shared/urls'
import { settingsRoute } from '../../shared/browserSettings'
import { BookmarkManager } from '../webui/BookmarkManager'
import { historyView, extensionView, bookmarkView } from '../../shared/webUI'
import { HistoryPage } from '../webui/History'
import { BrowserSettings } from '../webui/BrowserSettings'
import { Reconnect } from '../setup/Reconnect'
import { DocumentPage } from '../tools/Documents'

const sections = [
  {
    name: 'Favorites',
    icon: Star,
    description:
      'Drag a site above the Space name to keep it close. Favorites follow you across Spaces that use the same Profile.',
  },
  {
    name: 'Pinned tabs',
    icon: Pin,
    description:
      'Drag a tab above New Tab to keep it in this Space. Click its icon after browsing away to return to the original page.',
  },
  {
    name: 'Today tabs',
    icon: PackageOpen,
    description:
      'New tabs live below the line. Inactive tabs move to the Archive after 12 hours by default. You can bring them back from the Library.',
  },
]
export function Shortcuts() {
  return (
    <div className="shortcut-guide">
      <h2>Essential Keyboard Shortcuts</h2>
      {[
        ['New Tab', 'newTab'],
        ['Edit Current URL', 'location'],
        ['Show or Hide Sidebar', 'sidebar'],
        ['Show or Hide Toolbar', 'toolbar'],
        ['Pin or Unpin a Tab', 'pin'],
        ['Archive Tab', 'close'],
        ['Reopen Last Closed Tab', 'reopen'],
        ['Copy URL', 'copy'],
        ['Add Split View', 'split'],
        ['Close Split Pane', 'removePane'],
        ['Recent Tabs', 'switcher'],
        ['Next Space', 'nextSpace'],
        ['Previous Space', 'previousSpace'],
        ['Open Library', 'library'],
        ['View Downloads', 'downloads'],
        ['Take a Capture', 'capture'],
        ['New Little Arc Window', 'little'],
        ['Settings', 'settings'],
      ].map(([label, key]) => (
        <div key={key}>
          <span>{label}</span>
          <Keys action={key} />
        </div>
      ))}
      <button className="secondary" onClick={() => execute('settings:Shortcuts')}>
        Customize Shortcuts
      </button>
    </div>
  )
}

export function InternalPage({ page, visible }: { page: Page; visible: boolean }) {
  const [active, setActive] = useState<number | null>(null)
  const doc = useUI((s) => s.data.docs[page.url.split('/').at(-1)!])
  const route = settingsRoute(page.url)
  if (route !== undefined) return <BrowserSettings page={page} route={route} visible={visible} />
  if (isBoostShareURL(page.url)) return <SharedBoost url={page.url} key={page.url} pageId={page.id} />
  if (isShareURL(page.url)) return <SharedPage url={page.url} key={page.url} />
  const view = historyView(page.url)
  if (view) return <HistoryPage page={page} view={view} />
  const bookmarks = bookmarkView(page.url)
  if (bookmarks) return <BookmarkManager page={page} view={bookmarks} visible={visible} />
  const extensions = extensionView(page.url)
  if (extensions) return <ExtensionsPage page={page} view={extensions} />
  if (page.url === 'arc://welcome' || page.url === 'arc://welcome/')
    return <Tour pageId={page.id} visible={visible} />
  if (page.url === 'arc://tasks') return <TaskManager />
  if (
    ['arc://credits', 'arc://acknowledgements', 'arc://version', 'arc://chrome-urls'].includes(page.url)
  )
    return <Notices page={page} />
  if (doc) return <DocumentPage doc={doc} />
  if (page.url === 'arc://shortcuts')
    return (
      <div className="internal shortcuts">
        <Shortcuts />
      </div>
    )
  if (page.url === 'arc://newtab') return <div className="empty-page" onDoubleClick={() => openBar()} />
  if (
    page.url.startsWith('arc://note/') ||
    page.url.startsWith('arc://easel/') ||
    page.url.startsWith('arc://file/')
  )
    return (
      <Reconnect id={page.url.split('/').at(-1)!} key={page.url}>
        <div className="internal">
          <div className="load-failed">
            <div>
              <h1>This document is no longer available.</h1>
              <button className="primary" onClick={() => execute('documents')}>
                View Library
              </button>
            </div>
          </div>
        </div>
      </Reconnect>
    )
  return (
    <div className="internal welcome-page">
      <section className="welcome-first">
        <div className="welcome-copy">
          <h1>Glad to see you here.</h1>
          <p>
            We know you don’t <em>need</em> a new browser, so we built you a new way to use the internet,
            altogether.
          </p>
          <p>
            First things first. Everything important in Arc lives in your{' '}
            <button onClick={() => execute('sidebar')}>sidebar</button>.
          </p>
          <p>Your sidebar has three handy sections to keep you on track, in flow, and at peace.</p>
          <div className="learn-tabs">
            {sections.map(({ name, icon: Icon }, index) => (
              <button
                key={name}
                aria-pressed={active === index}
                onClick={() => setActive(active === index ? null : index)}
              >
                <Icon size={16} strokeWidth={2.2} />
                {name}
              </button>
            ))}
          </div>
          <p key={active ?? 'home'} className="learn-description">
            {active === null
              ? 'There’s a whole lot more to discover in here (and across the internet). Let us help you settle in.'
              : sections[active].description}
          </p>
        </div>
        <button
          className="meet"
          onClick={(e) =>
            e.currentTarget.parentElement?.nextElementSibling?.scrollIntoView({ behavior: 'smooth' })
          }
        >
          Meet Arc
          <ArrowDown size={23} />
        </button>
      </section>
      <section className="welcome-second">
        <div className="welcome-copy">
          <h1>Meet Arc</h1>
          <p>Open the Command Bar to search, go to a website, switch tabs, or find an action.</p>
          <button className="learn-row" onClick={() => openBar()}>
            <Plus size={21} />
            Open a new tab
            <Keys action="newTab" />
          </button>
          <button className="learn-row" onClick={() => execute('newSpace')}>
            <PackageOpen size={20} />
            Create a Space
            <ArrowRight size={17} />
          </button>
          <button className="learn-row" onClick={() => execute('noteSplit')}>
            <Columns2 size={19} />
            Try a split with a new note
            <ArrowRight size={17} />
          </button>
          <button
            className="learn-row"
            onClick={() => openURL('arc://shortcuts', { title: 'Essential Shortcuts' })}
          >
            <Keyboard size={20} />
            Learn the shortcuts
            <ArrowRight size={17} />
          </button>
        </div>
      </section>
    </div>
  )
}
