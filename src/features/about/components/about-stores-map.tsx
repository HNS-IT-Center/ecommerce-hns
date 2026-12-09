"use client"

import { useEffect } from "react"
import Image from "next/image"
import type { LngLatBoundsLike } from "maplibre-gl"

import { Map, MapControls, MapMarker, MapPopup, MarkerContent, MarkerLabel, useMap } from "@/components/ui/map"
import { OpenStatusBadge } from "@/features/stores/components/open-status-badge"
import { cn } from "@/lib/utils"
import { formatOpeningHours, type StoreHours } from "@/lib/utils/opening-hours"

export type AboutMapStore = {
  id: string
  name: string
  latitude: number
  longitude: number
  hours: StoreHours[]
  imageUrl: string | null
  directionsUrl: string
}

/**
 * Jarak dari ujung bawah pin (titik koordinatnya) ke tengah kepala pin, dalam
 * piksel: SVG pin setinggi 42 dengan pusat kepala di y=16.
 *
 * Popup diberi `anchor: "center"` dan digeser sejauh ini ke atas, sehingga ia
 * muncul tepat dari tengah kepala pin dan menutupinya. Pin terlihat lagi begitu
 * popup ditutup.
 */
const PIN_HEAD = 26

const SINGLE_STORE_ZOOM = 16

/**
 * Kamera mengikuti cabang terpilih: pin digeser ke tengah peta (dikoreksi
 * `PIN_HEAD`), supaya popup yang muncul di tengahnya tidak terpotong tepi peta.
 */
function CameraFollowsSelection({ selected }: { selected: AboutMapStore | null }) {
  const { map } = useMap()

  useEffect(() => {
    if (!map || !selected) return
    map.easeTo({
      center: [selected.longitude, selected.latitude],
      zoom: Math.max(map.getZoom(), SINGLE_STORE_ZOOM),
      offset: [0, PIN_HEAD],
      duration: 600,
    })
  }, [map, selected])

  return null
}

type Props = {
  stores: AboutMapStore[]
  selectedId: string | null
  onSelect: (id: string | null) => void
}

export function AboutStoresMap({ stores, selectedId, onSelect }: Props) {
  if (stores.length === 0) return null

  const single = stores.length === 1 ? stores[0] : null
  const selected = stores.find((s) => s.id === selectedId) ?? null

  const bounds: LngLatBoundsLike | undefined = single
    ? undefined
    : [
        [Math.min(...stores.map((s) => s.longitude)), Math.min(...stores.map((s) => s.latitude))],
        [Math.max(...stores.map((s) => s.longitude)), Math.max(...stores.map((s) => s.latitude))],
      ]

  return (
    <Map
      // Situs selalu terang; tanpa ini mapcn mengikuti mode gelap sistem operasi.
      theme="light"
      center={single ? [single.longitude, single.latitude] : undefined}
      zoom={single ? SINGLE_STORE_ZOOM : undefined}
      bounds={bounds}
      fitBoundsOptions={{ padding: { top: 70, bottom: 60, left: 50, right: 50 }, maxZoom: 15 }}
      // Peta di tengah halaman panjang: dua jari / Ctrl+gulir untuk menggeser,
      // supaya gulir halaman tidak tersangkut di peta.
      cooperativeGestures
      className="isolate"
    >
      <CameraFollowsSelection selected={selected} />
      <MapControls position="bottom-right" showZoom />

      {stores.map((store, i) => (
        <MapMarker
          key={store.id}
          longitude={store.longitude}
          latitude={store.latitude}
          anchor="bottom"
          onClick={(e) => {
            e.stopPropagation()
            onSelect(store.id)
          }}
        >
          <MarkerContent className="origin-bottom text-sale-red">
            <svg width="32" height="42" viewBox="0 0 32 42" fill="none" aria-hidden="true">
              <path
                d="M16 41C16 41 30 25.5 30 16C30 8.26801 23.732 2 16 2C8.26801 2 2 8.26801 2 16C2 25.5 16 41 16 41Z"
                fill="currentColor"
                stroke="white"
                strokeWidth="2.5"
              />
              <text x="16" y="20.5" textAnchor="middle" fontSize="12" fontWeight="800" fill="white">
                {i + 1}
              </text>
            </svg>
            <MarkerLabel
              position="bottom"
              className="mt-0.5 rounded bg-background/95 px-1.5 py-0.5 text-[11px] font-bold shadow-sm"
            >
              {store.name}
            </MarkerLabel>
          </MarkerContent>
        </MapMarker>
      ))}

      {selected && (
        <MapPopup
          key={selected.id}
          longitude={selected.longitude}
          latitude={selected.latitude}
          anchor="center"
          offset={[0, -PIN_HEAD]}
          /*
            WAJIB false. Bawaan MapLibre memindahkan fokus ke isi popup saat
            dibuka, dan saat itu popup masih di koordinat tokonya, yang bisa
            jauh di luar peta karena kamera belum selesai bergeser. Browser lalu
            menggulir halaman ke arah elemen itu: memilih cabang dari kartu di
            bawah peta melontarkan halaman ratusan sampai ribuan piksel ke atas.
          */
          focusAfterOpen={false}
          closeButton
          onClose={() => onSelect(null)}
          // Tombol tutup bawaan mapcn kecil dan transparan; di atas foto ia perlu latar.
          className="w-60 overflow-hidden rounded-xl p-0 shadow-xl [&>button]:top-2 [&>button]:right-2 [&>button]:size-7 [&>button]:rounded-full [&>button]:bg-background/90"
        >
          {selected.imageUrl && (
            <div className="relative aspect-16/10 w-full bg-muted">
              <Image
                src={selected.imageUrl}
                alt={`Tampak depan ${selected.name}`}
                fill
                sizes="240px"
                className="object-cover"
              />
            </div>
          )}
          <div className={cn("p-3.5", !selected.imageUrl && "pr-8")}>
            <p className="text-[15px] font-extrabold leading-tight">{selected.name}</p>
            <OpenStatusBadge hours={selected.hours} className="mt-1.5" />
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {formatOpeningHours(selected.hours)}
            </p>
            <a
              href={selected.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 block rounded-lg bg-foreground px-3 py-2 text-center text-[13px] font-bold text-background hover:bg-foreground/85"
            >
              Petunjuk arah
            </a>
          </div>
        </MapPopup>
      )}
    </Map>
  )
}
