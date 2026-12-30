// Paths from the Chromium 156 WebUI. Regenerate with scripts/settings-icons.py.
// Copyright 2024 and 2026 The Chromium Authors. See assets/page-menu/LICENSE.
import glyphs from '../../../assets/webui/settings-icons.json'
import type { SettingsRoute } from '../../shared/browserSettings'

export const sections = [
  '',
  'autofill',
  'privacy',
  'performance',
  'ai',
  'appearance',
  'search',
  'defaultBrowser',
  'languages',
  'downloads',
  'accessibility',
  'system',
  'reset',
  'extensions',
  'help',
] as const satisfies readonly (SettingsRoute | 'extensions')[]

type Section = (typeof sections)[number]

export function SectionIcon({ section }: { section: Section | 'external' }) {
  // The magic button comes from settings20. The other paths use a 24-unit grid.
  return (
    <svg
      width="20"
      height="20"
      viewBox={section === 'ai' ? '0 0 20 20' : '0 0 24 24'}
      aria-hidden="true"
      fill="currentColor"
    >
      <path d={glyphs[section]} />
    </svg>
  )
}

export function OutboundIcon() {
  return <SectionIcon section="external" />
}

export type SiteIconName = Extract<keyof typeof glyphs, `${string}:${string}`>
export function SiteIcon({ name, className }: { name: SiteIconName; className?: string }) {
  const box = name.startsWith('privacy:')
    ? '0 -960 960 960'
    : name.startsWith('settings20:')
      ? '0 0 20 20'
      : '0 0 24 24'
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      width="20"
      height="20"
      viewBox={box}
      className={className}
    >
      <path d={glyphs[name]} />
    </svg>
  )
}
