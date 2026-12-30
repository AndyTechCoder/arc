import { draftReviewSize, type DraftReviewItem } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'
import { request } from '../store'
import { PagedReview, type RevealReview } from './PagedReview'

export function ReviewBoosts({
  ticket,
  profileId,
  name,
  total,
  checked,
  select,
  reveal,
}: {
  ticket: string
  profileId: string
  name: string
  total: number
  checked: string[]
  select: (id: string) => void
  reveal: RevealReview
}) {
  return (
    <PagedReview<DraftReviewItem>
      key={ticket}
      reveal={reveal}
      total={total}
      size={draftReviewSize}
      className="switch-resume"
      label={'Boost JavaScript drafts · ' + name}
      noun="items"
      summary={
        <>
          <span>
            Review JavaScript drafts · <bdi>{name}</bdi>
          </span>
          <b>
            {checked.length.toLocaleString()} of {total.toLocaleString()}
          </b>
        </>
      }
      hint={
        <>
          Choose only your own scripts. Drafts are stored as plain text in the local Library. They won’t
          run when you turn on a Boost.
          {!profileId && ' Changing the destination Profile below clears your shared draft selections.'}
        </>
      }
      load={async (offset) => {
        const reply = await request('switchArc', { op: 'boostScripts', ticket, profileId, offset })
        return reply.stage === 'boostScripts' ? reply.items : []
      }}
    >
      {(rows) =>
        rows.map((row) => (
          <CheckBox
            key={row.id}
            checked={checked.includes(row.id)}
            onChange={() => select(row.id)}
            label={
              <span>
                <strong>
                  <bdi dir="ltr">{row.host}</bdi>
                </strong>
                <small>
                  <bdi>{row.name}</bdi>
                </small>
                <small>
                  {row.bytes.toLocaleString()} bytes ·{' '}
                  {row.design ? 'Design available separately' : 'JavaScript only'}
                </small>
              </span>
            }
          />
        ))
      }
    </PagedReview>
  )
}
