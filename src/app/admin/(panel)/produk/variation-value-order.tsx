"use client"

import * as React from "react"
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import { ArrowLeftRight, GripVertical } from "lucide-react"

import { cn } from "@/lib/utils"
import {
  distinctVariationValues,
  orderVariationValues,
  variationValueOrderKey,
  type VariationValueOrder,
} from "@/lib/utils/variation-value-order"
import type { ProductVariationValues } from "@/lib/validators/product"

type Props = {
  attributes: string[]
  variations: ProductVariationValues[]
  valueOrder: VariationValueOrder | undefined
  onValueOrderChange: (next: VariationValueOrder) => void
}

/**
 * Urutan tombol pilihan varian di halaman produk — deretan chip yang diseret
 * mendatar, duduk di dalam kartu "2. Daftar varian".
 *
 * Ada karena urutan bawaan tidak bisa ditebak dengan benar: "128GB, 1TB,
 * 256GB, 2TB, 512GB" adalah urutan abjad, dan aturan "urutkan angka" pun
 * salah begitu satuannya berbeda (1TB > 512GB). Staff yang tahu urutan yang
 * masuk akal, jadi staff yang menentukan — per produk.
 *
 * Chip-nya DITURUNKAN dari nilai yang dipakai varian di bawahnya, bukan diisi
 * terpisah: menambah varian berukuran baru otomatis memunculkan chip-nya di
 * ujung deretan, dan nilai yang tidak lagi dipakai hilang sendiri. Yang
 * disimpan hanya urutannya (lihat `lib/utils/variation-value-order.ts`).
 *
 * Keyboard: fokus ke chip, lalu panah kiri/kanan untuk menggeser.
 */
export function VariationValueOrderEditor({
  attributes,
  variations,
  valueOrder,
  onValueOrderChange,
}: Props) {
  const daftar = attributes
    .map((name) => {
      const key = variationValueOrderKey(name)
      return {
        name,
        key,
        values: orderVariationValues(distinctVariationValues(variations, name), valueOrder?.[key]),
      }
    })
    // Satu nilai tidak punya urutan untuk diatur.
    .filter((attr) => attr.values.length > 1)

  if (daftar.length === 0) return null

  function simpan(key: string, values: string[]) {
    onValueOrderChange({ ...(valueOrder ?? {}), [key]: values })
  }

  return (
    <section
      aria-label="Urutan pilihan varian"
      className="relative mb-3 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.07] via-card to-card p-3 shadow-sm sm:p-4"
    >
      {/* Pendar halus di pojok — memberi kedalaman tanpa menambah garis. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/10 blur-2xl"
      />

      <div className="relative mb-3 flex items-start gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm shadow-primary/30">
          <ArrowLeftRight className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-tight">Urutan tampil di halaman produk</p>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            Seret chip ke kiri atau kanan. Tersimpan saat menekan Simpan.
          </p>
        </div>
      </div>

      <div className="relative space-y-3">
        {daftar.map((attr) => (
          <DeretanChip
            key={attr.key}
            name={attr.name}
            values={attr.values}
            onChange={(values) => simpan(attr.key, values)}
          />
        ))}
      </div>
    </section>
  )
}

function pindahkan<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

type Sisi = "before" | "after"

/**
 * Pointer dulu — chip yang tepat di bawah jari/kursor. Kalau pointer sedang di
 * celah antar chip, jatuh ke chip terdekat supaya penanda sisipan tidak
 * berkedip hilang-muncul.
 */
const deteksiTabrakan: CollisionDetection = (args) => {
  const kena = pointerWithin(args)
  return kena.length > 0 ? kena : closestCenter(args)
}

/** Koordinat X pointer saat ini dari event seret dnd-kit. */
function pointerX(event: DragMoveEvent): number | null {
  const awal = event.activatorEvent
  if (awal instanceof PointerEvent || awal instanceof MouseEvent) return awal.clientX + event.delta.x
  if (typeof TouchEvent !== "undefined" && awal instanceof TouchEvent && awal.touches[0]) {
    return awal.touches[0].clientX + event.delta.x
  }
  return null
}

/**
 * Satu atribut = satu `DndContext`, supaya chip WARNA tidak bisa dijatuhkan ke
 * deretan KAPASITAS. Id seret = nilainya sendiri: nilai dalam satu atribut
 * sudah dijamin unik (tanpa membedakan huruf besar/kecil) oleh
 * `distinctVariationValues`.
 *
 * Tidak memakai pengurutan langsung selagi diseret (chip lain bergeser):
 * dengan chip yang lebarnya berbeda-beda ("1TB" vs "512GB NVMe"), deretan yang
 * terus bergeser membuat sasaran di bawah pointer ikut berganti dan chip-nya
 * meloncat bolak-balik. Garis sisipan di antara chip memberi kepastian yang
 * sama tanpa gerakan liar itu.
 */
function DeretanChip({
  name,
  values,
  onChange,
}: {
  name: string
  values: string[]
  onChange: (values: string[]) => void
}) {
  /** Ambang 6 piksel: klik/fokus biasa pada chip tidak terbaca sebagai seretan. */
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const [aktif, setAktif] = React.useState<string | null>(null)
  const [sasaran, setSasaran] = React.useState<{ id: string; sisi: Sisi } | null>(null)

  function handleDragStart(event: DragStartEvent) {
    setAktif(String(event.active.id))
  }

  function handleDragMove(event: DragMoveEvent) {
    const { over, active } = event
    if (!over || over.id === active.id) {
      setSasaran(null)
      return
    }
    const x = pointerX(event)
    const tengah = over.rect.left + over.rect.width / 2
    const sisi: Sisi = x !== null && x < tengah ? "before" : "after"
    setSasaran((lama) => (lama?.id === over.id && lama.sisi === sisi ? lama : { id: String(over.id), sisi }))
  }

  function selesai() {
    setAktif(null)
    setSasaran(null)
  }

  function handleDragEnd(event: DragEndEvent) {
    const id = String(event.active.id)
    const tujuan = sasaran
    selesai()
    if (!tujuan || tujuan.id === id) return

    const from = values.indexOf(id)
    const target = values.indexOf(tujuan.id)
    if (from < 0 || target < 0) return
    // Indeks sisipan dihitung SETELAH chip yang diseret diangkat dari deretan.
    let to = target + (tujuan.sisi === "after" ? 1 : 0)
    if (from < to) to -= 1
    if (to === from) return
    onChange(pindahkan(values, from, to))
  }

  const indeksAktif = aktif ? values.indexOf(aktif) : -1

  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {name}
        <span className="rounded-full bg-muted px-1.5 py-px text-[10px] font-semibold tabular-nums tracking-normal">
          {values.length}
        </span>
      </p>

      <DndContext
        sensors={sensors}
        collisionDetection={deteksiTabrakan}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onDragCancel={selesai}
      >
        <ol className="flex flex-wrap gap-2">
          {values.map((value, index) => (
            <Chip
              key={value}
              value={value}
              index={index}
              total={values.length}
              penanda={sasaran?.id === value ? sasaran.sisi : null}
              onMove={(to) => onChange(pindahkan(values, index, to))}
            />
          ))}
        </ol>

        {/* Chip yang "terangkat" mengikuti pointer, di atas segalanya. */}
        <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" }}>
          {aktif ? <TampilanChip value={aktif} index={indeksAktif} terangkat /> : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

function Chip({
  value,
  index,
  total,
  penanda,
  onMove,
}: {
  value: string
  index: number
  total: number
  penanda: Sisi | null
  onMove: (to: number) => void
}) {
  // Dibongkar langsung, bukan lewat `objek.properti` — aturan lint React
  // menganggap akses properti pada hasil kait ini sebagai membaca ref saat
  // render (catatan yang sama di banner-list.tsx).
  const { attributes, listeners, isDragging, setNodeRef: setDragRef } = useDraggable({ id: value })
  const { setNodeRef: setDropRef } = useDroppable({ id: value })

  const setRefs = React.useCallback(
    (node: HTMLLIElement | null) => {
      setDragRef(node)
      setDropRef(node)
    },
    [setDragRef, setDropRef],
  )

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault()
      onMove(index - 1)
    } else if (e.key === "ArrowRight" && index < total - 1) {
      e.preventDefault()
      onMove(index + 1)
    }
  }

  return (
    <li
      ref={setRefs}
      {...listeners}
      {...attributes}
      onKeyDown={handleKeyDown}
      aria-label={`${value}, urutan ${index + 1} dari ${total}. Panah kiri/kanan untuk menggeser.`}
      className="relative touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      {/* Garis sisipan: di sisi mana chip yang diseret akan mendarat. */}
      {penanda && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-y-0.5 z-10 w-1 rounded-full bg-primary shadow-[0_0_0_3px] shadow-primary/20",
            penanda === "before" ? "-left-[6px]" : "-right-[6px]",
          )}
        />
      )}
      <TampilanChip value={value} index={index} bayangan={isDragging} />
    </li>
  )
}

/** Wujud chip — dipakai chip di deretan maupun salinan yang melayang saat diseret. */
function TampilanChip({
  value,
  index,
  terangkat = false,
  bayangan = false,
}: {
  value: string
  index: number
  /** Salinan yang sedang dipegang pointer. */
  terangkat?: boolean
  /** Tempat asal chip selagi salinannya diseret. */
  bayangan?: boolean
}) {
  return (
    <span
      className={cn(
        "group inline-flex select-none items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-xs font-semibold transition-all duration-150",
        bayangan
          ? "border-dashed border-primary/40 bg-primary/5 text-transparent shadow-none"
          : "border-border bg-card text-foreground shadow-sm shadow-black/5",
        !bayangan &&
          !terangkat &&
          "cursor-grab hover:-translate-y-px hover:border-primary/40 hover:shadow-md active:cursor-grabbing",
        terangkat && "-rotate-2 scale-105 cursor-grabbing border-primary bg-card shadow-xl shadow-primary/25 ring-2 ring-primary/30",
      )}
    >
      <span
        className={cn(
          "grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold tabular-nums transition-colors",
          bayangan
            ? "bg-transparent text-transparent"
            : terangkat
              ? "bg-primary text-primary-foreground"
              : "bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground",
        )}
      >
        {index + 1}
      </span>
      <span className="max-w-[12rem] truncate">{value}</span>
      <GripVertical
        aria-hidden="true"
        className={cn(
          "-mr-1 h-3.5 w-3.5 shrink-0 transition-opacity",
          bayangan ? "opacity-0" : terangkat ? "text-primary opacity-100" : "text-muted-foreground opacity-40 group-hover:opacity-100",
        )}
      />
    </span>
  )
}
