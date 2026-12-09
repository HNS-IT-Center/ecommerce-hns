"use client"

import { useState } from "react"
import { ImageIcon, Loader2, Upload, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { compressImage } from "@/lib/utils/image-compression"
import { IMAGE_ACCEPT_ATTRIBUTE } from "@/lib/validators/media-upload"

/**
 * Foto untuk halaman Tentang Kami: unggah ke R2 lewat `/api/admin/media`, jalur
 * yang sama dengan foto toko (`admin/toko/store-photo-field.tsx`).
 *
 * Bukan `StorePhotoField` yang dipakai ulang: yang itu menulis ke input
 * tersembunyi bernama `imageUrl` untuk formulir server, sedangkan editor ini
 * memegang seluruh isinya di state React dan butuh nilai terkendali.
 *
 * `aspectClass` menyamakan pratinjau dengan potongan yang tampil di halaman,
 * supaya staff melihat bagian foto yang benar-benar akan terlihat.
 */
export function PhotoField({
  label,
  value,
  onChange,
  aspectClass,
  hint,
  disabled,
}: {
  label: string
  value: string
  onChange: (url: string) => void
  aspectClass: string
  hint?: string
  disabled?: boolean
}) {
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    setUploading(true)
    setError(null)
    try {
      const { file: compressed } = await compressImage(file)
      const formData = new FormData()
      formData.append("file", compressed)
      const res = await fetch("/api/admin/media", { method: "POST", body: formData })
      const body = (await res.json()) as { source_url?: unknown; error?: unknown }
      if (!res.ok || typeof body.source_url !== "string") {
        throw new Error(typeof body.error === "string" ? body.error : "Upload foto gagal")
      }
      onChange(body.source_url)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload foto gagal")
    } finally {
      setUploading(false)
      e.target.value = ""
    }
  }

  return (
    <div>
      <span className="mb-1 block text-sm font-semibold text-foreground">{label}</span>
      {value ? (
        <div className={cn("relative overflow-hidden rounded-xl border border-input", aspectClass)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau admin; URL R2 hasil unggah */}
          <img src={value} alt={`Pratinjau ${label.toLowerCase()}`} className="h-full w-full object-cover" />
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange("")}
              className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
              aria-label={`Hapus ${label.toLowerCase()}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ) : (
        <label
          className={cn(
            "flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-input text-muted-foreground transition-colors",
            disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:border-primary hover:text-primary",
            aspectClass,
          )}
        >
          {uploading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <>
              <span className="flex items-center gap-1.5">
                <ImageIcon className="h-4 w-4" />
                <Upload className="h-4 w-4" />
              </span>
              <span className="text-xs font-medium">Unggah foto</span>
            </>
          )}
          <input
            type="file"
            accept={IMAGE_ACCEPT_ATTRIBUTE}
            className="sr-only"
            onChange={handleSelected}
            disabled={uploading || disabled}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
