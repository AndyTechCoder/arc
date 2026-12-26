export function ArchiveMark({ size = 30 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 30 30"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <rect x="2.5" y="3" width="25" height="5.6" rx="1.7" />
      <path d="M4.6 8.6V23.1Q4.6 26.4 8 26.4H22Q25.4 26.4 25.4 23.1V8.6M11 13.8H19" />
    </svg>
  )
}
