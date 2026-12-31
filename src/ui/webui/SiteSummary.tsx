import { useEffect, useState } from 'react'
import { settingsPages } from '../../shared/browserSettings'
import { request } from '../store'
import { categories } from './SiteCategories'

export const names = new Map(
  categories.map((item) => {
    const label = settingsPages[item.route]
    return [
      item.key,
      ['javascript', 'hid', 'usb', 'midi', 'bluetooth'].includes(item.key) ? label : label.toLowerCase(),
    ]
  }),
)

export function DefaultSiteIcon() {
  return <span aria-hidden="true" className="ws-default-favicon ws-icon" />
}

export function RecentIcon({
  profileId,
  origin,
  template,
}: {
  profileId: string
  origin: string
  template?: string
}) {
  const [image, show] = useState<string>()
  useEffect(() => {
    let active = true
    const load = () =>
      void (
        template
          ? request('siteSearchIcon', { profileId, template })
          : request('permissionIcon', { profileId, origin })
      )
        .then((value) => {
          if (active) show(value)
        })
        .catch(() => {})
    load()
    const refresh = (p: string) => {
      if (p === profileId) load()
    }
    const off = window.arc.on('visitRecorded', refresh)
    const clear = window.arc.on('historyChanged', refresh)
    return () => {
      active = false
      off()
      clear()
    }
  }, [profileId, origin, template])
  return image ? <img className="ws-icon" src={image} alt="" draggable={false} /> : <DefaultSiteIcon />
}

export function ReviewHeading({ count }: { count: number }) {
  return (
    <span className="ws-name">
      <strong>
        Permissions removed from {count} {count === 1 ? 'site' : 'sites'}
      </strong>
      <span className="ws-detail">
        To protect your privacy, permissions were removed from {count === 1 ? 'a site' : 'some sites'}
      </span>
    </span>
  )
}
