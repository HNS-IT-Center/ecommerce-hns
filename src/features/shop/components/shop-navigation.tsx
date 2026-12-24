"use client"

import { createContext, useCallback, useContext, useTransition, type ReactNode, type TransitionStartFunction } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Status "hasil sedang dimuat" yang dibagi seluruh kontrol katalog —
 * sidebar/sheet filter, tombol urutan, dan kotak kata kunci di `/shop` dan
 * `/search`.
 *
 * Kenapa perlu: setiap kontrol itu mengganti query URL, lalu halaman (Server
 * Component) memuat ulang produknya dari database. Selama itu layar dulu
 * tidak berubah sama sekali — centangnya pun baru muncul setelah server
 * menjawab, karena ia dibaca dari URL. Di ponsel, apalagi setelah sheet
 * filter ditutup, katalog terlihat macet.
 *
 * Kenapa satu transisi BERSAMA, bukan `useTransition` di tiap kontrol: yang
 * perlu tahu "sedang memuat" bukan hanya kontrol yang ditekan, melainkan grid
 * produk (`ShopResultsPending`) dan gelembung filter mobile — keduanya di luar
 * kontrol itu.
 */
interface ShopNavigationContextValue {
  isPending: boolean
  startTransition: TransitionStartFunction
}

const ShopNavigationContext = createContext<ShopNavigationContextValue | null>(null)

export function ShopNavigationProvider({ children }: { children: ReactNode }) {
  const [isPending, startTransition] = useTransition()
  return (
    <ShopNavigationContext.Provider value={{ isPending, startTransition }}>
      {children}
    </ShopNavigationContext.Provider>
  )
}

/**
 * `navigate(href, beforeNavigate?)` menggantikan `router.push(href, { scroll: false })`.
 *
 * `beforeNavigate` dijalankan di DALAM transisi yang sama — tempat memanggil
 * setter `useOptimistic`, supaya centang/tombol aktif langsung berubah dan
 * bertahan sampai halaman baru tiba.
 *
 * Di luar provider hook ini tetap berfungsi dengan transisinya sendiri;
 * hanya indikator di grid & gelembung yang tidak ikut menyala.
 */
export function useShopNavigation() {
  const ctx = useContext(ShopNavigationContext)
  const router = useRouter()
  const [localPending, localStartTransition] = useTransition()

  const isPending = ctx ? ctx.isPending : localPending
  const startTransition = ctx ? ctx.startTransition : localStartTransition

  const navigate = useCallback(
    (href: string, beforeNavigate?: () => void) => {
      startTransition(() => {
        beforeNavigate?.()
        router.push(href, { scroll: false })
      })
    },
    [router, startTransition],
  )

  return { isPending, navigate }
}

/**
 * Pembungkus area hasil (grid + paginasi / keadaan kosong). Selama halaman
 * baru dimuat, isinya diredupkan dan tidak bisa ditekan — produk yang tampil
 * masih milik filter LAMA, dan menekan salah satunya membawa pembeli ke hasil
 * yang tidak ia minta — dan label "Memuat produk…" menempel di atas layar.
 */
export function ShopResultsPending({ children }: { children: ReactNode }) {
  const { isPending } = useShopNavigation()

  return (
    <div className="relative" aria-busy={isPending}>
      <div
        className={cn(
          "transition-opacity duration-200",
          isPending && "pointer-events-none opacity-50",
        )}
      >
        {children}
      </div>
      {isPending && (
        <div className="pointer-events-none absolute inset-0 z-10">
          {/* `top-20`: di bawah header toko yang `fixed` setinggi 4rem. */}
          <div className="sticky top-20 flex justify-center pt-2">
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground shadow-lg animate-in fade-in"
            >
              <Loader2 className="h-4 w-4 animate-spin text-brand-green" aria-hidden="true" />
              Memuat produk…
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
