import { SystemSymbol } from './SystemSymbol'

export function ConnectionIcon({ secure }: { secure: boolean }) {
  return (
    <SystemSymbol name={secure ? 'siteLock' : 'siteUnlocked'}>
      {secure ? (
        <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden>
          <path d="M1.5 6V4a3.5 3.5 0 0 1 7 0v2H7.2V4a2.2 2.2 0 0 0-4.4 0v2Z" />
          <rect x=".25" y="5.75" width="9.5" height="8" rx="1.3" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
          <path d="M3.3 2.8A3.8 3.8 0 0 1 11 4v2h.25c.72 0 1.25.59 1.25 1.25v4L7.25 6h2.3V4a2.45 2.45 0 0 0-4.9 0v.15Zm-1.6 3.6L9.1 14h-6C2.18 14 1.5 13.46 1.5 12.5V7.45q0-.65.2-1.05" />
          <path
            d="M.8 1.05 13 13.25"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.5"
          />
        </svg>
      )}
    </SystemSymbol>
  )
}

export function DeveloperInfo() {
  return (
    <SystemSymbol name="developerInfo">
      <svg width="7" height="14" viewBox="0 0 7 14" fill="currentColor" aria-hidden>
        <circle cx="3.5" cy="1.75" r="1.35" />
        <path d="M1 4.75h3.5v7H7v1.7H0v-1.7h2.5V6.4H1Z" />
      </svg>
    </SystemSymbol>
  )
}
