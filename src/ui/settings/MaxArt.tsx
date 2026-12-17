import type { MaxFeature } from '../../shared/max'

// Draw the illustrations in points so the Settings pane keeps sharp edges
// on both 1x and Retina screens. Nothing is fetched when this tab opens.
const rotations = [0, 90, 180, 270]
export function MaxGlyph({ size }: { size: number; strokeWidth: number }) {
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden>
      <g stroke="currentColor" fill="none" strokeWidth="1.55" strokeLinecap="round">
        {rotations.map((a) => (
          <path
            key={a}
            transform={'rotate(' + a + ')'}
            d="M-2.82-2.82a4.68 4.68 0 1 1 5.64 0L0-.5l-2.82-2.32M0-.5v-5.8"
          />
        ))}
      </g>
    </svg>
  )
}

function Blossom({ x, y, scale, angle }: { x: number; y: number; scale: number; angle: number }) {
  return (
    <g transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ') scale(' + scale + ')'}>
      {rotations.map((a) => (
        <g key={a} transform={'rotate(' + a + ')'}>
          <circle r="8.35" cy="-13.5" fill="#ff999a" />
          <path d="M0-7 6.65 0 0 7-6.65 0Z" fill="#ff999a" />
        </g>
      ))}
      <path
        d="M0-13.5V-5.7M13.5 0H5.7M0 13.5V5.7M-13.5 0H-5.7"
        stroke="#333cff"
        strokeWidth="2.9"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M0-6 Q2-2 6 0 Q2 2 0 6 Q-2 2-6 0 Q-2-2 0-6Z"
        fill="#ff999a"
        stroke="#333cff"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
    </g>
  )
}
export function MaxTile() {
  return (
    <svg aria-hidden className="max-tile" width="24" height="24" viewBox="0 0 24 24">
      <Blossom x={12} y={12} scale={0.32} angle={0} />
    </svg>
  )
}
export function Banner() {
  return (
    <div className="pref-hero max-hero" aria-label="Arc Max" role="img">
      <svg height="128" width="684" viewBox="0 0 684 128" aria-hidden>
        <Blossom x={4} y={8} scale={0.82} angle={-32} />
        <Blossom x={102.5} y={76.7} scale={1} angle={32.6} />
        <Blossom x={205} y={19} scale={0.4} angle={20} />
        <Blossom x={444.5} y={12.8} scale={0.59} angle={-24} />
        <Blossom x={479} y={57.5} scale={0.59} angle={21} />
        <Blossom x={681.5} y={88} scale={0.82} angle={-31} />
        <svg x="288" y="40" width="108" height="48" viewBox="0 0 108 48">
          <g
            stroke="#fffbed"
            strokeWidth="3.72"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          >
            <path d="M33.5 39.5Q32 38 31.2 34L30 26.5Q25 33 18.7 28.5L20.2 38A7.13 7.13 0 0 1 6.1 40.5L1.94 15Q1.2 10.1 5.51 7.94Q8.6 6.3 12 8L22 14 29 5.2C32.7 .6 40.12 2.1 41 8L43.6 21" />
            <path d="M72.3 26.2 77.4 22.1 72.7 12.75A7 7 0 1 1 85.08 6.7L88.6 13.74 94.6 8.9A7.1 7.1 0 0 1 103.6 19.9L95.2 26.35 99.8 35.6A7.16 7.16 0 1 1 87 42L84 35.5 80 38.6" />
            <path
              d="M37.6 31.1 50 5.78A7.02 7.02 0 0 1 62.65 5.78L75.1 31.1A7.08 7.08 0 0 1 62.4 37.36L56.38 25.15 50.4 37.36A7.11 7.11 0 1 1 37.6 31.1Z"
              fill="#333cff"
            />
          </g>
        </svg>
        <Blossom x={287.8} y={64} scale={0.48} angle={-25} />
      </svg>
    </div>
  )
}

function Tidy() {
  return (
    <>
      <rect width="188" height="119" fill="#d6d2f5" />
      <path
        d="M-9 54 q2.3 0 4.6 4 t4.6 4 t4.6 -4 t4.6 -4 t4.6 4 t4.6 4 t4.6 -4 t4.6 -4 t4.6 4 t4.6 4 t4.6 -4 t4.6 -4 t4.6 4 t4.6 4 t4.6 -4 t4.6 -4 t4.6 4 t4.6 4 t4.6 -4 t4.6 -4 t4.6 4 t4.6 4 t4.6 -4"
        fill="none"
        stroke="#c1bedc"
        strokeLinecap="round"
        strokeWidth="3.6"
      />
      <g fill="#7274a0">
        <path d="M128.2 49.9a1.44 1.44 0 0 1 2.8.8l-3.5 10.9-2.9-.93zM121 59l10 3.2-.6 1.8-10.4-3zM120 62l10.5 3.2.9 5.2-4.4-.9.1-2.4-1.2 2.1-3.06-.87.1-2-1.14 1.7-4.83-1.4z" />
        <path
          d="m155 54 11.5 11.5 M166.5 54 155 65.5"
          stroke="#7274a0"
          strokeWidth="2.12"
          strokeLinecap="round"
        />
      </g>
    </>
  )
}

function Instant() {
  return (
    <>
      <rect width="188" height="119" fill="#6ebbd8" />
      <rect y="31" width="188" height="88" fill="#5f93ab" opacity=".45" />
      <rect y="33" width="188" height="86" fill="#d4e9f2" />
      <text x="38" y="61" fontSize="14.8" fill="#0f1556" fontWeight="500">
        Searching the web…
      </text>
      {Array.from({ length: 8 }, (_, i) => (
        <path
          key={i}
          d="M20.5 47.5v2.4"
          stroke="#63767d"
          strokeWidth="2"
          strokeLinecap="round"
          transform={'rotate(' + i * 45 + ' 20.5 55.4)'}
        />
      ))}
      <rect x="16" y="80" width="156" height="15.5" rx="3" fill="#b9cfd8" />
      <rect x="16" y="107" width="156" height="16" rx="3" fill="#b9cfd8" />
    </>
  )
}

function Titles() {
  return (
    <>
      <rect width="188" height="119" fill="#a67197" />
      <rect x="9" y="46.5" rx="10" width="170" height="32" fill="#4c2645" opacity=".18" />
      <rect x="9" y="45" rx="10" width="170" height="32" fill="#f7f1f5" />
      <path d="M19 56q0-.6 2-.4L34 58v8.5L19 61z" fill="#76065a" />
      <text x="50" y="61" fontWeight="550" fontSize="11.6" fill="#dcd1da">
        Interior Design Book
      </text>
      <g fill="#393eff" fontWeight="510">
        <text x="41" y="61" fontSize="11.6">
          Interior Design Book
        </text>
        <text x="41" y="71.3" fontSize="8">
          Double-click to rename
        </text>
        {[
          [24, 45],
          [32, 40],
          [38, 51],
          [29, 66],
          [47, 72],
          [97, 49],
          [102, 82],
          [111, 76],
          [114, 71],
          [120, 65],
          [128, 48],
          [137, 39],
          [144, 44],
          [146, 71],
          [152, 75],
          [155, 51],
          [164, 64],
          [158, 77],
        ].map(([cx, cy]) => (
          <circle key={cx} cx={cx} cy={cy} r=".98" />
        ))}
      </g>
    </>
  )
}
function Downloads() {
  return (
    <>
      <rect width="188" height="119" fill="#333cff" />
      <rect x="11" width="168" height="57" y="31" rx="9.8" fill="#fafafd" />
      <path d="M26 87h8l-4 4.3z" fill="#fafafd" />
      <g fontSize="9.6" letterSpacing=".06" fontWeight="490" fill="#888ac2">
        <text x="20.3" y="47.3">
          Download renamed to:
        </text>
        <text x="20.3" y="63.3" fontSize="10.9" fill="#111354" fontWeight="540">
          Navan Itinerary.pdf
        </text>
        <text x="20.3" y="78.8" textDecoration="line-through">
          387494875.pdf
        </text>
      </g>
      <path
        d="m147.5 40-2.2 2.3 2.2 2.1m-2.2-2.1h4.2c3 0 3.2 4.5.1 4.5h-1.1m13-5.5 5.1 5.2m0-5.2-5.1 5.2"
        stroke="#afaed4"
        strokeWidth="1.38"
        strokeLinecap="round"
        fill="none"
      />
    </>
  )
}

function Chat() {
  return (
    <>
      <defs>
        <linearGradient id="message-screen">
          <stop offset="0" stopColor="#e6e5e4" />
          <stop offset=".45" stopColor="#e7e6e6" />
          <stop offset=".84" stopColor="#fcf9f8" />
        </linearGradient>
      </defs>
      <rect width="188" height="119" fill="#1abc7d" />
      <rect
        x="18"
        y="38"
        width="190"
        height="45"
        rx="10"
        fill="#07593c"
        opacity=".55"
        style={{ filter: 'blur(7px)' }}
      />
      <rect x="18" y="37" width="190" height="45" rx="10" fill="url(#message-screen)" />
      <g fill="none" stroke="#101010" strokeWidth="1.1">
        <circle cx="36.7" cy="58.4" r="3.83" />
        <path d="m39.5 61.1 2 2" strokeLinecap="round" />
      </g>
      <rect
        x="53"
        y="49.5"
        width="61.3"
        height="19"
        rx="9.5"
        fill="#00c275"
        style={{ filter: 'drop-shadow(0 0 5px #00c27565)' }}
      />
      <text x="83.65" y="63" fontWeight="650" textAnchor="middle" fontSize="10.7" fill="white">
        ChatGPT
      </text>
      <text x="124" y="64" fontSize="14.5" fontWeight="600" fill="#c2bfbe">
        Send a Message…
      </text>
    </>
  )
}

function Gallery() {
  return (
    <>
      <defs>
        <linearGradient id="art-floor" x1="0" x2=".7" y1="0" y2="1">
          <stop stopColor="#756752" />
          <stop offset="1" stopColor="#dac2a2" />
        </linearGradient>
        <clipPath id="art-clip">
          <rect x="20" y="17.5" width="146" height="122" rx="5" />
        </clipPath>
        <pattern
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          id="art-tile"
          patternTransform="rotate(24)"
        >
          <circle cx="2.5" cy="2.5" r=".9" fill="#47311e" opacity=".38" />
        </pattern>
      </defs>
      <rect width="188" height="119" fill="#c9cbfa" />
      <rect
        x="20"
        y="19"
        width="146"
        height="122"
        rx="5"
        fill="#111354"
        opacity=".15"
        style={{ filter: 'blur(1px)' }}
      />
      <g clipPath="url(#art-clip)">
        <rect x="20" y="17" width="146" height="104" fill="url(#art-floor)" />
        <rect x="20" y="17" width="146" height="55" fill="url(#art-tile)" />
        <path fill="#e5d3bc" d="M20 17h30l19 55H20z" />
        <path fill="#292718" d="m16 54 28-14 37 35H16z" />
        <path fill="#56351d" d="m47 24 37-15 28 21-25 27-18-8V39z" />
        <path fill="#e9dbc6" d="m46 24 12-7 39 18-11 6z" />
        <path fill="#675031" d="m90 13 27 9 16-9 9 12-23 17-26-8z" />
        <path fill="#af7141" d="m149 46 15-9 12 6-19 19zM112 65l12-6 25 12-23 9z" />
        <circle cx="125" cy="45" r="3" fill="#1d2219" />
        <path d="M119 50q4-5 9-2l3 9-7 1-3-2z" fill="#293531" />
        {[
          [28, 25, 4.4],
          [35, 33, 3],
          [27, 41, 5.7],
          [20, 60, 4],
          [34, 58, 3.5],
          [73, 53, 4.3],
          [87, 47, 3.1],
          [100, 34, 2],
          [101, 44, 4.8],
          [113, 53, 2.7],
          [114, 22, 4.4],
          [135, 47, 6.9],
          [137, 28, 3.5],
          [152, 55, 4.3],
        ].map(([x, y, r]) => (
          <g key={x}>
            <path d={'M' + x + ' 17V' + y} stroke="#59432d" strokeWidth=".4" />
            <circle
              cx={x}
              cy={y}
              r={r}
              fill="#f6e8d6"
              style={{ filter: 'drop-shadow(0 0 1px #ffbf7380)' }}
            />
            <circle cx={x - 0.3} cy={y + 0.5} r={r * 0.72} fill="#fffbf5" />
          </g>
        ))}
        <rect x="20" y="67.4" width="146" height="58" fill="white" />
        <circle cx="29.8" cy="79" r="1.45" fill="#b4b8c9" />
        <circle cx="29.8" cy="109.4" r="1.45" fill="#b4b8c9" />
        <g fontSize="5.95" fontWeight="500" letterSpacing="0" fill="#121851">
          <text x="35.3" y="81.4">
            A light-filled space in the heart of the
          </text>
          <text x="35.3" y="90.2">
            arts district, dedicated to contemporary
          </text>
          <text x="35.3" y="99">
            photography.
          </text>
          <text x="35.3" y="111.8">
            Exhibits span genres, styles and
          </text>
          <text x="35.3" y="120.5">
            cultures.
          </text>
        </g>
      </g>
    </>
  )
}
const art = {
  tidyTabs: Tidy,
  instantLinks: Instant,
  hoverCards: Gallery,
  tidyTitles: Titles,
  tidyDownloads: Downloads,
  chatGPT: Chat,
}

export function MaxArt({ feature }: { feature: MaxFeature }) {
  const Illustration = art[feature]
  return (
    <svg className="max-art" viewBox="0 0 188 119" width="94" height="62" aria-hidden>
      <Illustration />
    </svg>
  )
}
