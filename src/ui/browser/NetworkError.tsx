import { useEffect, useId, useRef, useState } from 'react'
import { CloudOff, TriangleAlert } from 'lucide-react'
import { settingsURL, siteSettingsEntry } from '../../shared/browserSettings'
import {
  certificateExplanation,
  networkFailure,
  mayLackHTTPS,
  type CertificateInfo,
} from '../../shared/networkFailure'
import { webURL } from '../../shared/urls'
import type { ID } from '../../shared/types'
import { current, get, pageById, request, useUI, type GuestState } from '../store'
import { closeCurrent, guestAction, openBar, openURL } from './navigation'

function message(copy: string, host: string, bold = true) {
  const [before, after] = copy.split('$host')
  if (after === undefined) return before
  const label = <bdi dir="ltr">{host || 'this site'}</bdi>
  return (
    <>
      {before}
      {bold ? <strong>{label}</strong> : label}
      {after}
    </>
  )
}

function date(value: number) {
  const day = new Date(value)
  if (Number.isNaN(day.getTime())) return 'Unknown'
  return day.toLocaleDateString(undefined, { dateStyle: 'long' })
}

function CertificateDetails({ id, origin, reason }: { id: ID; origin: string; reason: string }) {
  const [info, setInfo] = useState<CertificateInfo>()
  const guestId = useUI((s) => s.awake[id]?.guestId)
  const dates = useRef<HTMLDListElement>(null)
  useEffect(() => {
    if (info) dates.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [info])
  useEffect(() => {
    if (!origin || !guestId) return
    let current = true
    void request('failedCertificate', { id: guestId, reason, origin })
      .then((value) => {
        if (current) setInfo(value)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [guestId, origin, reason])
  return (
    <>
      <p>{certificateExplanation(reason)}</p>
      {info && (
        <dl className="certificate-dates" ref={dates}>
          {info.subject && (
            <>
              <dt>Subject</dt>
              <dd>
                <bdi>{info.subject}</bdi>
              </dd>
            </>
          )}
          {info.issuer && (
            <>
              <dt>Issuer</dt>
              <dd>
                <bdi>{info.issuer}</bdi>
              </dd>
            </>
          )}
          <dt>Valid from</dt>
          <dd>{date(info.from)}</dd>
          <dt>Expires on</dt>
          <dd>{date(info.until)}</dd>
          <dt>Current date</dt>
          <dd>{date(Date.now())}</dd>
        </dl>
      )}
    </>
  )
}

export function NetworkError({
  id,
  error,
  activate,
}: {
  id: ID
  error: NonNullable<GuestState['error']>
  activate: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const detailID = useId()
  const details = useRef<HTMLDivElement>(null)
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  const browser = useUI((s) => s.options.mode === 'browser')
  const back = useUI((s) => !!s.awake[id]?.back)
  const site = webURL(error.url)
  const host = site?.hostname ?? ''
  const reason = /^ERR_[A-Z0-9_]{1,80}$/.test(error.reason) ? error.reason : 'Error ' + error.code
  const { title, message: summary, help } = networkFailure(error.code, reason)
  const certificate = help === 'certificate'
  const offline = help === 'offline'
  const guestId = useUI((s) => s.awake[id]?.guestId)
  const [http, setHttp] = useState<{ id: number; host: string }>()
  useEffect(() => {
    if (!guestId || !mayLackHTTPS(error.code) || !error.url.startsWith('https:')) return
    let live = true
    void request('httpWarning', { id: guestId, url: error.url, code: error.code }).then(
      (host) => {
        if (live && host) setHttp({ id: guestId, host })
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [guestId, error])
  const [reconnected, setReconnected] = useState(false)
  const ready = useUI((s) => reconnected && s.focused && !s.panel && current(s).page?.id === id)
  useEffect(() => {
    if (!offline) return
    const network = () => setReconnected(navigator.onLine)
    window.addEventListener('online', network)
    window.addEventListener('offline', network)
    return () => {
      window.removeEventListener('online', network)
      window.removeEventListener('offline', network)
    }
  }, [offline])
  useEffect(() => {
    if (!ready) return
    // Wait a second for interfaces to settle. Changing documents, going
    // offline again, or switching away cancels the pending retry.
    const timer = setTimeout(() => {
      setReconnected(false)
      const state = get()
      if (
        navigator.onLine &&
        state.focused &&
        current(state).page?.id === id &&
        state.awake[id]?.error === error
      )
        void guestAction('recoverConnection', pageById(state, id), undefined, error.url)
    }, 1000)
    return () => clearTimeout(timer)
  }, [ready, id, error])
  const action = certificate ? (back ? 'Back to safety' : 'Close Tab') : 'Reload'
  const toggle = certificate
    ? expanded
      ? 'Hide advanced'
      : 'Advanced'
    : expanded
      ? 'Hide details'
      : 'Details'
  function proceed() {
    // A warning never offers a way around failed certificate verification.
    if (!certificate) void guestAction('reload', pageById(get(), id))
    else leave()
  }
  function leave() {
    if (get().awake[id]?.back) void guestAction('back', pageById(get(), id))
    else if (current().page?.id === id) closeCurrent()
  }
  useEffect(() => {
    if (expanded) details.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [expanded])
  if (http && http.id === guestId && !certificate) {
    const visit = () => {
      if (get().awake[id]?.error !== error) return
      void request('httpWarning', { id: http.id, url: error.url, code: error.code, proceed: true }).then(
        () => setHttp(undefined),
        () => setHttp(undefined),
      )
    }
    return (
      <div
        className="load-failed network-error"
        data-dark={dark || undefined}
        onFocus={activate}
        onPointerDown={activate}
      >
        <div>
          <div role="alert">
            <div className="network-symbol" aria-hidden="true">
              <TriangleAlert size={48} strokeWidth={2.2} />
            </div>
            <h1>This site doesn’t support a secure connection</h1>
            <p>
              Attackers can see and change information you send to or receive from{' '}
              <strong>
                <bdi dir="ltr">{http.host}</bdi>
              </strong>
              .
            </p>
            <p>It’s safest to visit this site later if you’re using a public network.</p>
          </div>
          <div className="error-actions">
            <button type="button" className="error-reload" onClick={leave}>
              {back ? 'Go back' : 'Close Tab'}
            </button>
            <button type="button" className="error-alternate" onClick={visit}>
              Continue to site
            </button>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div
      className="load-failed network-error"
      data-dark={dark || undefined}
      onFocus={activate}
      onPointerDown={activate}
    >
      <div>
        <div role="alert">
          <div className="network-symbol" aria-hidden="true">
            {certificate ? (
              <svg width="48" height="48" viewBox="0 0 48 48" fill="currentColor">
                <path d="M24 3 48 45H0Z" fill="#d93025" />
                <path fill="white" d="M22 17h4v13h-4zM22 34h4v4h-4z" />
              </svg>
            ) : offline ? (
              <CloudOff size={48} strokeWidth={1.6} />
            ) : (
              <svg width="33" height="42" viewBox="0 0 33 42" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M0 0H27V3H30V6H33V42H0ZM3 3V39H30V15H18V3ZM21 3V12H30V6H27V3Z"
                />
                <path d="M9 9H12V15H9ZM9 30H12V33H9ZM12 27H22V30H12ZM22 30H25V33H22Z" />
              </svg>
            )}
          </div>
          <h1>{message(title, host, false)}</h1>
          {summary && <p>{message(summary, host, help !== 'dns')}</p>}
          {(help === 'network' || help === 'proxy' || offline) && (
            <div className="network-suggestions">
              Try:
              <ul>
                {offline ? (
                  <>
                    <li>Checking the network cables, modem, and router</li>
                    <li>Reconnecting to Wi-Fi</li>
                  </>
                ) : (
                  <>
                    <li>Checking the connection</li>
                    <li>
                      <button type="button" className="error-link" onClick={() => setExpanded(true)}>
                        {help === 'proxy'
                          ? 'Checking the proxy address'
                          : 'Checking the proxy and the firewall'}
                      </button>
                    </li>
                  </>
                )}
              </ul>
            </div>
          )}
          {help === 'cookies' && browser && site && site.origin.length < 1900 && (
            <p>
              <button className="error-link" onClick={() => openURL(siteSettingsEntry(site.origin).url)}>
                Try deleting your cookies
              </button>
              .
            </p>
          )}
          <small>
            {certificate && 'NET::'}
            {reason}
          </small>
        </div>
        <div className="error-actions">
          <button type="button" className="error-reload" onClick={proceed}>
            {action}
          </button>
          {help && !offline ? (
            <button
              type="button"
              className="error-alternate"
              aria-controls={detailID}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {toggle}
            </button>
          ) : (
            !offline && (
              <button className="error-alternate" onClick={() => openBar('location')}>
                Edit Address
              </button>
            )
          )}
        </div>
        <div className="error-details" id={detailID} ref={details} hidden={!expanded}>
          {expanded &&
            (certificate ? (
              <CertificateDetails id={id} origin={site?.origin ?? ''} reason={reason} />
            ) : (
              <>
                {help === 'network' && (
                  <>
                    <h2>Check your Internet connection</h2>
                    <p>
                      Check any cables and reboot any routers, modems, or other network devices you may
                      be using.
                    </p>
                  </>
                )}
                {(help === 'proxy' || help === 'network') && (
                  <>
                    <h2>If you use a proxy server…</h2>
                    <p>
                      Check your proxy settings or contact your network administrator to make sure the
                      proxy server is working.
                    </p>
                  </>
                )}
                {help === 'dns' && (
                  <>
                    <h2>Check your DNS settings</h2>
                    <p>
                      Check your secure DNS settings. You may have configured a secure DNS server to
                      which connections are failing.
                    </p>
                    {browser && (
                      <button className="error-link" onClick={() => openURL(settingsURL('security'))}>
                        Check your Secure DNS settings
                      </button>
                    )}
                  </>
                )}
                {help === 'secure' &&
                  (error.code === -113 ? (
                    <>
                      <h2>Unsupported protocol</h2>
                      <p>
                        The client and server don’t support a common SSL protocol version or cipher
                        suite.
                      </p>
                    </>
                  ) : (
                    <p>Check that the server supports HTTPS at this address.</p>
                  ))}
                {help === 'extensions' && (
                  <>
                    <p>Try disabling your extensions.</p>
                    {browser && (
                      <button className="error-link" onClick={() => openURL('arc://extensions')}>
                        Manage Extensions
                      </button>
                    )}
                  </>
                )}
                {help === 'cookies' && (
                  <p>
                    Removing this site’s cookies may sign you out. If the problem continues, contact the
                    site owner.
                  </p>
                )}
                <button className="error-link" onClick={() => openBar('location')}>
                  Edit Address
                </button>
              </>
            ))}
        </div>
      </div>
    </div>
  )
}
