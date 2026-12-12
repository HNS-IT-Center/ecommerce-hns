import type { CSSProperties } from "react"

import { cn } from "@/lib/utils"
import { r1, seededRandom } from "./random"

/**
 * Salju yang turun di halaman toko, dalam dua lapis.
 *
 * LAPIS BELAKANG (`ChristmasSnowfall`) turun di seluruh layar tapi DI BELAKANG
 * isi halaman: ia terlihat di sela-sela banner dan kartu, tidak pernah melintas
 * di atas nama produk atau harga. Lapisan `fixed` dengan z-index negatif
 * biasanya tertutup pembungkus halaman yang berlatar `bg-page`; karena itu
 * induknya dijadikan stacking context lewat `:has(> .xmas-snow-back)` di
 * globals.css, sehingga salju dilukis tepat di atas latar halaman dan di bawah
 * semua isinya.
 *
 * LAPIS DEPAN (`ChristmasSnowBand`) hanya di pita atas halaman — dari bawah
 * header sampai sekitar banner — lalu memudar. Ia yang membuat salju terasa
 * saat halaman dibuka, dan ikut tergulung pergi sebelum daftar produk.
 *
 * Kepingnya biru es, bukan putih: putih tidak terlihat di atas latar putih.
 * Salju putih sungguhan hanya ada di footer navy (`ChristmasFooterSnow`).
 *
 * Semua posisi dihitung dengan benih tetap (lihat `random.ts`), dan seluruh
 * gerakan berhenti saat pengguna meminta `prefers-reduced-motion`.
 */

type Flake = {
  left: number
  size: number
  opacity: number
  duration: number
  delay: number
  drift: number
  /**
   * Hanya tampil dari `sm` ke atas. Ponsel mendapat sebagian kecil saja
   * (`mobileShare`: 20–30%) — di HP lemah tiap keping yang jatuh adalah
   * animasi tanpa akhir, dan beberapa keping sudah cukup terbaca sebagai salju.
   */
  wideOnly: boolean
}

function buildFlakes(seed: number, count: number, o: { minSize: number; sizeRange: number; minDur: number; durRange: number; mobileShare: number }): Flake[] {
  const rand = seededRandom(seed)
  return Array.from({ length: count }, () => {
    const duration = o.minDur + rand() * o.durRange
    return {
      left: r1(rand() * 98),
      size: r1(o.minSize + rand() * o.sizeRange),
      opacity: Math.round((0.45 + rand() * 0.5) * 100) / 100,
      duration: r1(duration),
      delay: r1(rand() * duration),
      drift: Math.round(rand() * 60 - 30),
      wideOnly: rand() > o.mobileShare,
    }
  })
}

const BACK_FLAKES = buildFlakes(41, 36, { minSize: 7, sizeRange: 12, minDur: 11, durRange: 12, mobileShare: 0.2 })
const BAND_FLAKES = buildFlakes(43, 14, { minSize: 9, sizeRange: 13, minDur: 6, durRange: 6, mobileShare: 0.3 })

function FlakeSvg({ flake, className }: { flake: Flake; className?: string }) {
  const style = {
    left: `${flake.left}%`,
    width: `${flake.size}px`,
    height: `${flake.size}px`,
    opacity: flake.opacity,
    animationDuration: `${flake.duration}s`,
    animationDelay: `-${flake.delay}s`,
    "--xmas-dx": `${flake.drift}px`,
  } as CSSProperties

  return (
    <svg className={cn("xmas-flake absolute -top-6", flake.wideOnly && "hidden sm:block", className)} style={style}>
      <use href="#xmas-flake" />
    </svg>
  )
}

export function ChristmasSnowfall() {
  return (
    <div
      aria-hidden="true"
      className="xmas-snow-back pointer-events-none fixed inset-0 -z-10 overflow-hidden text-[#7fa3c7] print:hidden"
    >
      {BACK_FLAKES.map((f, i) => (
        <FlakeSvg key={i} flake={f} />
      ))}
    </div>
  )
}

export function ChristmasSnowBand() {
  return (
    <div
      aria-hidden="true"
      className="xmas-snow-band pointer-events-none absolute inset-x-0 top-0 z-30 h-[220px] overflow-hidden text-[#a9c6e2] sm:h-[330px] print:hidden"
    >
      {BAND_FLAKES.map((f, i) => (
        <FlakeSvg key={i} flake={f} />
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------------ */
/* Footer                                                                   */
/* ------------------------------------------------------------------------ */

const FOOTER_FLAKES = buildFlakes(47, 50, { minSize: 2, sizeRange: 4.5, minDur: 7, durRange: 8, mobileShare: 0.3 })

/**
 * Salju putih yang turun di footer, plus barisan cemara bersalju di dasarnya.
 *
 * JARAK JATUHNYA MENGIKUTI TINGGI FOOTER tanpa JavaScript. Tinggi footer
 * berbeda jauh antara desktop dan ponsel (kolomnya bertumpuk), dan translate
 * berpersen dihitung terhadap elemen itu sendiri, bukan induknya. Jadi tiap
 * keping dibungkus "tiang" setinggi footer yang mulai dari `-100%`, dengan
 * kepingnya di dasar tiang; menggeser tiangnya `translateY(100%)` membawa
 * keping dari tepi atas sampai tepi bawah footer, setinggi apa pun footernya.
 */
export function ChristmasFooterSnow() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 select-none overflow-hidden print:hidden">
      {FOOTER_FLAKES.map((f, i) => (
        <span
          key={i}
          className={cn("xmas-drop absolute -top-full block h-full", f.wideOnly && "hidden sm:block")}
          style={
            {
              left: `${f.left}%`,
              width: `${f.size}px`,
              animationDuration: `${f.duration}s`,
              animationDelay: `-${f.delay}s`,
              "--xmas-dx": `${f.drift}px`,
            } as CSSProperties
          }
        >
          <span
            className="absolute bottom-0 left-0 block rounded-full bg-white"
            style={{ width: `${f.size}px`, height: `${f.size}px`, opacity: f.opacity * 0.9 }}
          />
        </span>
      ))}

      {/* Barisan cemara berpucuk salju. Pola SVG, bukan elemen satu per satu:
          berapa pun lebarnya, pohonnya tidak pernah diregangkan. */}
      <svg className="absolute inset-x-0 bottom-3.5 h-[58px] w-full" focusable="false">
        <defs>
          <pattern id="xmas-tree-row" width="130" height="58" patternUnits="userSpaceOnUse">
            <g fill="#163a75">
              <path d="M14 58 30 22l16 36z" />
              <path d="M19 40 30 12l11 28z" />
              <path d="M56 58 76 10l20 48z" />
              <path d="M62 36 76 0l14 36z" />
              <path d="M100 58l12-24 12 24z" />
            </g>
            <g fill="#dfe9f5">
              <path d="M30 12l4 10q-4 2-8 0z" />
              <path d="M76 0l5 13q-5 2.5-10 0z" />
              <path d="M112 34l3.5 7q-3.5 1.6-7 0z" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#xmas-tree-row)" />
      </svg>

      {/* Hamparan salju di dasar footer, tempat cemara berdiri. */}
      <svg
        className="absolute inset-x-0 bottom-0 h-5 w-full"
        viewBox="0 0 100 10"
        preserveAspectRatio="none"
        focusable="false"
      >
        <path d="M0 5Q8 1 17 4T35 3T52 5T70 2T86 4T100 3V10H0z" fill="#eef4fb" />
        <path d="M0 7Q12 4 25 6T50 6T75 5T100 6V10H0z" fill="#fff" />
      </svg>
    </div>
  )
}
