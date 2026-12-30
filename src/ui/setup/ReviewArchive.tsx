import { archiveReviewSize, type ArchiveReviewItem, type SwitchPreview } from '../../shared/arcSwitch'
import { request } from '../store'
import { PagedReview, type RevealReview } from './PagedReview'

export function ReviewArchive({
  ticket,
  group,
  reveal,
}: {
  ticket: string
  group: SwitchPreview['archiveGroups'][number]
  reveal: RevealReview
}) {
  const action = group.count === 1 ? 'Review item' : 'Review items'
  return (
    <PagedReview<ArchiveReviewItem>
      key={ticket}
      reveal={reveal}
      total={group.count}
      size={archiveReviewSize}
      className="switch-archive-review"
      label={action + ' in Archive for ' + group.label}
      noun="items"
      summary={<span>{action}</span>}
      load={async (offset) => {
        const reply = await request('switchArc', {
          op: 'archivePage',
          ticket,
          group: group.index,
          offset,
        })
        return reply.stage === 'archivePage' ? reply.items : []
      }}
    >
      {(rows, offset) => (
        <ol tabIndex={-1} aria-label={'Archive items for ' + group.label} start={offset + 1}>
          {rows.map(({ title, detail, when }, i) => {
            const date = new Date(when)
            const action = group.count === 1 ? 'Review item' : 'Review items'
            return (
              <li key={offset + i}>
                <span>
                  <strong>
                    <bdi>{title}</bdi>
                  </strong>
                  {title !== detail && (
                    <small>
                      <bdi dir="ltr">{detail}</bdi>
                    </small>
                  )}
                </span>
                <time dateTime={date.toISOString()} title={date.toLocaleString()}>
                  {date.toLocaleDateString(undefined, { dateStyle: 'medium' })}
                </time>
              </li>
            )
          })}
        </ol>
      )}
    </PagedReview>
  )
}
