"use client"

import { useOptimistic } from "react"
import { useSearchParams } from "next/navigation"
import { ArrowDownAZ, ArrowDownZA, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { useShopNavigation } from "./shop-navigation"

interface ShopSortProps {
  /** Route tujuan saat urutan berubah. Default `/shop`. */
  basePath?: string
}

/**
 * Urutan yang dipilih langsung, satu tombol satu urutan. Nilainya
 * `${orderby}-${order}` — bentuk yang sama dengan query `?orderby=&order=`.
 */
const SORT_BUTTONS = [
  { value: "popularity-desc", label: "Terpopuler" },
  { value: "date-desc", label: "Terbaru" },
  { value: "price-asc", label: "Termurah" },
  { value: "price-desc", label: "Termahal" },
] as const

/**
 * Tombol nama punya tiga keadaan yang digilir setiap ditekan:
 * tidak aktif → A–Z → Z–A → tidak aktif.
 */
const NEXT_TITLE_SORT: Record<string, string | null> = {
  "title-asc": "title-desc",
  "title-desc": null,
}

/** Gaya dasar satu tombol urutan. Dipakai juga oleh tombol A–Z dan Reset. */
const buttonBase =
  "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green/40"
const buttonIdle =
  "border-slate-200 bg-card text-foreground hover:border-brand-green hover:bg-brand-green/5 hover:text-brand-green"
const buttonActive = "border-brand-green bg-brand-green text-white hover:bg-brand-green/90"

export function ShopSort({ basePath = "/shop" }: ShopSortProps = {}) {
  const searchParams = useSearchParams()
  const { navigate } = useShopNavigation()

  const currentOrderBy = searchParams.get("orderby")
  const currentOrder = searchParams.get("order") || "desc"
  /**
   * `null` = urutan bawaan (tanpa `orderby` di URL).
   *
   * Optimis: tombol yang ditekan langsung tampil aktif, tidak menunggu halaman
   * selesai dimuat ulang — lihat `ShopSidebar` untuk alasan yang sama.
   */
  const [value, setOptimisticValue] = useOptimistic<string | null>(
    currentOrderBy ? `${currentOrderBy}-${currentOrder}` : null,
  )

  /** `null` mengembalikan ke urutan bawaan — dulu pilihan "Default" di dropdown. */
  const applySort = (val: string | null) => {
    const params = new URLSearchParams(searchParams.toString())
    params.delete("page")

    if (val === null) {
      params.delete("orderby")
      params.delete("order")
    } else {
      const [orderby, order] = val.split("-")
      params.set("orderby", orderby)
      params.set("order", order)
    }

    const query = params.toString()
    navigate(query ? `${basePath}?${query}` : basePath, () => setOptimisticValue(val))
  }

  const titleActive = value === "title-asc" || value === "title-desc"
  const nextTitle = titleActive ? NEXT_TITLE_SORT[value] : "title-asc"
  const TitleIcon = value === "title-desc" ? ArrowDownZA : ArrowDownAZ

  return (
    // Di layar sempit deretan ini digeser ke samping, bukan dipatahkan ke
    // baris baru: tombol urutan yang terbelah dua baris sulit dibaca.
    <div
      role="group"
      aria-label="Urutkan"
      className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]"
    >
      {SORT_BUTTONS.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            // Menekan tombol yang sedang aktif mematikannya, sama seperti A–Z
            // di putaran terakhirnya.
            onClick={() => applySort(active ? null : option.value)}
            className={cn(buttonBase, active ? buttonActive : buttonIdle)}
          >
            {option.label}
          </button>
        )
      })}

      <button
        type="button"
        aria-pressed={titleActive}
        aria-label={
          value === "title-asc"
            ? "Urut nama A sampai Z. Tekan untuk Z sampai A"
            : value === "title-desc"
              ? "Urut nama Z sampai A. Tekan untuk mematikan"
              : "Urut nama A sampai Z"
        }
        onClick={() => applySort(nextTitle)}
        className={cn(buttonBase, titleActive ? buttonActive : buttonIdle)}
      >
        <TitleIcon className="h-3.5 w-3.5" aria-hidden="true" />
        {value === "title-desc" ? "Z–A" : "A–Z"}
      </button>

      {value !== null && (
        <button
          type="button"
          onClick={() => applySort(null)}
          className={cn(
            buttonBase,
            "border-transparent bg-transparent px-2 text-muted-foreground shadow-none hover:bg-muted hover:text-foreground",
          )}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Reset urutan
        </button>
      )}
    </div>
  )
}
