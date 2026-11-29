import Link from "next/link"
import { Briefcase, Gamepad2, LayoutGrid, PackageOpen, Wrench, type LucideIcon } from "lucide-react"

import { PREBUILD_CATEGORIES, type PrebuildCategoryId } from "@/lib/pc-prebuild/category"
import type { PrebuildGame } from "@/lib/pc-prebuild/games"

import type { PrebuildView } from "../lib/types"
import { PrebuildCard } from "./prebuild-card"

/**
 * Deck kartu di `/pc-prebuild`, dibagi per kategori: PC Gaming, PC Office, lalu
 * "Lainnya" untuk paket lama yang belum diberi kategori.
 *
 * Server Component: tidak ada state di tingkat daftar, dan setiap kartu
 * mengurus sisinya sendiri. Membungkus seluruh deck jadi Client Component akan
 * menyeret seluruh daftar paket ke bundle browser tanpa satu pun kegunaan
 * tambahan. Chip lompat di atas cukup tautan `#anchor` biasa, tanpa JavaScript.
 *
 * ## Kenapa bagian bertumpuk, bukan tab — dan bukan baris geser
 *
 * Dipilih user 29 November 2026 dari mockup dua opsi: semua paket terlihat
 * tanpa klik. Baris kartu yang digeser ke samping per bagian SENGAJA tidak
 * dipakai: kartunya sendiri sudah digeser kiri-kanan untuk sisi performa
 * (docs/11-pc-prebuild.md §11), dan dua gestur geser horizontal yang bertumpuk
 * di ponsel membuat salah satunya tidak bisa dipakai.
 *
 * ## Satu kelompok saja = tanpa kepala bagian
 *
 * Kalau seluruh paket jatuh di satu kelompok "Lainnya" (keadaan tepat setelah
 * fitur ini tayang, sebelum staff mengisi kategori), deck tampil persis seperti
 * sebelum ada kategori. Kepala "Lainnya" sendirian tidak memisahkan apa pun.
 */

type Props = {
  views: PrebuildView[]
  games: PrebuildGame[]
}

type GroupKey = PrebuildCategoryId | "other"

type Group = {
  key: GroupKey
  anchor: string
  label: string
  description: string
  views: PrebuildView[]
}

/**
 * Rupa tiap kelompok. Ikon dan warna ditaruh di sini, bukan di `category.ts`,
 * supaya berkas data itu tetap bebas impor (lucide adalah komponen React).
 */
const TAMPILAN: Record<GroupKey, { icon: LucideIcon; band: string; tile: string }> = {
  gaming: { icon: Gamepad2, band: "bg-brand-green/10", tile: "bg-brand-green text-white" },
  office: { icon: Briefcase, band: "bg-success/10", tile: "bg-success text-white" },
  other: { icon: LayoutGrid, band: "bg-muted", tile: "bg-foreground/80 text-background" },
}

function groupViews(views: PrebuildView[]): Group[] {
  const groups: Group[] = PREBUILD_CATEGORIES.map((category) => ({
    key: category.id,
    anchor: `pc-${category.id}`,
    label: category.label,
    description: category.description,
    // `views` sudah terurut menurut `order` — penyaringan mempertahankannya.
    views: views.filter((view) => view.category === category.id),
  }))

  groups.push({
    key: "other",
    anchor: "pc-lainnya",
    label: "Lainnya",
    description: "Paket rakitan lain dari teknisi HNS.",
    views: views.filter((view) => view.category === null),
  })

  return groups.filter((group) => group.views.length > 0)
}

function CardGrid({ views, games }: Props) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {views.map((view) => (
        <PrebuildCard key={view.id} view={view} games={games} />
      ))}
    </div>
  )
}

export function PrebuildDeck({ views, games }: Props) {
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

  const groups = groupViews(views)

  if (groups.length === 1 && groups[0].key === "other") {
    return <CardGrid views={views} games={games} />
  }

  return (
    <div className="space-y-8 md:space-y-10">
      {groups.length > 1 && (
        <nav aria-label="Kategori paket" className="flex flex-wrap gap-2.5">
          {groups.map((group) => {
            const { icon: Icon, tile } = TAMPILAN[group.key]
            return (
              <a
                key={group.key}
                href={`#${group.anchor}`}
                className="inline-flex items-center gap-2.5 rounded-xl border bg-card py-2 pl-2 pr-4 text-sm font-semibold transition-colors hover:border-brand-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green/40"
              >
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tile}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <span className="leading-tight">
                  {group.label}
                  <span className="block text-xs font-medium text-muted-foreground">
                    {group.views.length} paket
                  </span>
                </span>
              </a>
            )
          })}
        </nav>
      )}

      {groups.map((group) => {
        const { icon: Icon, band, tile } = TAMPILAN[group.key]
        const titleId = `${group.anchor}-judul`
        return (
          // `scroll-mt-20`: header toko `fixed` setinggi 4rem — tanpa ini kepala
          // bagian tertutup header saat chip lompat ditekan.
          <section
            key={group.key}
            id={group.anchor}
            aria-labelledby={titleId}
            className="scroll-mt-20 space-y-4 md:space-y-5"
          >
            <div className={`flex items-center gap-3 rounded-2xl px-4 py-3.5 md:gap-4 md:px-5 ${band}`}>
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl md:h-11 md:w-11 ${tile}`}
              >
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="text-lg font-extrabold tracking-tight md:text-xl">
                  {group.label}
                </h2>
                <p className="text-xs text-muted-foreground md:text-sm">{group.description}</p>
              </div>
              <span className="shrink-0 text-xs font-bold tabular-nums md:text-sm">
                {group.views.length} paket
              </span>
            </div>

            <CardGrid views={group.views} games={games} />
          </section>
        )
      })}
    </div>
  )
}
