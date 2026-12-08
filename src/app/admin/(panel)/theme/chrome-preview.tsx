"use client"

import type { CSSProperties } from "react"
import { Home, Monitor, PcCase, Search, ShoppingBag, ShoppingCart, User } from "lucide-react"

import { ChristmasLights } from "@/components/theme/christmas/lights"

/**
 * Tiruan Header, Footer, dan Mobile Dock untuk kotak pratinjau.
 *
 * SENGAJA tiruan, bukan komponen aslinya. `Header` yang asli adalah async
 * Server Component yang memanggil `getCategories()`, jadi tidak bisa dirender
 * di dalam komponen klien dengan cara apa pun — termasuk kalau pratinjaunya
 * memakai iframe.
 *
 * Yang WAJIB dijaga: className warna di sini harus sama dengan yang dipakai
 * komponen asli (`bg-background`, `text-foreground`, `text-muted-foreground`,
 * `border-border`, `text-brand-green`, `bg-sale-red`), karena justru kelas-kelas
 * itulah yang menerima token dari tema. Bentuk dan isinya sengaja disederhanakan
 * — ini representasi nuansa warna, bukan janji kesamaan piksel, dan akan
 * menyimpang seiring Header/Footer asli berubah.
 *
 * HIASAN NATAL-NYA BUKAN TIRUAN: untaian lampu dan keping saljunya memakai
 * komponen yang sama dengan toko (`components/theme/christmas/`), dalam versi
 * ringkas karena kotak ini sempit. Keping salju dan bentuk lainnya digambar
 * dari sprite yang dipasang `ThemeEditor` selama tema Natal dipilih.
 */

/** Keping salju pratinjau — posisi tetap, jatuh setinggi area isi halaman. */
const PREVIEW_FLAKES = [
  { left: 6, size: 9, dur: 5.5, delay: 0.4, dx: 8 },
  { left: 18, size: 6, dur: 6.8, delay: 2.9, dx: -6 },
  { left: 31, size: 11, dur: 6.1, delay: 1.6, dx: 10 },
  { left: 45, size: 7, dur: 7.4, delay: 4.2, dx: -9 },
  { left: 58, size: 10, dur: 5.8, delay: 0.9, dx: 7 },
  { left: 71, size: 6, dur: 6.6, delay: 3.4, dx: -7 },
  { left: 83, size: 9, dur: 6.3, delay: 2.1, dx: 9 },
  { left: 93, size: 7, dur: 7.1, delay: 5, dx: -5 },
]

function SnowPreview() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden text-[#a9c6e2]">
      {PREVIEW_FLAKES.map((f, i) => (
        <svg
          key={i}
          className="xmas-flake absolute -top-4"
          style={
            {
              left: `${f.left}%`,
              width: `${f.size}px`,
              height: `${f.size}px`,
              animationDuration: `${f.dur}s`,
              animationDelay: `-${f.delay}s`,
              "--xmas-dx": `${f.dx}px`,
              "--xmas-fall": "150px",
            } as CSSProperties
          }
        >
          <use href="#xmas-flake" />
        </svg>
      ))}
    </div>
  )
}

/** Titik salju putih di footer — versi diam dari `ChristmasFooterSnow`. */
const FOOTER_DOTS = [
  [8, 30, 3], [19, 55, 2], [27, 22, 2.5], [38, 48, 3], [49, 28, 2], [57, 60, 2.5],
  [66, 35, 3], [74, 52, 2], [86, 26, 2.5], [94, 46, 2],
] as const

export function ChromePreview({ themeId }: { themeId?: string }) {
  const isChristmas = themeId === "christmas"

  return (
    // `overflow-hidden` dilepas: lampu header harus boleh menggantung keluar
    // dari kotak header ke area isi halaman. Sudut bulatnya dijaga oleh tiap
    // bagian sendiri.
    <div className="rounded-xl border border-border">
      {/* --- Header --- */}
      <div className="relative z-10 rounded-t-xl bg-background">
        <div className="relative z-10 flex items-center gap-3 border-b border-border px-4 py-3">
          <span className="text-sm font-black tracking-tight text-foreground">HNS</span>

          <nav className="hidden gap-3 sm:flex">
            <span className="text-xs font-semibold text-foreground">Kategori</span>
            <span className="text-xs font-semibold text-muted-foreground">PC Builder</span>
            <span className="text-xs font-semibold text-muted-foreground">Shop</span>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 sm:flex">
              <Search className="h-3 w-3 text-muted-foreground" />
              <span className="text-[10px] text-muted-foreground">Cari produk…</span>
            </div>
            <div className="relative">
              <ShoppingCart className="h-4 w-4 text-foreground" />
              {/* `xmas-bauble` sama dengan `CartBadge` asli: tutup emas muncul
                  lewat `--chrome-decor` yang diset inline oleh `ThemeEditor`. */}
              <span className="xmas-bauble absolute -right-1.5 -top-1.5 flex h-3 w-3 items-center justify-center rounded-full bg-sale-red text-[7px] font-bold text-white">
                3
              </span>
            </div>
          </div>
        </div>
        {isChristmas && (
          <ChristmasLights
            placement="header"
            idPrefix="pv-h"
            density="compact"
            className="top-full -mt-[3px] overflow-hidden"
          />
        )}
      </div>

      {/* --- Isi halaman, sekaligus tempat salju turun --- */}
      <div className="relative overflow-hidden bg-muted/10 px-4 py-8 text-center">
        {isChristmas && <SnowPreview />}
        <p className="relative z-10 text-[10px] text-muted-foreground">Isi halaman</p>
      </div>

      {/* --- Footer --- */}
      <div className="relative overflow-hidden border-t border-border bg-[var(--footer-bg,#0d2959)] px-4 pb-3 pt-8">
        {isChristmas && (
          <>
            <ChristmasLights
              placement="footer"
              idPrefix="pv-f"
              density="compact"
              className="top-0 z-20 -mt-[3px]"
            />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              {FOOTER_DOTS.map(([left, top, size], i) => (
                <span
                  key={i}
                  className="absolute rounded-full bg-white/80"
                  style={{ left: `${left}%`, top: `${top}%`, width: size, height: size }}
                />
              ))}
              <svg
                className="absolute inset-x-0 bottom-0 h-2.5 w-full"
                viewBox="0 0 100 10"
                preserveAspectRatio="none"
                focusable="false"
              >
                <path d="M0 5Q8 1 17 4T35 3T52 5T70 2T86 4T100 3V10H0z" fill="#eef4fb" />
                <path d="M0 7Q12 4 25 6T50 6T75 5T100 6V10H0z" fill="#fff" />
              </svg>
            </div>
          </>
        )}
        <div className="relative z-10 flex flex-wrap gap-x-4 gap-y-1 pb-1">
          <span className="text-[10px] font-semibold text-white">HNS IT Center</span>
          <span className="text-[10px] text-white/70">Perusahaan</span>
          <span className="text-[10px] text-white/70">Bantuan</span>
          {isChristmas ? (
            <span className="text-[10px] font-semibold text-[#f6d488]">Selamat Natal &amp; Tahun Baru</span>
          ) : (
            <span className="text-[10px] text-white/70">Kontak</span>
          )}
        </div>
      </div>

      {/* --- Mobile Dock --- (tanpa hiasan, sama seperti dock asli) */}
      <div className="relative rounded-b-xl border-t border-border bg-background">
        <div className="relative z-10 flex items-center justify-around px-2 py-1.5">
          {[
            { icon: Home, label: "Home", active: true },
            { icon: Monitor, label: "PC Build", active: false },
            { icon: ShoppingBag, label: "Shop", active: false },
            { icon: PcCase, label: "PC Prebuild", active: false },
            { icon: User, label: "Profil", active: false },
          ].map(({ icon: Icon, label, active }) => (
            <div key={label} className="flex flex-col items-center gap-0.5">
              <Icon
                className={`h-3.5 w-3.5 ${active ? "text-brand-green" : "text-muted-foreground"}`}
              />
              <span
                className={`text-[8px] ${
                  active ? "font-bold text-brand-green" : "text-muted-foreground"
                }`}
              >
                {label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
