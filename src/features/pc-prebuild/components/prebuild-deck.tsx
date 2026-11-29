import Link from "next/link"
import { Briefcase, Gamepad2, LayoutGrid, PackageOpen, Wrench, type LucideIcon } from "lucide-react"

import { PREBUILD_CATEGORIES, type PrebuildCategoryId } from "@/lib/pc-prebuild/category"
import type { PrebuildGame } from "@/lib/pc-prebuild/games"

import type { PrebuildView } from "../lib/types"
import { PrebuildCard } from "./prebuild-card"

/**
 * Deck kartu di `/pc-prebuild`, dengan tab Semua · PC Gaming · PC Office.
 *
 * Server Component: tidak ada state di tingkat daftar, dan setiap kartu
 * mengurus sisinya sendiri. Tab-nya **tautan biasa** ke `?kategori=<id>`,
 * bukan tombol ber-state — halaman tetap dirender server, tiap tab punya
 * alamat sendiri yang bisa dipasang di banner atau dikirim CS lewat WhatsApp,
 * dan tidak ada seluruh daftar paket yang ikut terseret ke bundle browser.
 *
 * ## Riwayat: bagian bertumpuk → tab (29 November 2026)
 *
 * Versi pertama hari itu menumpuk bagian "PC Gaming" lalu "PC Office". Setelah
 * melihatnya tayang, user memilih tab (opsi A dari mockup yang sama). Baris
 * kartu yang digeser ke samping tetap TIDAK dipakai di versi mana pun: kartunya
 * sendiri sudah digeser kiri-kanan untuk sisi performa (docs/11-pc-prebuild.md
 * §11), dan dua geser horizontal bertumpuk membuat salah satunya mati di ponsel.
 *
 * ## Paket tanpa kategori
 *
 * Hanya muncul di tab "Semua" — tidak ada tab "Lainnya". Kalau BELUM ADA satu
 * paket pun yang berkategori, tab tidak dirender sama sekali dan deck tampil
 * persis seperti sebelum fitur ini ada: tiga tab yang dua di antaranya kosong
 * tidak memisahkan apa pun.
 */

type Props = {
  views: PrebuildView[]
  games: PrebuildGame[]
  /** Dari `?kategori=`, sudah disaring `parsePrebuildCategory`. `null` = tab Semua. */
  activeCategory: PrebuildCategoryId | null
}

/**
 * Ikon tiap kategori. Ditaruh di sini, bukan di `category.ts`, supaya berkas
 * data itu tetap bebas impor (lucide adalah komponen React).
 */
const IKON: Record<PrebuildCategoryId, LucideIcon> = {
  gaming: Gamepad2,
  office: Briefcase,
}

const TILE: Record<PrebuildCategoryId, string> = {
  gaming: "bg-brand-green text-white",
  office: "bg-success text-white",
}

function CardGrid({
  views,
  games,
  showCategory,
}: {
  views: PrebuildView[]
  games: PrebuildGame[]
  showCategory: boolean
}) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {views.map((view) => (
        <PrebuildCard key={view.id} view={view} games={games} showCategory={showCategory} />
      ))}
    </div>
  )
}

function Tab({
  href,
  active,
  icon: Icon,
  label,
  count,
}: {
  href: string
  active: boolean
  icon: LucideIcon
  label: string
  count: number
}) {
  return (
    <Link
      href={href}
      // `scroll={false}`: tab menempel di atas, jadi berpindah tab tidak perlu
      // melempar halaman kembali ke puncak.
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green/40 ${
        active
          ? "border-foreground bg-foreground text-background"
          : "bg-card hover:border-brand-green"
      }`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {label}
      <span
        className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
          active ? "bg-background/20" : "bg-muted text-muted-foreground"
        }`}
      >
        {count}
      </span>
    </Link>
  )
}

export function PrebuildDeck({ views, games, activeCategory }: Props) {
  if (views.length === 0) {
    return (
      <div className="flex min-h-placeholder flex-col items-center justify-center gap-4 px-4 text-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <PackageOpen className="h-9 w-9" strokeWidth={1.5} />
        </span>
        <div>
          <h2 className="text-xl font-bold">Belum ada paket rakitan</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Paket siap pakai sedang disiapkan teknisi kami. Sementara itu, Anda tetap bisa merakit
            sendiri dari nol lewat PC Builder.
          </p>
        </div>
        <Link
          href="/build-pc"
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-md transition-opacity hover:opacity-90"
        >
          <Wrench className="h-4 w-4" />
          Rakit PC Sendiri
        </Link>
      </div>
    )
  }

  // Kategori tanpa paket tidak dapat tab. `views` sudah terurut menurut
  // `order`, dan penyaringan mempertahankan urutannya.
  const kategori = PREBUILD_CATEGORIES.map((c) => ({
    ...c,
    views: views.filter((view) => view.category === c.id),
  })).filter((c) => c.views.length > 0)

  if (kategori.length === 0) {
    return <CardGrid views={views} games={games} showCategory={false} />
  }

  // Tautan lama ke kategori yang kini kosong jatuh ke "Semua", bukan ke
  // halaman tanpa kartu.
  const aktif = kategori.find((c) => c.id === activeCategory) ?? null
  const tampil = aktif ? aktif.views : views
  const IkonAktif = aktif ? IKON[aktif.id] : LayoutGrid

  return (
    <div className="space-y-5">
      {/* Menempel di bawah header toko (`fixed`, 4rem). Margin negatif +
          padding yang sama membuat latarnya selebar kolom, supaya kartu yang
          digulir di bawahnya tidak mengintip dari sisi kiri-kanan tab. */}
      <div className="sticky top-16 z-30 -mx-4 bg-page/95 px-4 py-2.5 backdrop-blur md:-mx-6 md:px-6">
        <nav
          aria-label="Kategori paket"
          className="-my-1 flex gap-2 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <Tab
            href="/pc-prebuild"
            active={aktif === null}
            icon={LayoutGrid}
            label="Semua"
            count={views.length}
          />
          {kategori.map((c) => (
            <Tab
              key={c.id}
              href={`/pc-prebuild?kategori=${c.id}`}
              active={aktif?.id === c.id}
              icon={IKON[c.id]}
              label={c.label}
              count={c.views.length}
            />
          ))}
        </nav>
      </div>

      {aktif ? (
        <p className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TILE[aktif.id]}`}
          >
            <IkonAktif className="h-4 w-4" aria-hidden="true" />
          </span>
          {aktif.description}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Menampilkan semua paket. Pilih kategori untuk menyaring.
        </p>
      )}

      <CardGrid views={tampil} games={games} showCategory={aktif === null} />
    </div>
  )
}
