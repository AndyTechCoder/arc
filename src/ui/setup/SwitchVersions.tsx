import type { SwitchPreview, SwitchVersionAction, DatedSwitchFile } from '../../shared/arcSwitch'

function VersionMenu({
  versions,
  backup,
  title,
  current,
  onChange,
}: {
  versions: DatedSwitchFile[]
  backup?: DatedSwitchFile
  title: string
  current: string
  onChange: (file: string) => void
}) {
  return (
    <label className="switch-select">
      <span>{title}</span>
      <select
        aria-label={title}
        value={backup?.name ?? 'current'}
        title={backup?.name}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="current">{current}</option>
        {versions.map((v) => (
          <option key={v.name} value={v.name}>
            {versions.some((other) => other.date === v.date && other.name !== v.name)
              ? v.name
              : 'Backup · ' + v.date}
          </option>
        ))}
      </select>
    </label>
  )
}

export function SwitchVersions({
  preview,
  compare,
}: {
  preview: SwitchPreview
  compare: (op: SwitchVersionAction, name: string) => void
}) {
  const { sidebarVersions, archiveVersions, archiveBackup, windowVersions, windowBackup } = preview
  if (!sidebarVersions && !archiveVersions && !windowVersions) return null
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
      {windowVersions && (
        <VersionMenu
          versions={windowVersions}
          backup={windowBackup}
          title="Window layout"
          current="Current layout"
          onChange={(name) => compare('windowVersion', name)}
        />
      )}
      {archiveVersions && (
        <VersionMenu
          versions={archiveVersions}
          backup={archiveBackup}
          title="Archive version"
          current="Current Archive"
          onChange={(name) => compare('archiveVersion', name)}
        />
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
      {windowBackup && (
        <p className="switch-fine">
          <strong>
            {windowBackup.count} {windowBackup.count === 1 ? 'window' : 'windows'}
          </strong>
          {windowBackup.focus && (
            <>
              {' '}
              · <bdi>{windowBackup.focus}</bdi> in front
            </>
          )}
          {windowBackup.width && <> · {windowBackup.width} pt sidebar</>}
          {windowBackup.hidden === true && ' · Sidebar hidden'}
          <br />
          Select <strong>Window and Sidebar</strong> on the next screen to apply this layout. Your tabs
          still come from the selected sidebar.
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
