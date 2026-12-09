"use client"

import { useState } from "react"
import dynamic from "next/dynamic"

import { cn } from "@/lib/utils"
import { formatOpeningHours, type StoreHours } from "@/lib/utils/opening-hours"
import type { AboutMapStore } from "./about-stores-map"

/**
 * MapLibre menyentuh `window` saat dirender, jadi petanya dimuat hanya di
 * browser. Kartu cabang di sampingnya tetap HTML server, sehingga alamat dan
 * jam buka ada di HTML walau peta belum (atau tidak) termuat.
 */
const AboutStoresMap = dynamic(() => import("./about-stores-map").then((m) => m.AboutStoresMap), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-muted">
      <span className="text-sm text-muted-foreground">Memuat peta…</span>
    </div>
  ),
})

export type AboutStoreCard = {
  id: string
  name: string
  address: string
  phone: string
  hours: StoreHours[]
  directionsUrl: string
  whatsappUrl: string
  /** Null bila koordinat belum diisi di /admin/toko: kartunya tetap tampil, pinnya tidak. */
  map: AboutMapStore | null
}

export function AboutStores({ stores }: { stores: AboutStoreCard[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const mapStores = stores.flatMap((s) => (s.map ? [s.map] : []))

  return (
    <div className={cn("mt-6 grid gap-5", mapStores.length > 0 && "lg:grid-cols-[1.25fr_1fr]")}>
      {mapStores.length > 0 && (
        <div className="h-105 overflow-hidden rounded-xl border border-input bg-muted lg:h-auto lg:min-h-115">
          <AboutStoresMap stores={mapStores} selectedId={selectedId} onSelect={setSelectedId} />
        </div>
      )}

      {/* Bingkai merah tebal bergeser ke kanan bawah menandai cabang yang sedang
          dibuka di peta; ruang `pr-3 pb-3` menampung bingkai itu. */}
      <div className="grid content-start gap-6 pr-3 pb-3">
        {stores.map((store) => {
          const active = store.id === selectedId
          return (
            <article
              key={store.id}
              className={cn(
                "rounded-sm border border-input bg-background p-4.5 transition-shadow motion-reduce:transition-none",
                store.map && "cursor-pointer",
                active ? "shadow-[12px_12px_0_var(--color-sale-red)]" : store.map && "hover:shadow-[4px_4px_0_#f1b4b5]",
              )}
              onClick={(e) => {
                if (!store.map || (e.target as HTMLElement).closest("a")) return
                setSelectedId(store.id)
              }}
            >
              <h3 className="text-[17px] font-extrabold">
                {store.map ? (
                  // Tombol sungguhan untuk keyboard; klik di mana pun pada kartu tetap bekerja.
                  <button
                    type="button"
                    onClick={() => setSelectedId(store.id)}
                    aria-pressed={active}
                    className="text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sale-red"
                  >
                    {store.name}
                  </button>
                ) : (
                  store.name
                )}
              </h3>
              <dl className="mt-2.5 grid grid-cols-[64px_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Alamat</dt>
                <dd>{store.address}</dd>
                <dt className="text-muted-foreground">Jam</dt>
                <dd>{formatOpeningHours(store.hours)}</dd>
                {store.phone && (
                  <>
                    <dt className="text-muted-foreground">Telepon</dt>
                    <dd>{store.phone}</dd>
                  </>
                )}
              </dl>
              <div className="mt-3.5 flex gap-2">
                <a
                  href={store.directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-input px-3 text-sm font-bold hover:border-foreground"
                >
                  Petunjuk arah
                </a>
                {store.phone && (
                  <a
                    href={store.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-whatsapp px-3 text-sm font-bold text-white hover:brightness-95"
                  >
                    WhatsApp
                  </a>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
