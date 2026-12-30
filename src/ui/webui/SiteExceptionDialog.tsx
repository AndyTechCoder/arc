import { useId, useState } from 'react'
import { readException, saveException, type Exception } from '../../shared/siteExceptions'
import type { Grant, Profile } from '../../shared/types'
import { editProfile } from './Rows'
import { SettingsDialog } from './SettingsDialog'

export type ExceptionDraft = { grant: Grant; previous?: Exception }

export function SiteExceptionDialog({
  profile,
  permission,
  draft: { grant, previous },
  close,
}: {
  profile: Profile
  permission: string
  draft: ExceptionDraft
  close: () => void
}) {
  const [input, edit] = useState(previous?.site ?? '')
  const [failure, fail] = useState<string>()
  const parsed = readException(profile, permission, grant, input, previous)
  const error = failure ?? (input.trim() && typeof parsed === 'string' ? parsed : undefined)
  const field = useId()
  const title = previous ? 'Edit site' : 'Add a site'
  return (
    <SettingsDialog className="ws-exception-dialog" title={title} close={close}>
      <h2>{title}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (typeof parsed === 'string') return
          let issue: string | undefined
          editProfile(profile.id, (p) => {
            issue = saveException(p, permission, grant, input, previous)
          })
          if (issue) fail(issue)
          else close()
        }}
      >
        <div className="ws-site-value" data-error={!!error}>
          <label htmlFor={field}>Site</label>
          <input
            id={field}
            data-initial-focus
            type="text"
            required
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            dir="ltr"
            maxLength={2048}
            value={input}
            placeholder={grant === 'deny' ? '[*.]example.com' : 'https://example.com'}
            aria-invalid={!!error}
            aria-describedby={error ? field + '-error' : undefined}
            aria-description={
              grant === 'deny'
                ? 'Use [*.]example.com to include subdomains. Enter one full web address to block only that site.'
                : 'Enter a single site address.'
            }
            onChange={(e) => {
              edit(e.currentTarget.value)
              fail(undefined)
            }}
          />
          {error && (
            <span id={field + '-error'} role="alert">
              {error}
            </span>
          )}
        </div>
        <div className="ws-actions">
          <button type="button" className="ws-button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="ws-button main" disabled={typeof parsed === 'string'}>
            {previous ? 'Save' : 'Add'}
          </button>
        </div>
      </form>
    </SettingsDialog>
  )
}
