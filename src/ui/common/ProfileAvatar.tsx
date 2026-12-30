import { useUI } from '../store'
import { profilePalette } from '../../shared/profileColor'
import type { Profile } from '../../shared/types'
import { builtInAvatar, defaultAvatar } from '../../shared/profileAvatar'

// Copyright 2026 The Chromium Authors. BSD license in assets/credits/LICENSE.
// components/vector_icons/account_circle.icon at 156.0.8078.159.
const accountCircle =
  'M5.85 17.1a10.32 10.32 0 0 1 2.85 -1.54A9.75 9.75 0 0 1 12 15c1.15 0 2.25 0.19 3.3 0.56c1.05 0.37 2 0.89 2.85 1.54a7.67 7.67 0 0 0 1.36 -2.33A7.83 7.83 0 0 0 20 12c0 -2.21 -0.78 -4.11 -2.34 -5.66C16.11 4.78 14.21 4 12 4c-2.21 0 -4.11 0.78 -5.66 2.34C4.78 7.9 4 9.79 4 12c0 0.98 0.16 1.91 0.49 2.77a7.67 7.67 0 0 0 1.36 2.33Zm3.66 -5.11C8.84 11.31 8.5 10.48 8.5 9.5c0 -0.98 0.34 -1.81 1.01 -2.49C10.19 6.34 11.02 6 12 6c0.98 0 1.81 0.34 2.49 1.01c0.68 0.68 1.01 1.5 1.01 2.49c0 0.99 -0.34 1.81 -1.01 2.49C13.81 12.66 12.98 13 12 13c-0.98 0 -1.81 -0.34 -2.49 -1.01ZM12 22a9.69 9.69 0 0 1 -3.9 -0.79a9.99 9.99 0 0 1 -3.18 -2.14a9.99 9.99 0 0 1 -2.14 -3.18A9.69 9.69 0 0 1 2 12c0 -1.38 0.26 -2.68 0.79 -3.9a9.99 9.99 0 0 1 2.14 -3.18a9.99 9.99 0 0 1 3.18 -2.14A9.69 9.69 0 0 1 12 2c1.38 0 2.68 0.26 3.9 0.79a9.99 9.99 0 0 1 3.18 2.14a9.99 9.99 0 0 1 2.14 3.18A9.69 9.69 0 0 1 22 12a9.69 9.69 0 0 1 -0.79 3.9a9.99 9.99 0 0 1 -2.14 3.18a9.99 9.99 0 0 1 -3.18 2.14A9.69 9.69 0 0 1 12 22Zm2.5 -2.39a7.44 7.44 0 0 0 2.15 -1.11a7.44 7.44 0 0 0 -2.15 -1.11A7.96 7.96 0 0 0 12 17c-0.88 0 -1.71 0.13 -2.5 0.39A7.44 7.44 0 0 0 7.35 18.5A7.44 7.44 0 0 0 9.5 19.61A7.96 7.96 0 0 0 12 20c0.88 0 1.72 -0.13 2.5 -0.39Zm-1.43 -9.04c0.28 -0.28 0.43 -0.64 0.43 -1.07c0 -0.43 -0.14 -0.79 -0.43 -1.07C12.79 8.14 12.43 8 12 8c-0.43 0 -0.79 0.14 -1.07 0.43c-0.28 0.28 -0.43 0.64 -0.43 1.07c0 0.43 0.14 0.79 0.43 1.07c0.28 0.28 0.64 0.43 1.07 0.43c0.43 0 0.79 -0.14 1.07 -0.43ZM12 9.5Zm0 9Z'

type Picture = Partial<Pick<Profile, 'avatarIndex' | 'avatarColors' | 'icon' | 'profileColor'>>

export function useProfileDark() {
  return useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
}
function DefaultPortrait({ profile, size }: { profile?: Picture; size: number }) {
  const dark = useProfileDark()
  const { fill, stroke } =
    profile?.profileColor !== undefined
      ? profilePalette(profile.profileColor, dark)
      : (profile?.avatarColors ?? profilePalette('default', dark))
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
      style={{ display: 'block', flex: 'none' }}
    >
      <circle cx="24" cy="24" r="24" fill={fill} />
      <path transform="translate(12 12)" fill={stroke} d={accountCircle} />
    </svg>
  )
}

export function ProfileAvatar({
  profile,
  index = profile?.avatarIndex,
  size,
  fallback = profile?.icon,
}: {
  profile?: Picture
  index?: number
  size: number
  fallback?: string
}) {
  if (!builtInAvatar(index)) return fallback || null
  const style = { display: 'block', borderRadius: '50%', flex: 'none' }
  if (index === defaultAvatar) return <DefaultPortrait profile={profile} size={size} />
  return (
    <img
      alt=""
      aria-hidden="true"
      draggable={false}
      src={'avatars/' + index + '.png'}
      width={size}
      height={size}
      style={{ ...style, objectFit: index < defaultAvatar ? 'contain' : 'cover' }}
    />
  )
}
