import { SNOW_CAP_VARIANTS } from "./card-frame"
import { r1, seededRandom } from "./random"

/**
 * Bentuk-bentuk Natal yang dipakai BERULANG, didefinisikan SEKALI per halaman.
 *
 * Kartu produk bisa tampil 24–60 sekaligus. Kalau tiap kartu membawa SVG
 * holly dan tumpukan saljunya sendiri, HTML halaman membengkak puluhan KB.
 * Di sini bentuknya jadi `<symbol>`, dan tiap kartu cukup menulis
 * `<use href="#xmas-holly" />`. Hal yang sama untuk keping salju yang jatuh.
 *
 * Komponen ini juga berfungsi sebagai GERBANG: tanpa sprite di halaman,
 * `<use>` yang menunjuk ke sini tidak menggambar apa pun. Header hanya
 * merendernya saat tema Natal aktif.
 *
 * SVG pembungkusnya TIDAK boleh `display:none` — sebagian peramban berhenti
 * menyediakan gradien dari SVG yang tidak dirender, dan holly jadi hitam.
 * Karena itu ia diberi ukuran nol dan dikeluarkan dari aliran halaman.
 */

/** Lebar acuan tumpukan salju; simbolnya diregangkan mengikuti lebar kartu. */
const CAP_WIDTH = 268
const CAP_HEIGHT = 26

/**
 * Tumpukan salju di tepi atas kartu: punggung bergelombang, lelehan kecil di
 * bawahnya, dan lengkung yang membungkus kedua sudut kartu.
 */
function buildSnowCap(seed: number): string {
  const rand = seededRandom(seed * 7919)
  const W = CAP_WIDTH

  const points: [number, number][] = []
  for (let x = 7; x <= W - 7; x += 10 + rand() * 8) points.push([x, 2 + rand() * 4])
  points.push([W - 7, 3 + rand() * 2])

  let d = `M2 16C1.5 10 3 7 7 ${r1(points[0][1])}`
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]
    const [bx, by] = points[i]
    d += ` Q${r1(ax)} ${r1(ay)} ${r1((ax + bx) / 2)} ${r1((ay + by) / 2)}`
  }
  d += ` Q${W - 5} 5 ${W - 3} 9C${W - 1.5} 11 ${W - 2} 14 ${W - 2} 16C${W - 4} 13 ${W - 6} 11.5 ${W - 9} 11.5`

  let x = W - 14
  while (x > 14) {
    const w = 3 + rand() * 3
    const len = 3 + rand() * 9
    if (rand() < 0.55) {
      d += ` L${r1(x + w)} 11.5C${r1(x + w)} ${r1(11.5 + len)} ${r1(x - w)} ${r1(11.5 + len)} ${r1(x - w)} 11.5`
    }
    x -= 14 + rand() * 18
  }

  return `${d} L9 11.5C6 11.5 4 13 2 16Z`
}

const SNOW_CAPS = Array.from({ length: SNOW_CAP_VARIANTS }, (_, i) => buildSnowCap(i + 3))

/** Daun holly bergerigi, digambar dari pangkal (0,0) ke ujung (23,0). */
const HOLLY_LEAF =
  "M0 0Q1.4-3.6 4.8-4.6Q6.9-2.9 9.6-5.5Q11.8-3.1 14.6-4.9Q16.6-2.7 19.4-2.9Q20.4-1.3 23 0Q20.6 1.2 19.6 2.9Q16.9 2.6 14.8 5Q12.2 3.2 9.8 5.7Q7.3 3.1 4.9 4.7Q1.5 3.7 0 0Z"

function HollyLeaf({ transform, fill }: { transform: string; fill: string }) {
  return (
    <g transform={transform}>
      <path d={HOLLY_LEAF} fill={fill} />
      {/* tulang daun + urat samping */}
      <path d="M.6 .1Q11.5-.7 22.2 0" stroke="#cfe8d6" strokeWidth=".55" fill="none" opacity=".55" />
      <path
        d="M5.5-.25 7.6-2.4M10-.4 12.2-2.6M14.6-.35 16.6-2M5.5-.2 7.5 2M10-.3 12 2.7M14.6-.2 16.4 2.2"
        stroke="#cfe8d6"
        strokeWidth=".35"
        fill="none"
        opacity=".35"
      />
      {/* kilap tipis permukaan daun */}
      <path
        d="M3.2-2.3Q9.5-4.2 16.8-3"
        stroke="#fff"
        strokeWidth=".8"
        strokeLinecap="round"
        fill="none"
        opacity=".16"
      />
    </g>
  )
}

function HollyBerry({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <>
      <circle cx={x} cy={y} r={r} fill="url(#xmas-holly-berry)" />
      <ellipse cx={r1(x - r * 0.38)} cy={r1(y - r * 0.4)} rx={r1(r * 0.3)} ry={r1(r * 0.22)} fill="#fff" opacity=".75" />
      <circle cx={r1(x + r * 0.35)} cy={r1(y + r * 0.45)} r=".45" fill="#4a0a03" opacity=".7" />
    </>
  )
}

export function ChristmasSprites() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      className="pointer-events-none absolute h-0 w-0 overflow-hidden"
    >
      <defs>
        <linearGradient id="xmas-holly-leaf" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4e9a69" />
          <stop offset=".5" stopColor="#25603f" />
          <stop offset="1" stopColor="#143a26" />
        </linearGradient>
        <linearGradient id="xmas-holly-leaf-back" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2f6b48" />
          <stop offset="1" stopColor="#0f2c1d" />
        </linearGradient>
        <radialGradient id="xmas-holly-berry" cx=".36" cy=".32" r=".75">
          <stop offset="0" stopColor="#ff7a5c" />
          <stop offset=".5" stopColor="#d9301a" />
          <stop offset="1" stopColor="#7d1206" />
        </radialGradient>
      </defs>

      {/* Keping salju enam lengan. Warnanya `currentColor`, diatur pemakainya. */}
      <symbol id="xmas-flake" viewBox="-12 -12 24 24">
        <g stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none">
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <path key={a} transform={`rotate(${a})`} d="M0 0V-10.5M0-6.5l-3.2-3M0-6.5l3.2-3M0-3l-2-2M0-3l2-2" />
          ))}
        </g>
        <circle r="1.6" fill="currentColor" />
      </symbol>

      {/* Setangkai holly: tiga daun (satu di belakang) dan tiga buah. */}
      <symbol id="xmas-holly" viewBox="0 0 46 34">
        <ellipse cx="23" cy="22.5" rx="9" ry="2.4" fill="#0b2a5a" opacity=".06" />
        <HollyLeaf transform="translate(23 19) rotate(-118) scale(.62)" fill="url(#xmas-holly-leaf-back)" />
        <HollyLeaf transform="translate(23 19) rotate(196) scale(.92)" fill="url(#xmas-holly-leaf)" />
        <HollyLeaf transform="translate(23 19) rotate(-21) scale(.86 -.86)" fill="url(#xmas-holly-leaf)" />
        <HollyBerry x={20.6} y={19.6} r={3.2} />
        <HollyBerry x={25.7} y={19.2} r={3} />
        <HollyBerry x={23.1} y={23.1} r={3.1} />
      </symbol>

      {/* Tumpukan salju kartu. `preserveAspectRatio="none"` supaya selebar
          kartu apa pun; garis tepinya `non-scaling-stroke` agar tetap 0,8px
          meski bentuknya diregangkan. */}
      {SNOW_CAPS.map((d, i) => (
        <symbol
          key={i}
          id={`xmas-cap-${i}`}
          viewBox={`0 0 ${CAP_WIDTH} ${CAP_HEIGHT}`}
          preserveAspectRatio="none"
        >
          <path d={d} transform="translate(0 1.6)" fill="#d3e1ee" />
          <path d={d} fill="#fff" stroke="#c9d9e8" strokeWidth=".8" vectorEffect="non-scaling-stroke" />
        </symbol>
      ))}
    </svg>
  )
}
