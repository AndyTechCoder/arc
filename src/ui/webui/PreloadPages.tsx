import type { Profile } from '../../shared/types'
import { editProfile, Group, Switch } from './Rows'
import { RadioChoices } from './RadioChoices'
import { useExtensions } from '../browser/Utility'

type Level = 'standard' | 'extended'

const options = (['extended', 'standard'] as const).map((value) => {
  const extended = value === 'extended'
  return {
    value,
    label: extended ? 'Extended preloading' : 'Standard preloading',
    detail: extended
      ? 'Links to other sites can also open a direct connection. Those sites can see your IP address before you click.'
      : 'Prepare connections within the site you’re visiting',
    more: 'More info about turning on ' + value + ' preloading',
    explanation: (
      <div className="ws-preload-details">
        <div>
          <span>When on</span>
          <p>Links can open faster</p>
          <p>
            {extended
              ? 'Arc Rebuilt can connect to other sites when you rest the pointer on a link.'
              : 'Arc Rebuilt can connect to another part of the same site, like its help center.'}
          </p>
        </div>
        <div>
          <span>Things to consider</span>
          <p>
            Connections share your IP address. Arc Rebuilt waits for you to open the link before
            requesting the page or sending cookies.
          </p>
          {extended && <p>Connections go directly to sites without a Google proxy.</p>}
        </div>
      </div>
    ),
  }
})

export function PreloadPages({ profile }: { profile: Profile }) {
  const { items } = useExtensions(profile.id, true, true)
  const controller = items.find(
    (item) => !item.disabled && item.privacySettings?.networkPredictionEnabled === false,
  )
  const level = controller ? 'off' : profile.preloadPages
  const selected = level === 'standard' || level === 'extended' ? level : undefined
  function save(value: Level | 'off') {
    editProfile(profile.id, (p) => {
      p.preloadPages = value
    })
  }
  return (
    <Group title="Speed">
      <Switch
        label="Preload pages"
        value={!!selected}
        change={(on) => save(on ? 'standard' : 'off')}
        disabled={!!controller}
        detail="Prepare HTTPS connections when you hover over links. Pages load only after you click."
        enforcedBy={controller?.name}
        learnMore={{ label: 'Learn more about preload pages', topic: 'performance_preload_pages' }}
      />
      <RadioChoices<Level>
        key={profile.id}
        label="Preload pages"
        selected={selected}
        choices={options}
        choose={save}
        initiallyOpen={false}
      />
    </Group>
  )
}
