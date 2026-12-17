import { useEffect, useState } from 'react'
import { dnsEndpoint, dnsProviders, type ResolverChoice } from '../../shared/dns'
import { openURL } from '../browser/navigation'
import { request } from '../store'
import { Switch } from './Rows'

export function SecureDNS() {
  const [selection, select] = useState<ResolverChoice>()
  const [custom, edit] = useState<string>()
  const [saving, busy] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => {
    let cancelled = false
    function refresh(value: ResolverChoice) {
      if (cancelled) return
      select(value)
      fail('')
      edit(
        value.mode === 'secure' && !dnsProviders.some((p) => p.endpoint === value.endpoint)
          ? value.endpoint
          : undefined,
      )
    }
    const remove = window.arc.on('resolverChanged', refresh)
    void request('secureDNS', undefined).then(refresh, () => fail('Could not read your DNS preference.'))
    return () => {
      cancelled = true
      remove()
    }
  }, [])
  const save = async (choice: ResolverChoice) => {
    busy(true)
    fail('')
    try {
      select(await request('secureDNS', choice))
    } catch {
      fail('Couldn’t save these settings. Your previous DNS preference is still in effect.')
    } finally {
      busy(false)
    }
  }
  if (!selection) return error ? <p role="alert">{error}</p> : null
  const on = selection.mode !== 'off'
  const provider =
    selection.mode === 'secure' ? dnsProviders.find((p) => p.endpoint === selection.endpoint) : undefined
  const current = custom !== undefined ? 'custom' : (provider?.endpoint ?? 'automatic')
  return (
    <fieldset className="ws-dns" disabled={saving}>
      <Switch
        label="Use secure DNS"
        value={on}
        detail="Encrypt DNS lookups when possible. This setting applies to all windows on this device, including Incognito."
        change={(checked) => void save({ mode: checked ? 'automatic' : 'off' })}
      />
      {on && (
        <div className="ws-dns-choices">
          <label>
            Choose a DNS service provider
            <select
              aria-label="DNS service provider"
              value={current}
              onChange={(e) => {
                const next = e.target.value
                fail('')
                if (next === 'custom') return edit('')
                if (next === 'automatic') return void save({ mode: 'automatic' })
                void save({ mode: 'secure', endpoint: next })
              }}
            >
              <option value="automatic">OS default (when available)</option>
              <option value="custom">Add custom DNS service provider</option>
              {dnsProviders.map((p) => (
                <option key={p.endpoint} value={p.endpoint}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {custom !== undefined ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const endpoint = dnsEndpoint(custom.trim())
                if (!endpoint) return fail('Enter a valid HTTPS address for your DNS provider.')
                void save({ mode: 'secure', endpoint })
              }}
            >
              <div className="ws-actions">
                <input
                  autoFocus
                  aria-label="Custom DNS provider"
                  value={custom}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={2048}
                  placeholder="https://example.com/dns-query"
                  onChange={(e) => {
                    edit(e.target.value)
                    fail('')
                  }}
                />
                <button
                  className="ws-button"
                  disabled={
                    !custom.trim() ||
                    (selection.mode === 'secure' && selection.endpoint === custom.trim())
                  }
                >
                  Save
                </button>
              </div>
              <span className="ws-detail">
                Use a DNS over HTTPS address. Sites may stop loading if this provider is unavailable.
              </span>
            </form>
          ) : provider ? (
            <span className="ws-detail">
              Arc will send DNS lookups to this provider without an insecure fallback.{' '}
              <button className="ws-link" onClick={() => openURL(provider.privacy)}>
                Privacy policy
              </button>
            </span>
          ) : (
            <span className="ws-detail">
              If your current provider doesn’t support secure DNS, Arc uses your system’s DNS settings.
            </span>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  )
}
