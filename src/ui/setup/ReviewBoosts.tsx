import { draftReviewSize, type DraftCategory, type DraftReviewItem } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'
import { request } from '../store'
import { PagedReview, type RevealReview } from './PagedReview'

export function ReviewBoosts({
  category,
  ticket,
  profileId,
  name,
  total,
  checked,
  select,
  reveal,
}: {
  category: DraftCategory
  ticket: string
  profileId: string
  name: string
  total: number
  checked: string[]
  select: (id: string) => void
  reveal: RevealReview
}) {
  const language = category === 'boostScripts' ? 'JavaScript' : 'CSS'
  return (
    <PagedReview<DraftReviewItem>
      key={ticket}
      reveal={reveal}
      total={total}
      size={draftReviewSize}
      className="switch-resume"
      label={'Boost ' + language + ' drafts · ' + name}
      noun="items"
      summary={
        <>
          <span>
            Review {language} drafts · <bdi>{name}</bdi>
          </span>
          <b>
            {checked.length.toLocaleString()} of {total.toLocaleString()}
          </b>
        </>
      }
      hint={
        <>
          {category === 'boostScripts'
            ? 'Choose only your own scripts.'
            : 'Check these style sheets for external resources and changes to page content.'}{' '}
          Drafts are stored as plain text in the local Library. Turning on a Boost leaves them off.
          {!profileId && ' Changing the destination Profile below clears your shared draft selections.'}
        </>
      }
      load={async (offset) => {
        const reply = await request('switchArc', { op: category, ticket, profileId, offset })
        return reply.stage === category ? reply.items : []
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
                  {row.design ? 'Design available separately' : language + ' draft'}
                </small>
              </span>
            }
          />
        ))
      }
    </PagedReview>
  )
}
