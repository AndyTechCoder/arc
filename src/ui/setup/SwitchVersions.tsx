import type { SwitchPreview } from '../../shared/arcSwitch'

export function SwitchVersions({
  preview,
  compare,
}: {
  preview: SwitchPreview
  compare: (op: 'sidebar' | 'archiveVersion', name: string) => void
}) {
  const { sidebarVersions, archiveVersions, archiveBackup } = preview
  if (!sidebarVersions && !archiveVersions) return null
  return (
    <div className="switch-versions">
      {sidebarVersions && (
        <label className="switch-select">
          <span>Sidebar version</span>
          <select
            aria-label="Sidebar version"
            value={preview.sidebarFile ?? ''}
            title={preview.sidebarFile}
            onChange={(e) => compare('sidebar', e.target.value)}
          >
            {!preview.sidebarFile && <option value="">No readable sidebar</option>}
            {sidebarVersions.map((v) => (
              <option key={v.name} value={v.name}>
                {v.kind === 'current'
                  ? 'Current sidebar'
                  : v.kind === 'dated'
                    ? 'Backup · ' + v.date
                    : 'Arc Data Export.md'}
              </option>
            ))}
          </select>
        </label>
      )}
      {archiveVersions && (
        <label className="switch-select">
          <span>Archive version</span>
          <select
            aria-label="Archive version"
            value={archiveBackup?.name ?? 'current'}
            title={archiveBackup?.name}
            onChange={(e) => compare('archiveVersion', e.target.value)}
          >
            <option value="current">Current Archive</option>
            {archiveVersions.map((v) => (
              <option key={v.name} value={v.name}>
                {archiveVersions.some((other) => other.date === v.date && other.name !== v.name)
                  ? v.name
                  : 'Backup · ' + v.date}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="switch-fine">
        Choosing another version refreshes the preview and resets import options. The original files stay
        in place.
      </p>
      {preview.sidebarSource === 'dated' && (
        <p className="switch-fine">
          Using <strong>{preview.sidebarFile}</strong> for Spaces and tabs.
        </p>
      )}
      {archiveBackup && (
        <p className="switch-fine">
          {preview.archiveGroups.length ? (
            <>
              This backup may contain tabs you deleted. To recover them, select{' '}
              <strong>Archived tabs</strong> on the next screen and choose where they go.
            </>
          ) : (
            'This Archive backup has no tabs to recover.'
          )}
        </p>
      )}
    </div>
  )
}
