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

export function RecentIcon({ profileId, origin }: { profileId: string; origin: string }) {
  const [image, show] = useState<string>()
  useEffect(() => {
    let active = true
    const load = () =>
      void request('permissionIcon', { profileId, origin })
        .then((value) => {
          if (active) show(value)
        })
        .catch(() => {})
    load()
    const off = window.arc.on('visitRecorded', (p) => {
      if (p === profileId) load()
    })
    return () => {
      active = false
      off()
    }
  }, [profileId, origin])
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
