import type { CSSProperties } from "react"

import { cn } from "@/lib/utils"
import { r1, seededRandom } from "./random"

/**
 * Untaian lampu Natal — satu-satunya motif tema Natal di header dan footer.
 *
 * BENTUKNYA SENGAJA TIDAK SERAGAM. Versi pertama rancangan ini memakai jarak,
 * lendutan, dan kemiringan yang sama untuk semua bohlam, dan hasilnya terbaca
 * kaku seperti pola stempel. Di sini:
 *   - jarak antar jepit dan dalamnya lendutan kawat diacak per bentang,
 *   - bohlam menggantung TEGAK LURUS kawat lalu ditarik gravitasi (setengah
 *     sudut kawat + sedikit acak), jadi yang di lereng kawat ikut miring,
 *   - warna diacak tanpa dua tetangga sama, ukurannya beda-beda tipis,
 *   - bohlam yang berkedip (sepertiganya) punya irama dan jedanya sendiri.
 *
 * TANPA JAVASCRIPT DI KLIEN. Susunannya dihitung sekali saat modul dimuat,
 * dengan benih tetap, pada kanvas yang LEBIH LEBAR dari layar mana pun lalu
 * dipotong di tengah oleh pembungkusnya (`overflow-x: clip`). Menggambar ulang
 * mengikuti lebar layar butuh ResizeObserver di klien; dengan kanvas lebar
 * yang dipotong, bohlam tidak pernah diregangkan dan server cukup mengirim
 * SVG jadi.
 *
 * DUA KEPADATAN. Ponsel mendapat kanvas tersendiri dengan bohlam lebih kecil,
 * bentang lebih panjang, dan dua bohlam per bentang (desktop tiga) — sekitar
 * sepertiga kepadatan desktop. Di layar 390px untaian sepadat desktop terasa
 * mengurung header.
 */

/** [kilau, warna, bayangan] tiap warna bohlam — merah, emas, hijau, biru, putih hangat. */
const PALETTE = [
  ["#ffa08a", "#e8341c", "#9a1806"],
  ["#ffe7ae", "#f2a93b", "#a9640d"],
  ["#abeecb", "#23a064", "#0f5c37"],
  ["#bcd8ff", "#3a7ee0", "#1b4396"],
  ["#fffdf4", "#ffe6ad", "#cfa158"],
] as const

/** Kaca bohlam bergaya C9, digambar mengarah ke bawah dari fitting di titik 0,0. */
const BULB_PATH =
  "M0 5.2C4.6 5.2 6.2 9.8 5.8 13.4 5.3 17.2 2.7 20.8 0 23.4-2.7 20.8-5.3 17.2-5.8 13.4-6.2 9.8-4.6 5.2 0 5.2Z"

type Bulb = {
  x: number
  y: number
  angle: number
  scale: number
  color: number
  delay: number
  duration: number
  /**
   * Lebar layar terkecil (piksel, salah satu `REVEAL_AT`) yang memperlihatkan
   * bohlam ini; `null` = terlihat di layar mana pun. Lihat `REVEAL_AT`.
   */
  reveal: number | null
}

type Strand = {
  width: number
  height: number
  /** Jeda animasi tarik/jatuh per piksel jarak dari tengah, milidetik. */
  stagger: number
  wire: string
  clips: number[]
  bulbs: Bulb[]
}

type StrandOptions = {
  seed: number
  width: number
  height: number
  /** Jarak rata-rata antar jepit, piksel. */
  span: number
  sagMin: number
  sagRange: number
  perSpan: number
  scale: number
  stagger: number
  /** Ambang lebar layar untuk `Bulb.reveal` — salah satu daftar `REVEAL_AT`. */
  revealAt: readonly number[]
}

/**
 * Ambang lebar layar tempat bohlam di tepi kanvas mulai terlihat.
 *
 * Kanvas jauh lebih lebar dari layar dan dipotong di tengah, jadi bohlam di
 * kedua ujungnya hampir selalu di luar layar — di desktop 1366px sekitar
 * sepertiganya. Tanpa penanda ini bohlam itu tetap ikut dilukis, berkedip, dan
 * menjadi lapisan GPU tanpa pernah terlihat; di HP lemah itulah yang membuat
 * tema Natal berat. Bohlam bertanda `xmas-vw-N` di-`display: none` sampai
 * layarnya minimal N piksel (globals.css), murni CSS, tanpa JavaScript.
 *
 * Ambangnya selalu dibulatkan KE BAWAH, jadi bohlam boleh muncul sedikit
 * lebih awal (masih di luar layar) tapi tidak pernah tersembunyi saat
 * seharusnya terlihat. Daftar ini harus sama persis dengan aturan
 * `.xmas-vw-*` di globals.css.
 */
export const REVEAL_AT = {
  compact: [360, 400, 480, 560],
  wide: [768, 1024, 1280, 1440, 1680, 1920],
} as const

/** Margin pendar bohlam (radius 15px + kemiringan), piksel. */
const REVEAL_MARGIN = 24

function revealFor(x: number, width: number, revealAt: readonly number[]): number | null {
  const needed = 2 * (Math.abs(x - width / 2) - REVEAL_MARGIN)
  let reveal: number | null = null
  for (const at of revealAt) if (at <= needed) reveal = at
  return reveal
}

function buildStrand(o: StrandOptions): Strand {
  const rand = seededRandom(o.seed)

  const anchors = [-8]
  while (anchors[anchors.length - 1] < o.width + 8) {
    anchors.push(anchors[anchors.length - 1] + o.span * (0.8 + rand() * 0.45))
  }

  let wire = ""
  const clips: number[] = []
  const bulbs: Bulb[] = []
  let lastColor = -1

  for (let i = 0; i < anchors.length - 1; i++) {
    const x0 = anchors[i]
    const x1 = anchors[i + 1]
    const sag = o.sagMin + rand() * o.sagRange
    const cx = (x0 + x1) / 2 + (rand() - 0.5) * 16
    // Titik kendali kurva kuadrat di 2×lendutan menghasilkan titik terendah
    // tepat sedalam `sag` di bawah jepit.
    const cy = 2 + 2 * sag

    wire += `${i === 0 ? `M${r1(x0)} 2` : ""} Q${r1(cx)} ${r1(cy)} ${r1(x1)} 2`
    if (i > 0) clips.push(r1(x0))

    for (let k = 0; k < o.perSpan; k++) {
      const t = (k + 0.5) / o.perSpan + (rand() - 0.5) * 0.16
      const u = 1 - t
      const x = u * u * x0 + 2 * u * t * cx + t * t * x1
      const y = u * u * 2 + 2 * u * t * cy + t * t * 2
      const tangent =
        (Math.atan2(2 * u * (cy - 2) + 2 * t * (2 - cy), 2 * u * (cx - x0) + 2 * t * (x1 - cx)) * 180) /
        Math.PI

      let color: number
      do {
        color = Math.floor(rand() * PALETTE.length)
      } while (color === lastColor)
      lastColor = color

      bulbs.push({
        x: r1(x),
        y: r1(y),
        angle: r1(tangent * 0.55 + (rand() - 0.5) * 24),
        scale: Math.round(o.scale * (0.86 + rand() * 0.26) * 100) / 100,
        color,
        delay: Math.round(rand() * 400) / 100,
        duration: Math.round((2.8 + rand() * 2.6) * 100) / 100,
        reveal: revealFor(x, o.width, o.revealAt),
      })
    }
  }

  return { width: o.width, height: o.height, stagger: o.stagger, wire, clips, bulbs }
}

/**
 * Kanvas dihitung SEKALI saat modul dimuat — bukan tiap render.
 *
 * Lebar desktop 2200px menutup layar lebar umum; layar yang lebih lebar dari
 * itu hanya melihat ujung kawat berhenti di tepi, bukan bohlam yang diregangkan.
 */
const STRANDS = {
  header: {
    wide: buildStrand({ seed: 11, width: 2200, height: 46, span: 120, sagMin: 8, sagRange: 9, perSpan: 3, scale: 1, stagger: 0.28, revealAt: REVEAL_AT.wide }),
    compact: buildStrand({ seed: 5, width: 900, height: 34, span: 160, sagMin: 5, sagRange: 5, perSpan: 2, scale: 0.7, stagger: 0.9, revealAt: REVEAL_AT.compact }),
  },
  footer: {
    wide: buildStrand({ seed: 23, width: 2200, height: 46, span: 130, sagMin: 7, sagRange: 8, perSpan: 3, scale: 0.95, stagger: 0.28, revealAt: REVEAL_AT.wide }),
    compact: buildStrand({ seed: 29, width: 900, height: 34, span: 160, sagMin: 5, sagRange: 5, perSpan: 2, scale: 0.7, stagger: 0.9, revealAt: REVEAL_AT.compact }),
  },
} as const

const TONES = {
  // Di atas header putih: kawat hijau tua.
  dark: { wire: "#1b3427", twist: "#5f8c70", clip: "#1b3427" },
  // Di atas footer navy: kawat hijau tua tidak terlihat, jadi dipakai biru-abu.
  light: { wire: "#6f83b0", twist: "#c3cfea", clip: "#7d90bb" },
} as const

/**
 * Variabel animasi tarik/jatuh satu bohlam (dipakai globals.css, hanya saat
 * `header[data-decor]` memintanya — di footer dan pratinjau admin diam).
 *
 * `--xmas-d`  jeda: makin jauh dari TENGAH kanvas makin belakangan, sehingga
 *             untaian terangkat bergelombang dari tengah ke kedua sisi. Tengah
 *             kanvas = tengah layar, karena kanvasnya dipotong di tengah.
 * `--xmas-sw` arah & besar ayunan. Diturunkan dari data bohlam yang sudah ada,
 *             bukan dari `rand()` baru — menambah panggilan acak menggeser
 *             seluruh susunan lampu yang sudah disetujui.
 */
function bulbMotion(b: Bulb, i: number, strand: Strand): CSSProperties {
  const delay = Math.round(Math.min(Math.abs(b.x - strand.width / 2), 1100) * strand.stagger)
  const swing = (i % 2 === 0 ? 1 : -1) * (6 + Math.round((b.duration * 10) % 7))
  return {
    left: `${b.x}px`,
    top: `${b.y}px`,
    "--xmas-d": `${delay}ms`,
    "--xmas-sw": `${swing}deg`,
  } as CSSProperties
}

/** `#rrggbb` → `rgba(r, g, b, a)` untuk gradien pendar CSS. */
function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** Pendar tiap warna, sebagai gradien CSS (lihat catatan di `StrandView`). */
const GLOWS = PALETTE.map(
  (p) => `radial-gradient(closest-side, ${rgba(p[1], 0.5)}, ${rgba(p[1], 0.14)} 45%, ${rgba(p[1], 0)})`,
)

/**
 * Satu untaian: kawat SVG + bohlam sebagai elemen HTML terpisah.
 *
 * BOHLAM SENGAJA BUKAN ELEMEN DI DALAM SVG KAWAT. Versi sebelumnya menaruh
 * semua bohlam di satu SVG selebar 2200px, dan menggerakkan elemen di dalam
 * SVG tidak bisa dikerjakan GPU: setiap frame animasi tarik/jatuh, ayunan
 * kursor, dan kedip pendar memaksa browser menggambar ulang seluruh untaian
 * — puluhan bentuk bergradien. Hasilnya patah-patah (terukur: frame 33–66ms
 * saat ditarik). Sekarang tiap bohlam adalah `<span>` sendiri berisi SVG
 * kecil, dan kawatnya satu `<svg>` utuh; semua gerakan hanya menggeser atau
 * memutar lapisan yang sudah tergambar (`transform`, `rotate`, `opacity`).
 *
 * `.xmas-bulb` adalah jangkar berukuran nol tepat di fitting bohlam, jadi
 * `transform-origin: 0 0` = poros ayunannya di kawat. Kemiringan dan skala
 * bawaan bohlam ada di anak `.xmas-bulb-body`, terpisah dari gerakan.
 *
 * Gradien kaca bohlam didefinisikan sekali di SVG kawat dan dirujuk lewat
 * `url(#…)` dari SVG kecil tiap bohlam — id berlaku se-dokumen.
 */
function StrandView({
  strand,
  id,
  tone,
  className,
}: {
  strand: Strand
  id: string
  tone: keyof typeof TONES
  className?: string
}) {
  const colors = TONES[tone]

  return (
    <div
      className={cn("xmas-strand absolute left-1/2 top-0 -translate-x-1/2", className)}
      style={{ width: strand.width, height: strand.height }}
    >
      <svg
        width={strand.width}
        height={strand.height}
        viewBox={`0 0 ${strand.width} ${strand.height}`}
        className="xmas-wire absolute left-0 top-0 max-w-none overflow-visible"
        focusable="false"
      >
        <defs>
          <linearGradient id={`${id}-socket`} x1="0" x2="1">
            <stop offset="0" stopColor="#5a7a66" />
            <stop offset=".45" stopColor="#2a4636" />
            <stop offset="1" stopColor="#13251b" />
          </linearGradient>
          {PALETTE.map((p, j) => (
            <linearGradient key={j} id={`${id}-b${j}`} x1="0" y1="0" x2="1" y2=".3">
              <stop offset="0" stopColor={p[0]} />
              <stop offset=".45" stopColor={p[1]} />
              <stop offset="1" stopColor={p[2]} />
            </linearGradient>
          ))}
        </defs>

        {/* Kawat terpilin: garis utama + garis putus-putus tipis di atasnya. */}
        <path d={strand.wire} fill="none" stroke={colors.wire} strokeWidth="1.9" strokeLinecap="round" />
        <path d={strand.wire} fill="none" stroke={colors.twist} strokeWidth=".9" strokeDasharray="1.4 2.6" />

        {strand.clips.map((x, i) => (
          <rect key={i} x={r1(x - 1.6)} y="-.5" width="3.2" height="4.5" rx="1.2" fill={colors.clip} />
        ))}
      </svg>

      {strand.bulbs.map((b, i) => (
        <span
          key={i}
          className={b.reveal === null ? "xmas-bulb" : `xmas-bulb xmas-vw-${b.reveal}`}
          data-i={i}
          data-x={b.x}
          data-y={b.y}
          style={bulbMotion(b, i, strand)}
        >
          <span
            className="xmas-bulb-body"
            style={{ transform: `rotate(${b.angle}deg) scale(${b.scale})` }}
          >
            {/* Pendar. Hanya SEPERTIGA bohlam yang berkedip — satu dari tiap
                tiga bohlam berurutan — sisanya menyala tenang. Sekilas
                untaiannya tetap terbaca berkelip, tapi jumlah animasi yang
                jalan terus-menerus tinggal sepertiganya; di HP lemah itu
                bedanya terasa. */}
            {i % 3 === 0 ? (
              <span
                className="xmas-glow xmas-glow-twinkle"
                style={{
                  background: GLOWS[b.color],
                  animationDelay: `-${b.delay}s`,
                  animationDuration: `${b.duration}s`,
                }}
              />
            ) : (
              <span className="xmas-glow" style={{ background: GLOWS[b.color] }} />
            )}
            <svg width="14" height="25" viewBox="-7 -1 14 25" focusable="false">
              <path d={BULB_PATH} fill={`url(#${id}-b${b.color})`} />
              <ellipse cx=".5" cy="11.6" rx="2.2" ry="3.8" fill={PALETTE[b.color][0]} opacity=".5" />
              <path
                d="M-3.4 9.6C-4.2 12.4-3.6 15.6-1.8 18.2"
                fill="none"
                stroke="#fff"
                strokeWidth="1.1"
                strokeLinecap="round"
                opacity=".75"
              />
              <rect x="-2.9" y="-.6" width="5.8" height="6.6" rx="1.5" fill={`url(#${id}-socket)`} />
              <path d="M-2.9 1.9h5.8M-2.9 3.9h5.8" stroke="#0c1a12" strokeWidth=".6" opacity=".55" />
            </svg>
          </span>
        </span>
      ))}
    </div>
  )
}

/**
 * @param placement `header` menggantung dari garis bawah header putih,
 *   `footer` dari tepi atas footer navy.
 * @param idPrefix Awalan id gradien. Harus unik per halaman — header, footer,
 *   dan pratinjau admin masing-masing memakai awalan sendiri.
 * @param density `auto` memilih menurut lebar LAYAR (ringkas di ponsel, rapat
 *   dari `sm`). `compact` memaksa versi ringkas — untuk kotak pratinjau admin
 *   yang sempit meski layarnya lebar.
 */
export function ChristmasLights({
  placement,
  idPrefix,
  density = "auto",
  className,
}: {
  placement: "header" | "footer"
  idPrefix: string
  density?: "auto" | "compact"
  className?: string
}) {
  const strands = STRANDS[placement]
  const tone = placement === "header" ? "dark" : "light"

  return (
    <div
      aria-hidden="true"
      className={cn(
        // `overflow-clip` ke DUA arah: saat ditarik, lampu naik melewati tepi
        // atas kotak ini — yang berada tepat di garis bawah header — dan
        // terpotong di sana, seolah masuk ke balik header. Tingginya 56px
        // supaya pendar bohlam terbawah tidak ikut terpotong.
        "xmas-lights pointer-events-none absolute inset-x-0 h-14 select-none overflow-clip print:hidden",
        className,
      )}
    >
      {density === "compact" ? (
        <StrandView strand={strands.compact} id={`${idPrefix}-c`} tone={tone} />
      ) : (
        <>
          <StrandView strand={strands.compact} id={`${idPrefix}-c`} tone={tone} className="sm:hidden" />
          <StrandView strand={strands.wide} id={`${idPrefix}-w`} tone={tone} className="hidden sm:block" />
        </>
      )}
    </div>
  )
}
