import { useEffect, useState } from 'react'
import { ChevronRight, ShieldCheck } from 'lucide-react'
import { dnsProviders, providerID, type DNSReview, type ResolverChoice } from '../../shared/dns'
import { CheckBox } from '../common/Controls'
import { request } from '../store'

function option(id: DNSReview): {
  name: string
  value?: ResolverChoice
  action?: string
  detail: string
} {
  if (id === 'off')
    return {
      name: 'Off',
      value: { mode: 'off' },
      action: 'Turn Off Secure DNS',
      detail:
        'The browser will stop encrypting DNS lookups. Your network may see which sites you visit.',
    }
  if (id === 'automatic')
    return {
      name: 'OS default (when available)',
      value: { mode: 'automatic' },
      action: 'Use OS Default',
      detail:
        'Your system provider will handle lookups. If it doesn’t support Secure DNS, lookups may be unencrypted.',
    }
  const provider = dnsProviders.find((p) => p.id === id)
  if (provider)
    return {
      name: provider.name,
      value: { mode: 'secure', endpoint: provider.endpoint },
      action: 'Use ' + provider.name,
      detail:
        'This provider will receive DNS lookups. Sites may stop loading if it’s unavailable. There’s no fallback to unencrypted DNS.',
    }
  return {
    name: 'Custom configuration',
    detail:
      'The switch leaves private addresses and lists of servers behind. To choose a provider manually, open arc://settings/security.',
  }
}

export function DNSInvitation({
  id,
  checked,
  onChange,
}: {
  id: DNSReview
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <section className="switch-card switch-list">
      <CheckBox
        checked={checked}
        onChange={onChange}
        label={
          <span>
            <strong>Review Secure DNS after switching</strong>
            <small>
              Arc saved “{option(id).name}”. Include a reminder in the switch report. Your DNS settings
              won’t change.
            </small>
          </span>
        }
      />
    </section>
  )
}

function Comparison({ id, busy }: { id: DNSReview; busy: boolean }) {
  const [current, setCurrent] = useState<DNSReview>()
  const [confirmed, confirm] = useState(false)
  const [saving, save] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => {
    let active = true
    let changed = false
    function update(value: ResolverChoice) {
      if (!active) return
      setCurrent(value.mode === 'secure' ? providerID(value.endpoint) : value.mode)
      // A choice in another window invalidates an outstanding confirmation.
      confirm(false)
      fail('')
    }
    const remove = window.arc.on('resolverChanged', (value) => {
      changed = true
      update(value)
    })
    void request('secureDNS', undefined).then(
      (value) => {
        if (!changed) update(value)
      },
      () => {
        if (active && !changed) fail('Couldn’t read this browser’s DNS settings.')
      },
    )
    return () => {
      active = false
      remove()
    }
  }, [])
  const { value, detail, action } = option(id)
  const useChoice = async () => {
    if (!confirmed || saving || busy || !value) return
    save(true)
    try {
      await request('secureDNS', value)
    } catch {
      fail('Couldn’t change Secure DNS. Your previous setting is still in effect.')
    } finally {
      confirm(false)
      save(false)
    }
  }
  return (
    <div className="switch-dns">
      {current && <strong role="status">Current setting · {option(current).name}</strong>}
      {current && value && current === id ? (
        <span>This browser already uses Arc’s setting.</span>
      ) : (
        <>
          <span>{detail}</span>
          {current && value && (
            <>
              <CheckBox
                disabled={busy || saving}
                checked={confirmed}
                onChange={confirm}
                label="Change DNS for all Profiles, including Incognito"
              />
              <button className="secondary" disabled={!confirmed || saving || busy} onClick={useChoice}>
                {action}
              </button>
            </>
          )}
        </>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  )
}

export function ReviewDNS({ id, busy }: { id: DNSReview; busy: boolean }) {
  const [open, expand] = useState(false)
  return (
    <section className="switch-card switch-follow">
      <details onToggle={(event) => expand(event.currentTarget.open)}>
        <summary>
          <ShieldCheck size={17} />
          <span>
            Review Secure DNS<small>Arc saved “{option(id).name}”</small>
          </span>
          <ChevronRight size={14} />
        </summary>
        {open && <Comparison id={id} busy={busy} />}
      </details>
    </section>
  )
}
