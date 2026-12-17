export function ProfileRename() {
  return (
    <svg
      viewBox="0 0 22 16"
      width="21"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.12"
      strokeLinecap="round"
    >
      <path d="M14.9 4.4H3.5C2 4.4 1.6 5.3 1.6 6.4v4.1c0 1.2.6 2.05 2 2.05H16c1.2 0 2-.65 2-2V6.25" />
      <path d="m11.8 9 .83-2.06 6.59-6.45 1.28 1.35L14 8.16Z" stroke="none" fill="currentColor" />
      <path d="m18.3 1.23 1.43 1.27" stroke="var(--pref-bg)" strokeWidth=".76" />
      {[5, 7.6, 10.2].map((x) => (
        <circle key={x} cx={x} cy="8.45" r=".88" fill="currentColor" stroke="none" />
      ))}
    </svg>
  )
}

export function FolderMark() {
  return (
    <svg className="profile-directory" width="15" height="13" viewBox="0 0 15 13" fill="none">
      <defs>
        <linearGradient id="dir-shade" x1=".35" y1="0" x2=".62" y2="1">
          <stop stopColor="#93ddfa" />
          <stop offset="1" stopColor="#479fd3" />
        </linearGradient>
      </defs>
      <path
        d="M.6 2.2Q.6.73 2 .73h3.15q.5 0 .88.36L7.2 2h5.82q1.4 0 1.4 1.45v7.55Q14.42 12.4 13 12.4H2Q.6 12.4.6 11Z"
        fill="#4585B4"
        stroke="#19557e"
        strokeWidth=".55"
      />
      <rect x="1.12" y="2.5" rx=".7" width="12.68" height="3" fill="#f4faff" />
      <rect x=".5" y="3.05" rx="1.35" width="14" height="9.66" fill="url(#dir-shade)" />
      <g opacity=".57" stroke="#27668d" strokeWidth=".65" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="7.5" cy="7.85" r="2.72" />
        <path d="M7.5 6.27v2.8m-1.15-1.1 1.15 1.18 1.15-1.18" />
      </g>
    </svg>
  )
}

const symbols = {
  'Privacy and Security': (
    <g>
      <path d="M6 11q0-1.6 1.6-1.6h8.8Q18 9.4 18 11v7.4Q18 20 16.4 20H7.6Q6 20 6 18.4Z" />
      <path
        d="M8.4 10V7.6a3.6 3.6 0 0 1 7.2 0v2.45"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </g>
  ),
  Passwords: (
    <path
      fillRule="evenodd"
      d="M12 1.7a5.4 5.4 0 0 1 1.57 10.57l2.38 2.44-1.94 1.93 1.87 1.86-3.52 3.64q-.34.34-.78 0l-2.14-2.3v-7.63A5.52 5.52 0 0 1 12 1.7Zm0 2.6a1.37 1.37 0 1 0 .01 2.74A1.37 1.37 0 0 0 12 4.3Z"
    />
  ),
  'Credit Cards': (
    <g fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 18.1H4.4q-1.65 0-1.65-1.65V6.5q0-1.65 1.65-1.65h15.2q1.65 0 1.65 1.65v5M2.9 9.2h18.2" />
      <path
        strokeWidth="1"
        d="m11.3 14.9 1.36-1v5.1m1.61-3.99q.13-1.23 1.45-1.23c1.74 0 1.74 1.6.65 2.76l-2.17 2.28h3.1m1.25-3.91q.32-1.15 1.67-1.15c1.8 0 1.85 2.48-.02 2.48h-.73.65c2.3 0 2.15 2.72 0 2.72q-1.23 0-1.68-1.03"
      />
    </g>
  ),
  Notifications: (
    <path d="M10.54 5.06a1.46 1.46 0 0 1 2.92 0c3.38 1.03 3.9 3.78 4.07 6.3.14 2.51.84 3.26 1.93 4.4.72.83.45 2.08-.82 2.08H5.36c-1.27 0-1.54-1.25-.82-2.08 1.09-1.14 1.79-1.89 1.93-4.4.17-2.52.7-5.27 4.07-6.3ZM9.5 19.2h5a2.62 2.62 0 0 1-5 0Z" />
  ),
  'Clear Browsing Data': (
    <g>
      <path d="M5.4 7.1H18.6l-.73 12.47c-.1 1.34-.9 1.94-2.11 1.94H8.24c-1.21 0-2.01-.6-2.11-1.94Z" />
      <path
        stroke="currentColor"
        strokeLinecap="round"
        fill="none"
        d="M4.2 6.85h15.6M8.6 6.8V4.9Q8.6 3.4 10 3.4h4q1.4 0 1.4 1.5v1.9"
        strokeWidth="1.52"
      />
      <path
        stroke="var(--tile)"
        strokeLinecap="round"
        strokeWidth="1"
        d="M9 9.6l.35 9.2M12 9.6v9.2M15 9.6l-.35 9.2"
      />
    </g>
  ),
}
export function DataRow({ title, action }: { title: keyof typeof symbols; action: () => void }) {
  return (
    <button className="pref-action" onClick={action}>
      <i>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          {symbols[title]}
        </svg>
      </i>
      <span>{title}</span>
      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden>
        <path
          d="M1.75 7.5h10.6M8.1 3.25 12.5 7.5l-4.4 4.25"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.1"
        />
      </svg>
    </button>
  )
}
