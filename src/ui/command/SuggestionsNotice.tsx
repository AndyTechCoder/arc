import { Info } from 'lucide-react'
import { execute } from '../browser/actions'
import { openURL } from '../browser/navigation'
import { update } from '../store'

export function SuggestionsNotice({ enabled, close }: { enabled: boolean; close: () => void }) {
  return (
    <div className="suggestions-notice">
      <Info size={13} />
      <div>
        <strong>
          {enabled
            ? 'We talk to your search engine to help us suggest results.'
            : 'Search engine suggestions are off.'}
        </strong>
        <span>
          Learn more about your data{' '}
          <button
            onClick={() => openURL('https://github.com/AndyTechCoder/arc/blob/main/docs/privacy.md')}
          >
            here
          </button>
          .
        </span>
      </div>
      <button onClick={() => execute('settings:Profiles')}>Search Settings…</button>
      <button
        onClick={() => {
          update((s) => {
            s.data.settings.suggestionsNoticeDismissed = true
          })
          close()
        }}
      >
        Dismiss
      </button>
    </div>
  )
}
