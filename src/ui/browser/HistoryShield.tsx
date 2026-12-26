// Chromium on macOS draws a clipped ellipse against the pane edge and
// centers its arrow in the exposed half. Mirror both for Forward.
export function HistoryShield() {
  return (
    <div className="history-swipe" aria-hidden="true">
      <span>
        <svg
          width="50"
          height="50"
          viewBox="0 0 64 64"
          fill="none"
          stroke="white"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="9"
        >
          <path d="M31 11 10 32 31 53M10 32H54" />
        </svg>
      </span>
    </div>
  )
}
