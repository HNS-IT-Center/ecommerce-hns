"use client"

import { useState } from "react"
import { Star } from "lucide-react"

import type { AboutStoreReviews } from "@/lib/about/content"
import { cn } from "@/lib/utils"

export type AboutReviewStore = {
  id: string
  name: string
  reviews: AboutStoreReviews
  /** Halaman ulasan cabang di Google, dari `googlePlaceId`. Null bila belum diisi. */
  allReviewsUrl: string | null
  writeReviewUrl: string | null
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]

function formatMonth(value: string): string {
  const [year, month] = value.split("-")
  return `${MONTHS[Number(month) - 1] ?? ""} ${year}`
}

function formatDate(value: string): string {
  const [year, month, day] = value.split("-")
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ""} ${year}`
}

function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("flex gap-0.5 text-[#fbbc04]", className)} role="img" aria-label={`${value} dari 5 bintang`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn("size-4", n <= Math.round(value) ? "fill-current" : "opacity-30")} />
      ))}
    </span>
  )
}

/**
 * Ulasan Google per cabang, DISALIN MANUAL oleh staff (`/admin/tentang-kami`).
 *
 * Karena salinan, setiap angka ditemani tanggal pengecekannya, dan judulnya
 * "pilihan ulasan" — bukan seluruh ulasan. Isi ini juga sengaja TIDAK dipakai
 * untuk `aggregateRating` di structured data: pedoman Google menolak ulasan
 * yang diambil dari platform lain sebagai rating milik situs sendiri.
 */
export function AboutReviews({ stores }: { stores: AboutReviewStore[] }) {
  const [activeId, setActiveId] = useState(stores[0]?.id ?? "")
  const active = stores.find((s) => s.id === activeId) ?? stores[0]
  if (!active) return null
  const { rating, reviewCount, checkedAt, items } = active.reviews

  return (
    <div>
      {stores.length > 1 && (
        <div className="mt-5 inline-flex rounded-xl border border-input bg-muted/50 p-1" role="tablist" aria-label="Pilih cabang">
          {stores.map((store) => (
            <button
              key={store.id}
              type="button"
              role="tab"
              aria-selected={store.id === active.id}
              onClick={() => setActiveId(store.id)}
              className={cn(
                "rounded-lg px-3.5 py-2 text-sm font-bold text-muted-foreground",
                store.id === active.id && "bg-background text-foreground shadow-sm",
              )}
            >
              {store.name}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[260px_1fr] lg:items-start lg:gap-7" role="tabpanel">
        <div className="rounded-2xl border border-input bg-background p-5">
          {rating !== null ? (
            <>
              <p className="text-5xl font-black leading-none tracking-tight">{rating.toFixed(1).replace(".", ",")}</p>
              <Stars value={rating} className="mt-2" />
              {reviewCount !== null && (
                <p className="mt-1.5 text-sm text-muted-foreground">
                  dari {reviewCount.toLocaleString("id-ID")} ulasan Google
                </p>
              )}
              {checkedAt && <p className="mt-0.5 text-xs text-muted-foreground">Angka per {formatDate(checkedAt)}</p>}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Ulasan pelanggan {active.name} di Google.</p>
          )}
          {active.allReviewsUrl && (
            <a
              href={active.allReviewsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3.5 flex min-h-11 items-center justify-center rounded-lg border border-input px-3 text-sm font-bold hover:border-foreground"
            >
              Lihat semua di Google
            </a>
          )}
          {active.writeReviewUrl && (
            <a
              href={active.writeReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 flex min-h-11 items-center justify-center rounded-lg border border-input px-3 text-sm font-bold hover:border-foreground"
            >
              Tulis ulasan
            </a>
          )}
        </div>

        {items.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {items.map((review, i) => (
              <li key={i} className="rounded-2xl border border-input bg-background p-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted font-extrabold text-muted-foreground">
                    {review.author.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{review.author}</p>
                    <p className="text-xs text-muted-foreground">{formatMonth(review.month)}</p>
                  </div>
                </div>
                <Stars value={review.stars} className="mt-2.5" />
                <p className="mt-1.5 text-sm">{review.text}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
