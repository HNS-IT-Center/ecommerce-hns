"use client"

import * as React from "react"
import { ImagePlus, Images, Plus, Trash2, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Combobox, type ComboboxOption } from "@/components/ui/combobox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { RupiahInput } from "@/components/ui/rupiah-input"
import { cn } from "@/lib/utils"
import { normalizeAttributeName } from "@/lib/utils/attribute-name"
import type { ProductVariationValues } from "@/lib/validators/product"
import { IMAGE_ACCEPT_ATTRIBUTE } from "@/lib/validators/media-upload"
import type { ProductAttributeTaxonomy } from "@/types/woocommerce"
import type { VariationValueOrder } from "@/lib/utils/variation-value-order"
import { useAttributeValues } from "./use-attribute-values"
import { VariationValueOrderEditor } from "./variation-value-order"

type VariationEditorProps = {
  /** Nama atribut pembeda, mis. ["WARNA"]. */
  attributes: string[]
  onAttributesChange: (attributes: string[]) => void
  variations: ProductVariationValues[]
  onVariationsChange: (variations: ProductVariationValues[]) => void
  /** Urutan tombol pilihan per atribut di halaman produk (chip di kartu "2. Daftar varian"). */
  valueOrder?: VariationValueOrder
  onValueOrderChange?: (next: VariationValueOrder) => void
  attributeOptions: ProductAttributeTaxonomy[]
  /**
   * Gambar yang sudah ada di galeri produk ini.
   *
   * Sebagian besar varian memakai foto yang sudah diunggah untuk produknya —
   * memaksa admin mengunggah ulang berkas yang sama hanya menggandakan berkas
   * di R2 dan memakan waktu.
   */
  galleryImages?: { id: string; url: string }[]
  /** Pesan galat per baris dari react-hook-form, dikunci indeks varian. */
  errors?: Record<number, string | undefined>
  attributesError?: string
  variationsError?: string
}

const FIELD_CLASS = "h-10 rounded-xl bg-background text-xs md:text-xs"

function emptyVariation(attributes: string[]): ProductVariationValues {
  return {
    attributes: Object.fromEntries(attributes.map((name) => [name, ""])),
    sku: "",
    regularPrice: "",
    salePrice: "",
    stockStatus: "instock",
    stockQuantity: undefined,
    imageUrl: "",
  }
}

/** Label ringkas untuk judul kartu varian, mis. "MERAH / XL". */
function variationLabel(variation: ProductVariationValues, attributes: string[]): string {
  const parts = attributes.map((name) => variation.attributes[name]?.trim()).filter(Boolean)
  return parts.length > 0 ? parts.join(" / ") : "Varian baru"
}

/**
 * Editor varian untuk produk bertipe "variable".
 *
 * Tiap varian adalah baris produk tersendiri di database (`type: VARIATION`
 * menunjuk induk lewat `parent_id`), jadi masing-masing punya harga, SKU, stok,
 * dan gambar sendiri — mengikuti struktur 2.077 varian warisan WooCommerce.
 *
 * Ditampilkan sebagai kartu bertumpuk, bukan tabel menyamping. Alasannya
 * konkret: dengan 6 kolom isian ditambah kolom per atribut, tabel memaksa
 * gulir horizontal bahkan di layar lebar, dan di ponsel praktis tidak terpakai.
 * Kartu membuat tiap varian terbaca utuh tanpa menggulir ke samping.
 */
export function VariationEditor({
  attributes,
  onAttributesChange,
  variations,
  onVariationsChange,
  valueOrder,
  onValueOrderChange,
  attributeOptions,
  galleryImages = [],
  errors,
  attributesError,
  variationsError,
}: VariationEditorProps) {
  const [attributeDraft, setAttributeDraft] = React.useState("")
  /** Indeks varian yang sedang membuka pemilih gambar dari galeri produk. */
  const [pickerIndex, setPickerIndex] = React.useState<number | null>(null)

  const attributeChoices: ComboboxOption[] = React.useMemo(
    () => attributeOptions.map((attr) => ({ id: attr.id, label: attr.name })),
    [attributeOptions],
  )

  // Nilai yang sudah ada untuk tiap atribut pembeda, mis. 296 nilai WARNA.
  const valuesByAttribute = useAttributeValues(attributes, attributeOptions)

  /**
   * Dipanggil HANYA dari `onCommit` combobox (klik saran / Enter / blur),
   * bukan dari `onValueChange`. Kalau dipanggil per ketikan, mengetik "WARNA"
   * akan menambahkan lima atribut: W, WA, WAR, WARN, WARNA.
   */
  function addAttribute(name: string) {
    const normalized = normalizeAttributeName(name)
    setAttributeDraft("")
    if (!normalized) return
    // Dibandingkan tanpa huruf besar/kecil dan dalam bentuk yang sudah
    // dirapikan, supaya "Warna", "WARNA", dan "Warna:" tidak jadi tiga kolom
    // yang sebenarnya satu atribut.
    const isDuplicate = attributes.some(
      (a) => normalizeAttributeName(a).toLowerCase() === normalized.toLowerCase(),
    )
    if (isDuplicate) return

    onAttributesChange([...attributes, normalized])
    // Varian yang sudah ada ikut mendapat kolom baru dengan nilai kosong,
    // supaya bentuk datanya seragam dan validasi bisa menandainya.
    onVariationsChange(
      variations.map((v) => ({ ...v, attributes: { ...v.attributes, [normalized]: "" } })),
    )
  }

  function removeAttribute(name: string) {
    onAttributesChange(attributes.filter((a) => a !== name))
    onVariationsChange(
      variations.map((v) => {
        const next = { ...v.attributes }
        delete next[name]
        return { ...v, attributes: next }
      }),
    )
  }

  function updateVariation(index: number, patch: Partial<ProductVariationValues>) {
    onVariationsChange(variations.map((v, i) => (i === index ? { ...v, ...patch } : v)))
  }

  function updateVariationAttribute(index: number, name: string, value: string) {
    onVariationsChange(
      variations.map((v, i) =>
        i === index ? { ...v, attributes: { ...v.attributes, [name]: value } } : v,
      ),
    )
  }

  /**
   * Simpan berkas di klien, JANGAN unggah sekarang.
   *
   * Sama seperti galeri produk utama: pengunggahan ditunda sampai tombol Simpan
   * ditekan. Mengunggah seketika berarti setiap gambar yang dipilih lalu
   * dibatalkan admin tetap tinggal di R2 sebagai berkas yatim yang tak pernah
   * dirujuk baris mana pun.
   */
  function pickImage(index: number, file: File) {
    const previous = variations[index]?.imagePreview
    if (previous) URL.revokeObjectURL(previous)

    updateVariation(index, {
      imageFile: file,
      imagePreview: URL.createObjectURL(file),
    })
  }

  function clearImage(index: number) {
    const previous = variations[index]?.imagePreview
    if (previous) URL.revokeObjectURL(previous)
    updateVariation(index, { imageUrl: "", imageFile: undefined, imagePreview: undefined })
  }

  /**
   * Pakai gambar yang sudah ada di galeri produk.
   *
   * Berkas yang tertunda dibuang: memilih dari galeri berarti admin membatalkan
   * unggahan yang belum jadi, dan meninggalkannya akan menimpa pilihan ini saat
   * form disimpan.
   */
  function pickFromGallery(index: number, url: string) {
    const previous = variations[index]?.imagePreview
    if (previous) URL.revokeObjectURL(previous)
    updateVariation(index, { imageUrl: url, imageFile: undefined, imagePreview: undefined })
    setPickerIndex(null)
  }

  return (
    <div className="space-y-4">
      {/* Langkah 1 — atribut pembeda */}
      <div data-field="variationAttributes" className="rounded-2xl border border-border bg-muted/30 p-3 sm:p-4">
        <Label className="mb-1 gap-2">
          <StepBadge>1</StepBadge>
          Atribut pembeda varian
        </Label>
        <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
          Contoh: WARNA, UKURAN, PANJANG. Atribut inilah yang jadi pilihan pembeli di halaman produk.
          Pilih dari daftar atau ketik baru, lalu tekan Enter. Kalau nilai yang diketik sudah pernah
          dipakai dengan ejaan berbeda (mis. &ldquo;Hitam&rdquo;), ejaan lama yang dipakai supaya tidak
          muncul dua pilihan yang sebenarnya sama.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {attributes.map((name) => (
            <span
              key={name}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary/10 pr-1.5 pl-3 text-xs font-semibold text-primary"
            >
              {name}
              <button
                type="button"
                onClick={() => removeAttribute(name)}
                aria-label={`Hapus atribut ${name}`}
                className="rounded-full p-1 hover:bg-primary/20"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}

          <div className="w-full sm:w-60">
            <Combobox
              value={attributeDraft}
              onValueChange={setAttributeDraft}
              onCommit={addAttribute}
              options={attributeChoices}
              placeholder="Pilih atau ketik atribut…"
              createHint={(q) => `Tekan Enter untuk membuat atribut baru: "${q}"`}
              inputClassName={FIELD_CLASS}
            />
          </div>
        </div>

        {attributesError && <p className="mt-2 text-xs text-destructive">{attributesError}</p>}
      </div>

      {/* Langkah 2 — daftar varian. `data-field` dibaca `revealInvalidFields`
          (lihat produk-form.tsx) untuk menunjukkan kolom yang gagal validasi. */}
      <div data-field="variations" className="rounded-2xl border border-border p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <Label className="gap-2">
            <StepBadge>2</StepBadge>
            Daftar varian
            {variations.length > 0 && (
              <span className="ml-1.5 font-normal text-muted-foreground">
                ({variations.length})
              </span>
            )}
          </Label>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5 rounded-lg"
            disabled={attributes.length === 0}
            onClick={() => onVariationsChange([...variations, emptyVariation(attributes)])}
          >
            <Plus className="h-4 w-4" />
            Tambah Varian
          </Button>
        </div>

        {/* Urutan pilihan sebagai deretan chip, tepat di atas varian yang
            menjadi sumbernya. Muncul sendiri begitu satu atribut punya dua
            nilai atau lebih; sebelum itu tidak ada yang bisa diurutkan. */}
        {onValueOrderChange && (
          <VariationValueOrderEditor
            attributes={attributes}
            variations={variations}
            valueOrder={valueOrder}
            onValueOrderChange={onValueOrderChange}
          />
        )}

        {attributes.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
            Tambah atribut pembeda dulu di langkah 1, baru varian bisa diisi.
          </p>
        ) : variations.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
            Belum ada varian. Klik &ldquo;Tambah Varian&rdquo; untuk mulai.
          </p>
        ) : (
          <div className="space-y-2.5">
            {variations.map((variation, index) => (
              <div
                key={variation.id ?? `new-${index}`}
                data-field={`variations.${index}`}
                className="@container rounded-xl border border-border bg-muted/20 p-3 transition-colors hover:border-primary/30"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-background text-[11px] font-bold text-muted-foreground shadow-sm">
                      {index + 1}
                    </span>
                    <span className="truncate">{variationLabel(variation, attributes)}</span>
                    {variation.id === undefined && (
                      <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold uppercase text-success">
                        Baru
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => onVariationsChange(variations.filter((_, i) => i !== index))}
                    className="shrink-0 rounded-lg p-1.5 text-destructive hover:bg-destructive/10"
                    aria-label={`Hapus varian ${variationLabel(variation, attributes)}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {/* Container query, bukan breakpoint layar: editor ini dipakai di
                    kolom utama form penuh (lebar) DAN di kolom kanan Quick
                    Edit (sempit) pada layar yang sama. */}
                <div className="flex flex-col gap-3 @md:flex-row">
                  {/* Gambar varian */}
                  <div className="shrink-0">
                    <label className="flex h-20 w-20 cursor-pointer items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-input bg-background hover:border-primary hover:text-primary">
                      {variation.imagePreview || variation.imageUrl ? (
                        /* URL gambar datang dari media eksternal (R2/WordPress)
                           dengan host bermacam-macam; next/image butuh daftar
                           host tetap di next.config, jadi <img> biasa dipakai.
                           Pratinjau lokal (blob:) juga tidak bisa lewat next/image. */
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={variation.imagePreview || variation.imageUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="flex flex-col items-center gap-1 text-muted-foreground">
                          <ImagePlus className="h-5 w-5" />
                          <span className="text-[10px]">Gambar</span>
                        </span>
                      )}
                      <input
                        type="file"
                        accept={IMAGE_ACCEPT_ATTRIBUTE}
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) pickImage(index, file)
                          e.target.value = ""
                        }}
                      />
                    </label>
                    {galleryImages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPickerIndex(pickerIndex === index ? null : index)}
                        className="mt-1.5 flex w-20 items-center justify-center gap-1 rounded-lg border border-input bg-background py-1 text-[10px] font-medium text-muted-foreground hover:bg-muted"
                      >
                        <Images className="h-3 w-3" />
                        Galeri
                      </button>
                    )}
                    {(variation.imagePreview || variation.imageUrl) && (
                      <button
                        type="button"
                        onClick={() => clearImage(index)}
                        className="mt-1 w-20 text-[10px] text-muted-foreground hover:text-destructive"
                      >
                        Hapus gambar
                      </button>
                    )}
                    {variation.imagePreview && (
                      <p className="mt-0.5 w-20 text-[10px] text-muted-foreground">
                        Diunggah saat simpan
                      </p>
                    )}
                  </div>

                  {/* Isian varian */}
                  <div className="grid min-w-0 flex-1 grid-cols-2 gap-2.5 @2xl:grid-cols-4">
                    {attributes.map((name) => {
                      const options = valuesByAttribute[name.trim().toLowerCase()] ?? []
                      return (
                        <div key={name} className="col-span-1">
                          <Label className="mb-1 text-[11px] text-muted-foreground">{name}</Label>
                          {/* Combobox, bukan input bebas: nilai dipilih dari yang
                              sudah ada supaya "Black"/"BLACK"/"Hitam" tidak jadi
                              tiga pilihan berbeda di halaman produk. Nilai baru
                              tetap boleh diketik — backend meng-upsert-nya. */}
                          <Combobox
                            value={variation.attributes[name] ?? ""}
                            onValueChange={(v) => updateVariationAttribute(index, name, v)}
                            options={options}
                            placeholder={options.length > 0 ? "Pilih atau ketik…" : "Ketik nilai…"}
                            createHint={(q) => `Nilai baru: "${q}"`}
                            inputClassName={FIELD_CLASS}
                          />
                        </div>
                      )
                    })}

                    <div>
                      <Label className="mb-1 text-[11px] text-muted-foreground">SKU</Label>
                      <Input
                        value={variation.sku ?? ""}
                        onChange={(e) => updateVariation(index, { sku: e.target.value })}
                        placeholder="Opsional"
                        className={FIELD_CLASS}
                      />
                    </div>

                    <div>
                      <Label className="mb-1 text-[11px] text-muted-foreground">Harga</Label>
                      <RupiahInput
                        value={variation.regularPrice}
                        onValueChange={(v) => updateVariation(index, { regularPrice: v })}
                        className={FIELD_CLASS}
                      />
                    </div>

                    <div>
                      <Label className="mb-1 text-[11px] text-muted-foreground">Harga Obral</Label>
                      <RupiahInput
                        value={variation.salePrice ?? ""}
                        onValueChange={(v) => updateVariation(index, { salePrice: v })}
                        className={FIELD_CLASS}
                      />
                    </div>

                    <div>
                      <Label className="mb-1 text-[11px] text-muted-foreground">Stok</Label>
                      <select
                        value={variation.stockStatus}
                        onChange={(e) =>
                          updateVariation(index, {
                            stockStatus: e.target.value as ProductVariationValues["stockStatus"],
                          })
                        }
                        className="h-10 w-full rounded-xl border border-input bg-background px-2.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        <option value="instock">Tersedia</option>
                        <option value="outofstock">Habis</option>
                      </select>
                    </div>
                  </div>
                </div>

                {errors?.[index] && (
                  <p className="mt-2 text-xs font-medium text-destructive">{errors[index]}</p>
                )}
              </div>
            ))}
          </div>
        )}

        {variationsError && <p className="mt-2 text-xs text-destructive">{variationsError}</p>}
      </div>

      {/* Pemilih gambar sebagai dialog, bukan panel yang menyeruak di antara
          baris varian. Panel inline menggeser tata letak kartu setiap kali
          dibuka dan thumbnail-nya terjepit; dialog memberi ruang penuh dan
          menutup sendiri setelah gambar dipilih. */}
      <Dialog
        open={pickerIndex !== null}
        onOpenChange={(open) => !open && setPickerIndex(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Pilih Gambar Varian</DialogTitle>
            <DialogDescription>
              Gambar diambil dari galeri produk ini. Untuk memakai gambar lain, tutup dialog dan
              gunakan tombol unggah pada varian.
            </DialogDescription>
          </DialogHeader>

          <div className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto py-1 sm:grid-cols-4 md:grid-cols-5">
            {galleryImages.map((img) => {
              const isActive =
                pickerIndex !== null && variations[pickerIndex]?.imageUrl === img.url
              return (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => pickerIndex !== null && pickFromGallery(pickerIndex, img.url)}
                  className={cn(
                    "aspect-square overflow-hidden rounded-lg border-2 transition-colors",
                    isActive
                      ? "border-primary ring-2 ring-primary/40"
                      : "border-transparent hover:border-primary/50",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt="" className="h-full w-full object-cover" />
                </button>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Nomor langkah di judul kedua bagian editor varian. */
function StepBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
      {children}
    </span>
  )
}
