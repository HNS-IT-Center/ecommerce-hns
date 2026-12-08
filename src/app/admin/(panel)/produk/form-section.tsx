"use client"

import * as React from "react"
import { TriangleAlert } from "lucide-react"
import type { FieldErrors } from "react-hook-form"
import type { ProductFormValues } from "@/lib/validators/product"
import { revealInvalidFields } from "@/lib/utils/reveal-invalid-fields"
import { cn } from "@/lib/utils"
import { listInvalidProductFields } from "./invalid-fields"

/**
 * Kerangka tampilan bersama form produk & Quick Edit (Desember 2026).
 *
 * Murni tampilan: tidak ada yang di sini membaca atau menulis nilai form —
 * pengikatan react-hook-form tetap di pemanggil, dan pembungkus `data-field`
 * yang dicari `revealInvalidFields` tetap dipasang pemanggil di kolomnya
 * masing-masing.
 */

/** Gaya isian bersama: tinggi 44px, sudut membulat, latar redup yang terang
 *  saat fokus. Varian `md:` perlu supaya menang atas `md:text-sm` bawaan Input. */
export const FIELD_CLASS =
  "h-11 rounded-xl bg-muted/40 text-sm md:text-sm focus-visible:bg-background dark:bg-input/30"

export const TEXTAREA_CLASS =
  "w-full rounded-xl border border-input bg-muted/40 px-3 py-2.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-background focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"

/** Teks bantuan di bawah isian. */
export const HINT_CLASS = "mt-1.5 text-xs leading-relaxed text-muted-foreground"

export const ERROR_CLASS = "mt-1.5 text-xs font-medium text-destructive"

type FormSectionProps = {
  icon: React.ElementType
  title: string
  description?: React.ReactNode
  /** Kelas warna ubin ikon, mis. `bg-primary/10 text-primary`. */
  accent: string
  /** Tombol di kanan judul (mis. "Tambah Atribut"). */
  action?: React.ReactNode
  /** Untuk tombol lompat-seksi — `scrollIntoView` ke elemen ini. */
  id?: string
  className?: string
  contentClassName?: string
  /** Dipasang di pembungkus ISI, bukan kartunya — lihat kategori. */
  contentProps?: React.HTMLAttributes<HTMLDivElement> & { "data-field"?: string }
  children: React.ReactNode
}

export function FormSection({
  icon: Icon,
  title,
  description,
  accent,
  action,
  id,
  className,
  contentClassName,
  contentProps,
  children,
}: FormSectionProps) {
  return (
    <section
      id={id}
      className={cn(
        // scroll-mt: tombol lompat-seksi tidak boleh menaruh judul di bawah
        // bilah simpan yang lengket di atas.
        "scroll-mt-24 rounded-2xl border border-border/70 bg-card text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.12)]",
        className,
      )}
    >
      <header className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
              accent,
            )}
          >
            <Icon className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] leading-tight font-semibold">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
            )}
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div
        {...contentProps}
        className={cn("px-4 pt-4 pb-4 sm:px-5 sm:pb-5", contentClassName, contentProps?.className)}
      >
        {children}
      </div>
    </section>
  )
}

export type SegmentOption<T extends string> = {
  value: T
  label: string
  icon?: React.ElementType
  /** Kelas teks/ikon saat terpilih, mis. `text-success`. */
  activeClass?: string
}

/**
 * Pilihan tunggal berbentuk tombol bersambung. Pengganti RadioGroup untuk
 * Status & Ketersediaan Stok — nilainya tetap ditulis pemanggil lewat
 * `onChange`, jadi `setValue(..., { shouldDirty: true })`-nya tidak berubah.
 */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: {
  value: T
  onChange: (value: T) => void
  options: readonly SegmentOption<T>[]
  ariaLabel: string
  className?: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("flex w-full gap-1 rounded-xl bg-muted/70 p-1", className)}
    >
      {options.map((opt) => {
        const active = opt.value === value
        const Icon = opt.icon
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-all outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              active
                ? cn("bg-background shadow-sm", opt.activeClass ?? "text-foreground")
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Keterangan tetap "N kolom perlu diisi" — PELENGKAP toast & nyala kolom,
 * bukan penggantinya. Toast hilang sendiri dan nyalanya padam setelah 3 detik;
 * banner ini bertahan sampai kolomnya benar (dihitung langsung dari `errors`,
 * yang divalidasi ulang tiap ketikan setelah percobaan simpan pertama), dan
 * nama kolomnya bisa diklik untuk dibawa ke sana lagi.
 */
export function InvalidFieldsBanner({
  errors,
  root,
  className,
}: {
  errors: FieldErrors<ProductFormValues>
  /** Ref ke elemen yang memuat semua `data-field` (form / modal). */
  root: React.RefObject<HTMLElement | null>
  className?: string
}) {
  const fields = listInvalidProductFields(errors)
  if (fields.length === 0) return null

  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive",
        className,
      )}
    >
      <TriangleAlert className="mt-px h-4 w-4 shrink-0" />
      <p className="min-w-0 leading-relaxed">
        <span className="font-semibold">
          {fields.length === 1 ? "1 kolom perlu diisi" : `${fields.length} kolom perlu diisi`}:
        </span>{" "}
        {fields.map((field, index) => (
          <React.Fragment key={field.key}>
            {index > 0 && ", "}
            <button
              type="button"
              onClick={() => revealInvalidFields(root.current, [field.key])}
              className="font-medium underline decoration-destructive/40 underline-offset-2 hover:decoration-destructive"
            >
              {field.label}
            </button>
          </React.Fragment>
        ))}
      </p>
    </div>
  )
}
