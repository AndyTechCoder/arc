import { pinReviewSize, type PinVisitReview, type SwitchProfile } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'
import { request } from '../store'
import { PagedReview, type RevealReview } from './PagedReview'

export function ReviewPins({
  ticket,
  profile,
  checked,
  select,
  reveal,
}: {
  ticket: string
  profile: SwitchProfile
  checked: string[]
  select: (id: string) => void
  reveal: RevealReview
}) {
  const total = profile.pinVisits ?? 0
  return (
    <PagedReview<PinVisitReview>
      key={ticket}
      reveal={reveal}
      total={total}
      size={pinReviewSize}
      className="switch-resume"
      label="Pages visited from pins"
      noun="visits"
      summary={
        <>
          <span>
            Review pages visited from pins · <bdi>{profile.name}</bdi>
          </span>
          <b>
            {checked.length.toLocaleString()} of {total.toLocaleString()}
          </b>
        </>
      }
      hint="Choose where to resume. Each pin keeps its saved address for Reset. Only select pages you recognize."
      load={async (offset) => {
        const reply = await request('switchArc', {
          op: 'pinVisits',
          ticket,
          profileId: profile.id,
          offset,
        })
        return reply.stage === 'pinVisits' ? reply.visits : []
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
                  <bdi>{row.name}</bdi>
                </strong>
                <small>
                  <bdi>{row.location}</bdi>
                </small>
                <small>
                  Saved <bdi dir="ltr">{row.saved}</bdi>
                </small>
                <small>
                  Resume at <bdi dir="ltr">{row.current}</bdi>
                </small>
                <small>
                  {new Date(row.time).toLocaleDateString(undefined, { dateStyle: 'medium' })} · Back{' '}
                  {row.back} · Forward {row.forward}
                </small>
              </span>
            }
          />
        ))
      }
    </PagedReview>
  )
}
