"use client"

import * as React from "react"
import { useState, useTransition } from "react"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  Loader2,
  Plus,
  X,
  PackageSearch,
  Wallet,
  FolderTree,
  Layers,
  CheckCircle2,
  XCircle,
  TriangleAlert,
  Zap,
  Save,
  ArrowUpRight,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { quickEditFormSchema, type ProductFormValues } from "@/lib/validators/product"
import type {
  ProductCategory,
  ProductAttributeTaxonomy,
  ProductVariation,
} from "@/types/woocommerce"
import { CategoryPicker } from "./category-picker"
import { AttributeRow } from "./attribute-row"
import { VariationEditor } from "./variation-editor"
import { announceInvalidProductFields } from "./invalid-fields"
import {
  ERROR_CLASS,
  FIELD_CLASS,
  FormSection,
  HINT_CLASS,
  InvalidFieldsBanner,
  SegmentedControl,
  TEXTAREA_CLASS,
  type SegmentOption,
} from "./form-section"
import { variationValueOrderKey } from "@/lib/utils/variation-value-order"
import { type BulkProductRow } from "./product-data-table"
import { AccurateCodeField } from "./accurate-code-field"
import { umumkanTautanOtomatis } from "./umumkan-tautan-otomatis"
import { PindahSkuButton, bacaBentrokSku } from "./pindah-sku"
import type { SkuConflict } from "@/types/woocommerce"
import { useToastManager } from "@/components/ui/toast"
import type { HasilTautDariSku } from "@/lib/api/accurate/price-table"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { RupiahInput } from "@/components/ui/rupiah-input"
import { cn } from "@/lib/utils"
import { readJsonResponse } from "@/lib/utils/read-json-response"

const STATUS_OPTIONS = [
  { value: "publish", label: "Publish", activeClass: "text-success" },
  { value: "draft", label: "Draft", activeClass: "text-muted-foreground" },
  { value: "private", label: "Private", activeClass: "text-info" },
] as const satisfies readonly SegmentOption<ProductFormValues["status"]>[]

const STOCK_OPTIONS = [
  { value: "instock", label: "Tersedia", icon: CheckCircle2, activeClass: "text-success" },
  { value: "outofstock", label: "Stok Habis", icon: XCircle, activeClass: "text-destructive" },
] as const satisfies readonly SegmentOption<ProductFormValues["stockStatus"]>[]

type QuickEditModalProps = {
  product: BulkProductRow
  categories: ProductCategory[]
  attributeOptions: ProductAttributeTaxonomy[]
  /** Tautan ke form produk lengkap, membawa saringan daftar asal. */
  fullFormHref: string
  /** Dipanggil setelah simpan berhasil, SEBELUM daftar dimuat ulang — dipakai
   *  daftar produk untuk menyorot baris ini begitu angka barunya tampil. */
  onSaved?: (productId: number) => void
  onClose: () => void
}

export function QuickEditModal({
  product,
  categories,
  attributeOptions,
  fullFormHref,
  onSaved,
  onClose,
}: QuickEditModalProps) {
  const router = useRouter()
  const toastManager = useToastManager()
  const formRef = React.useRef<HTMLFormElement>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  /** Terisi saat simpan ditolak karena SKU-nya dipegang produk lain. */
  const [tawaranPindahSku, setTawaranPindahSku] = useState<{
    bentrok: SkuConflict[]
    kirimUlang: () => Promise<void>
  } | null>(null)
  const [sedangPindah, setSedangPindah] = useState(false)
  const [isPending, startTransition] = useTransition()

  const raw = product.rawProduct
  const isVariable = raw?.type === "variable"

  // Atribut pembeda varian tidak disunting sebagai spesifikasi biasa: daftar
  // pilihan varian di induk dibangun dari sini, dan menyimpannya sebagai satu
  // nilai tunggal akan memangkas pilihan pembeli jadi satu opsi saja. Nilainya
  // diatur lewat tabel varian di bawah.
  const variationAttributeNames = (raw?.attributes ?? [])
    .filter((attr) => attr.variation)
    .map((attr) => attr.name)
  const variationAttributeKeys = new Set(
    variationAttributeNames.map((name) => name.trim().toLowerCase()),
  )

  // Urutan pilihan yang SEKARANG tersimpan di induk — sama seperti halaman
  // edit (`[id]/page.tsx`), supaya deretan chip dibuka dengan urutan yang sama
  // dengan halaman produk.
  const variationValueOrder: Record<string, string[]> = {}
  for (const attr of raw?.attributes ?? []) {
    if (attr.variation) variationValueOrder[variationValueOrderKey(attr.name)] = attr.options
  }

  // Varian tidak ikut dibawa baris tabel produk (25 baris x varian lengkap
  // terlalu mahal untuk data yang jarang dibuka), jadi dimuat saat modal ini
  // benar-benar terbuka.
  const [isLoadingVariations, setIsLoadingVariations] = useState(isVariable)
  const [variationsError, setVariationsError] = useState<string | null>(null)
  /** Dinaikkan tombol "Coba lagi" untuk memuat ulang varian tanpa menutup modal. */
  const [variationsAttempt, setVariationsAttempt] = useState(0)

  /**
   * Produk bervariasi yang variannya belum termuat TIDAK boleh disimpan.
   *
   * Dulu tetap boleh, dengan catatan "varian tidak akan diubah". Masalahnya,
   * staff yang membuka Quick Edit produk bervariasi hampir selalu datang untuk
   * mengubah harga — dan harga produk bervariasi hidup di variannya. Menyimpan
   * dalam keadaan ini berakhir dengan "tersimpan" tanpa satu pun harga berubah,
   * dan pelanggan tetap melihat harga lama.
   */
  const variationsBlocked = isVariable && (isLoadingVariations || variationsError !== null)

  function retryVariations() {
    setVariationsError(null)
    setIsLoadingVariations(true)
    setVariationsAttempt((n) => n + 1)
  }

  const {
    register,
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(quickEditFormSchema),
    // Kolom bermasalah ditunjukkan `announceInvalidProductFields`.
    shouldFocusError: false,
    defaultValues: {
      name: product.name,
      // Dimuat dari baris tabel kalau `raw` belum memuatnya. Alasannya sama
      // seperti di halaman edit: payload selalu menyertakan `sku`, jadi nilai
      // yang tidak dimuat akan ikut terhapus saat staff menyimpan.
      sku: raw?.sku || product.sku || "",
      // Tipe asli ikut dibawa supaya validasi memakai aturan yang benar —
      // produk bervariasi tidak diwajibkan punya harga sendiri. Varian tidak
      // disunting di sini, jadi daftarnya dibiarkan apa adanya dan tidak ikut
      // dikirim ke server (lihat catatan di payload).
      type: raw?.type === "variable" ? "variable" : "simple",
      variationAttributes: variationAttributeNames,
      variationValueOrder,
      variations: [],
      description: raw?.description || "",
      shortDescription: raw?.short_description || "",
      regularPrice: raw?.regular_price || String(product.price || ""),
      salePrice: raw?.sale_price || "",
      salePriceDateEnd: raw?.date_on_sale_to_gmt ? raw.date_on_sale_to_gmt.split("T")[0] : "",
      manageStock: false,
      // Quick Edit kini memakai dua keadaan yang sama dengan formulir penuh
      // (Tersedia / Stok Habis) — sebelumnya ada mode ketiga "Isi Jumlah Stok"
      // yang membingungkan, padahal jumlah stok cuma pelengkap dari "Tersedia".
      stockStatus: raw?.stock_status === "outofstock" ? "outofstock" : "instock",
      stockQuantity: raw?.stock_quantity ?? undefined,
      status:
        product.status === "publish" || product.status === "private" ? product.status : "draft",
      categoryIds: raw?.categories?.map((c) => c.id) ?? [],
      attributes: (raw?.attributes ?? [])
        .filter((attr) => !attr.variation)
        .map((attr) => ({
          name: attr.name,
          values: attr.options,
        })),
      imageIds: [],
      videoUrl: raw?.video_url ?? "",
      brand: raw?.brands?.[0]?.name ?? "",
    },
  })

  const { fields, append, remove } = useFieldArray({ control, name: "attributes" })
  const selectedCategoryIds = watch("categoryIds")
  const status = watch("status")
  const stockStatus = watch("stockStatus")
  const stockQuantity = watch("stockQuantity")
  const regularPrice = watch("regularPrice") ?? ""
  const salePrice = watch("salePrice") ?? ""
  const variationAttributes = watch("variationAttributes") ?? []
  const variations = watch("variations") ?? []
  const valueOrder = watch("variationValueOrder")

  React.useEffect(() => {
    if (!isVariable) return
    let cancelled = false

    async function load() {
      try {
        const res = await fetch(`/api/admin/products/variations?id=${product.id}`)
        const data = await readJsonResponse<ProductVariation[]>(res, "Gagal memuat varian")
        if (cancelled) return

        // Nama atribut diambil dari varian kalau induk tidak mencatatnya —
        // 85 induk warisan Woo tidak punya atribut di barisnya sendiri.
        const namesFromVariations: string[] = []
        for (const variation of data as ProductVariation[]) {
          for (const attr of variation.attributes) {
            if (attr.name && !namesFromVariations.some((n) => n.toLowerCase() === attr.name.toLowerCase())) {
              namesFromVariations.push(attr.name)
            }
          }
        }
        const names = variationAttributeNames.length > 0 ? variationAttributeNames : namesFromVariations

        setValue("variationAttributes", names)
        setValue(
          "variations",
          (data as ProductVariation[]).map((variation) => ({
            id: variation.id,
            attributes: Object.fromEntries(
              names.map((name) => [
                name,
                variation.attributes.find(
                  (a) => a.name.trim().toLowerCase() === name.trim().toLowerCase(),
                )?.option ?? "",
              ]),
            ),
            sku: variation.sku ?? "",
            regularPrice: variation.regular_price ?? "",
            salePrice: variation.sale_price ?? "",
            stockStatus: variation.stock_status === "outofstock" ? "outofstock" : "instock",
            stockQuantity: variation.stock_quantity ?? undefined,
            imageUrl: variation.image?.src ?? "",
          })),
        )
      } catch (error) {
        if (!cancelled) {
          setVariationsError(error instanceof Error ? error.message : "Gagal memuat varian")
        }
      } finally {
        if (!cancelled) setIsLoadingVariations(false)
      }
    }

    load()
    return () => {
      cancelled = true
    }
    // `variationAttributeNames` diturunkan dari `raw` yang tidak berubah selama
    // modal terbuka, jadi tidak perlu ikut jadi dependensi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVariable, product.id, setValue, variationsAttempt])

  /**
   * Unggah gambar varian yang masih ditahan di klien, sama seperti di formulir
   * penuh — berkas baru menunggu tombol Simpan supaya membatalkan modal tidak
   * meninggalkan berkas yatim di R2.
   */
  async function uploadPendingVariationImages(
    rows: ProductFormValues["variations"],
  ): Promise<(string | undefined)[]> {
    const urls: (string | undefined)[] = []
    for (const variation of rows) {
      if (!variation.imageFile) {
        urls.push(undefined)
        continue
      }
      const formData = new FormData()
      formData.append("file", variation.imageFile)
      const res = await fetch("/api/admin/media", { method: "POST", body: formData })
      const data = await readJsonResponse<{ source_url: string }>(res, "Upload gambar varian gagal")
      urls.push(data.source_url)
    }
    return urls
  }

  async function onSubmit(values: ProductFormValues) {
    setSubmitError(null)
    // Penjaga kedua di samping tombol yang dinonaktifkan: Enter di salah satu
    // isian tetap bisa mengirim form.
    if (variationsBlocked) return

    // Varian hanya dikirim kalau benar-benar termuat. Mengirim array kosong
    // berarti "hapus semua varian" bagi server, jadi kegagalan pemuatan tidak
    // boleh diam-diam berubah jadi penghapusan.
    const sendVariations =
      isVariable && !isLoadingVariations && variationsError === null && values.variations.length > 0

    const variationImageUrls = sendVariations
      ? await uploadPendingVariationImages(values.variations)
      : []

    const payload = {
      id: product.id,
      name: values.name,
      status: values.status,
      // Ikut dikirim juga untuk produk bervariasi yang kolomnya tidak tampil —
      // nilainya apa adanya dari defaultValues, jadi tidak ada yang berubah.
      sku: values.sku ?? "",
      regular_price: values.regularPrice,
      sale_price: values.salePrice || "",
      // Diakhiri pada penghujung hari yang dipilih supaya obral masih berlaku
      // sepanjang tanggal itu — sama seperti di formulir produk penuh.
      date_on_sale_to_gmt:
        values.salePrice && values.salePriceDateEnd
          ? new Date(`${values.salePriceDateEnd}T23:59:59`).toISOString()
          : "",
      manage_stock: values.stockStatus === "instock" && values.stockQuantity !== undefined,
      stock_status: values.stockStatus,
      // `null`, bukan 0 — sama seperti formulir penuh. "Tersedia" tanpa angka
      // berarti stok tidak dilacak per jumlah, dan mengirim 0 membuat server
      // menandainya habis.
      stock_quantity: values.stockStatus === "instock" ? values.stockQuantity ?? null : null,
      categories: values.categoryIds.map((id) => ({ id })),
      // Hanya atribut spesifikasi. Untuk produk bervariasi, daftar pilihan di
      // induk ditulis ulang oleh `syncProductVariations` dari data varian yang
      // dikirim di bawah — mengirimnya dua kali membuat keduanya berebut.
      //
      // Kalau varian TIDAK ikut dikirim (produk bervariasi yang varian-nya gagal
      // dimuat), atribut pembeda dikembalikan apa adanya supaya penyimpanan
      // tidak menghapus daftar pilihan di halaman produk.
      attributes: [
        ...values.attributes
          .filter((attr) => attr.name.trim() && attr.values.length > 0)
          .map((attr) => ({
            name: attr.name,
            options: attr.values,
            visible: true,
          })),
        ...(sendVariations
          ? []
          : (raw?.attributes ?? [])
              .filter((attr) => variationAttributeKeys.has(attr.name.trim().toLowerCase()))
              .map((attr) => ({ name: attr.name, options: attr.options, visible: true }))),
      ],
      ...(sendVariations && {
        type: "variable" as const,
        variation_attributes: values.variationAttributes,
        variation_value_order: values.variationValueOrder ?? {},
        variations: values.variations.map((variation, index) => ({
          id: variation.id,
          attributes: variation.attributes,
          sku: variation.sku || "",
          regular_price: variation.regularPrice,
          sale_price: variation.salePrice || "",
          stock_status: variation.stockStatus,
          stock_quantity: variation.stockQuantity,
          image_url: variationImageUrls[index] ?? variation.imageUrl ?? null,
        })),
      }),
    }

    await kirimProduk(payload)
  }

  /**
   * Gagal karena SKU dipegang produk lain → tawarkan memindahkannya dengan
   * muatan yang sama (gambar varian sudah terunggah, tidak diulang).
   */
  async function kirimProduk(payload: Record<string, unknown>) {
    setTawaranPindahSku(null)
    try {
      const res = await fetch("/api/admin/products", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await readJsonResponse<{ tautanOtomatis?: HasilTautDariSku }>(
        res,
        "Gagal menyimpan produk",
      )
      umumkanTautanOtomatis(toastManager, data.tautanOtomatis)

      onSaved?.(product.id)
      startTransition(() => {
        router.refresh()
        onClose()
      })
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Gagal menyimpan produk")
      const bentrok = bacaBentrokSku(error)
      if (bentrok.length > 0) {
        setTawaranPindahSku({
          bentrok,
          kirimUlang: async () => {
            setSubmitError(null)
            setSedangPindah(true)
            try {
              await kirimProduk({ ...payload, ambil_alih_sku: true })
            } finally {
              setSedangPindah(false)
            }
          },
        })
      }
    }
  }

  /** Dipakai di dua tempat menurut tipe produk — lihat tata letak di bawah. */
  const categorySection = (
    <FormSection
      icon={FolderTree}
      title="Kategori"
      accent="bg-warning/10 text-warning"
      className="order-3"
      contentProps={{ "data-field": "categoryIds" }}
    >
      {errors.categoryIds && (
        <p className="mb-2 text-xs font-medium text-destructive">{errors.categoryIds.message}</p>
      )}
      <CategoryPicker
        categories={categories}
        value={selectedCategoryIds ?? []}
        onChange={(ids) =>
          setValue("categoryIds", ids, { shouldValidate: true, shouldDirty: true })
        }
      />
    </FormSection>
  )

  const specSection = (
    <FormSection
      icon={Layers}
      title="Spesifikasi / Atribut"
      accent="bg-info/10 text-info"
      className="order-4"
      contentClassName="space-y-2.5"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-lg"
          onClick={() => append({ name: "", values: [] })}
        >
          <Plus className="h-3.5 w-3.5" />
          Tambah
        </Button>
      }
    >
      {fields.length === 0 && (
        <p className="rounded-xl border border-dashed border-input px-3 py-4 text-center text-xs text-muted-foreground">
          Belum ada atribut khusus untuk produk ini.
        </p>
      )}
      {fields.map((field, index) => (
        <div
          key={field.id}
          data-field={`attributes.${index}`}
          className="rounded-xl bg-muted/30 p-2"
        >
          <AttributeRow
            name={watch(`attributes.${index}.name`) ?? ""}
            values={watch(`attributes.${index}.values`) ?? []}
            onNameChange={(v) => setValue(`attributes.${index}.name`, v, { shouldDirty: true })}
            onValuesChange={(v) =>
              setValue(`attributes.${index}.values`, v, { shouldDirty: true })
            }
            onRemove={() => remove(index)}
            attributeOptions={attributeOptions}
          />
        </div>
      ))}
    </FormSection>
  )

  const isBusy = isSubmitting || isPending || sedangPindah
  const saveDisabled = isBusy || variationsBlocked
  const saveTitle = variationsError
    ? "Varian belum termuat — muat ulang dulu sebelum menyimpan"
    : undefined

  return (
    // Ponsel: layar penuh — modal mengambang di layar sempit menyisakan
    // isian yang terjepit. Desktop: dialog lebar di tengah.
    <div className="fixed inset-0 z-50 flex bg-black/50 md:items-center md:justify-center md:p-6 md:backdrop-blur-sm">
      {/* Lebih lebar dari 4xl sejak editor varian masuk ke sini: tiap baris
          varian membawa kolom atribut + SKU + harga + obral + stok. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qe-title"
        className="flex h-dvh w-full flex-col overflow-hidden bg-background md:h-auto md:max-h-full md:max-w-6xl md:rounded-3xl md:border md:border-border md:shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-border px-3 py-2.5 md:px-6 md:py-4">
          <button
            onClick={onClose}
            className="rounded-xl p-2 text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
            aria-label="Tutup"
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
          <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary md:flex">
            <Zap className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="qe-title" className="text-sm font-bold md:text-base">
              Quick Edit Produk
            </h2>
            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{product.name}</p>
          </div>
          <Link
            href={fullFormHref}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium text-primary hover:bg-primary/10"
          >
            <span className="hidden sm:inline">Buka form lengkap</span>
            <span className="sm:hidden">Form lengkap</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <div className="hidden items-center gap-2 md:flex">
            <Button type="button" variant="ghost" className="h-9 rounded-xl" onClick={onClose}>
              Batal
            </Button>
            <Button
              type="submit"
              form="quick-edit-form"
              disabled={saveDisabled}
              title={saveTitle}
              className="h-9 gap-2 rounded-xl px-4"
            >
              {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Simpan
            </Button>
            <button
              onClick={onClose}
              className="rounded-xl p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Tutup"
              type="button"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Di luar area gulir supaya tetap terlihat saat staff menggulir ke
            kolom yang dimaksud. Ponsel memakai salinan di bilah bawah. */}
        <InvalidFieldsBanner
          errors={errors}
          root={formRef}
          className="mx-6 mt-3 hidden md:flex"
        />

        {/* `pb-10` memberi ruang bernapas di bawah isian terakhir. Tanpa itu
            baris paling bawah menempel persis pada tepi dialog, dan saran
            dropdown yang terbuka di sana tidak punya tempat untuk muncul. */}
        <div className="flex-1 overflow-auto bg-muted/30 p-3 pb-10 md:p-6 md:pb-10">
          <form
            ref={formRef}
            id="quick-edit-form"
            onSubmit={handleSubmit(onSubmit, (formErrors) =>
              announceInvalidProductFields(formErrors, formRef.current, toastManager),
            )}
            className="space-y-4 md:space-y-5"
          >
            {submitError && (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  {submitError}
                  {tawaranPindahSku && (
                    <PindahSkuButton
                      bentrok={tawaranPindahSku.bentrok}
                      onPindahkan={tawaranPindahSku.kirimUlang}
                      disabled={isBusy}
                    />
                  )}
                </div>
              </div>
            )}

            {/* Ponsel: satu kolom dengan urutan dari `order-*` — kolom kiri
                memakai `contents` supaya anak-anaknya bisa diselipi kolom
                kanan (varian langsung di bawah Informasi Dasar, karena staff
                membuka Quick Edit produk bervariasi hampir selalu untuk
                harganya). Desktop: dua kolom biasa. */}
            <div
              className={cn(
                "flex flex-col gap-4 md:grid md:items-start md:gap-5",
                isVariable
                  ? "md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
                  : "md:grid-cols-2",
              )}
            >
              <div className="contents md:flex md:min-w-0 md:flex-col md:gap-5">
                <FormSection
                  icon={PackageSearch}
                  title="Informasi Dasar"
                  accent="bg-primary/10 text-primary"
                  className="order-1"
                  contentClassName="space-y-4"
                >
                  <div data-field="name">
                    <Label htmlFor="qe-name" className="mb-1.5">
                      Nama Produk
                    </Label>
                    <textarea
                      id="qe-name"
                      rows={2}
                      {...register("name", {
                        setValueAs: (v: unknown) =>
                          String(v ?? "").replace(/\s*\n+\s*/g, " ").trim(),
                      })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.preventDefault()
                      }}
                      className={cn(TEXTAREA_CLASS, "resize-none font-medium")}
                    />
                    {errors.name && <p className={ERROR_CLASS}>{errors.name.message}</p>}
                  </div>

                  {/* Sama seperti formulir penuh: kolom SKU induk hanya untuk
                      produk simple. Produk bervariasi mengisinya per varian
                      di editor varian. */}
                  {isVariable ? (
                    <div className="rounded-xl border border-dashed border-input px-3 py-2.5 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">SKU</span> diisi per varian
                      — lihat kolom SKU di daftar varian.
                    </div>
                  ) : (
                    <div data-field="sku">
                      <Label htmlFor="qe-sku" className="mb-1.5">
                        SKU <span className="font-normal text-muted-foreground">(opsional)</span>
                      </Label>
                      <Input
                        id="qe-sku"
                        className={cn(FIELD_CLASS, "font-mono")}
                        placeholder="Kosongkan kalau belum punya SKU"
                        {...register("sku")}
                      />
                      {errors.sku && <p className={ERROR_CLASS}>{errors.sku.message}</p>}
                      <p className={HINT_CLASS}>
                        Kode internal katalog web. Harus unik antar produk & varian. Bukan
                        Kode Accurate.
                      </p>
                    </div>
                  )}

                  {/* Kode Accurate berdiri sendiri, tidak ikut `register()`
                      formulir ini: ia tidak lewat `updateProduct` melainkan
                      `tautkanKode`, yang memeriksa kodenya ada di Accurate
                      dan belum menambat produk lain. Menyatukannya ke payload
                      produk akan melewati kedua pemeriksaan itu. */}
                  <AccurateCodeField
                    mode="simpan"
                    wooId={product.id}
                    kode={product.accurateCode}
                    indukBervarian={isVariable}
                    id="qe-accurate-code"
                  />

                  <div>
                    <Label className="mb-1.5">Status</Label>
                    <SegmentedControl
                      ariaLabel="Status produk"
                      value={status}
                      onChange={(val) => setValue("status", val, { shouldDirty: true })}
                      options={STATUS_OPTIONS}
                    />
                  </div>
                </FormSection>

                {/* Produk bervariasi tidak punya harga & stok sendiri — keduanya
                    nempel di tiap varian, dan halaman produk menampilkan "mulai
                    dari" varian termurah. Menampilkan kolom yang tidak berpengaruh
                    hanya mengundang staff mengisinya lalu bingung kenapa harga di
                    toko tidak berubah. */}
                <FormSection
                  icon={Wallet}
                  title="Harga & Stok"
                  accent="bg-success/10 text-success"
                  className={cn("order-2", isVariable && "hidden")}
                  contentClassName="space-y-4"
                >
                  <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                    <div data-field="regularPrice">
                      <Label htmlFor="qe-regularPrice" className="mb-1.5">
                        Harga Normal
                      </Label>
                      <RupiahInput
                        id="qe-regularPrice"
                        className={cn(FIELD_CLASS, "font-semibold")}
                        value={regularPrice}
                        onValueChange={(v) =>
                          setValue("regularPrice", v, { shouldDirty: true, shouldValidate: true })
                        }
                      />
                      {errors.regularPrice && (
                        <p className={ERROR_CLASS}>{errors.regularPrice.message}</p>
                      )}
                    </div>
                    <div>
                      <Label htmlFor="qe-salePrice" className="mb-1.5">
                        Harga Obral
                      </Label>
                      <RupiahInput
                        id="qe-salePrice"
                        className={cn(FIELD_CLASS, "font-semibold text-sale-red")}
                        value={salePrice}
                        onValueChange={(v) => setValue("salePrice", v, { shouldDirty: true })}
                      />
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="qe-salePriceDateEnd" className="mb-1.5">
                      Obral Berlaku Sampai{" "}
                      <span className="font-normal text-muted-foreground">(opsional)</span>
                    </Label>
                    <Input
                      id="qe-salePriceDateEnd"
                      type="date"
                      disabled={!salePrice}
                      className={cn(FIELD_CLASS, "w-full sm:w-60")}
                      {...register("salePriceDateEnd")}
                    />
                    <p className={HINT_CLASS}>
                      {salePrice
                        ? "Lewat tanggal ini harga otomatis kembali ke Harga Normal."
                        : "Isi Harga Obral dulu untuk mengatur batas waktunya."}
                    </p>
                  </div>

                  <div>
                    <Label className="mb-1.5">Ketersediaan Stok</Label>
                    <SegmentedControl
                      ariaLabel="Ketersediaan stok"
                      value={stockStatus}
                      onChange={(val) => setValue("stockStatus", val, { shouldDirty: true })}
                      options={STOCK_OPTIONS}
                      className="h-11"
                    />

                    {stockStatus === "instock" && (
                      <div data-field="stockQuantity" className="mt-3">
                        <Label htmlFor="qe-stockQuantity" className="mb-1.5">
                          Jumlah Stok{" "}
                          <span className="font-normal text-muted-foreground">(opsional)</span>
                        </Label>
                        {/* `value` dikendalikan eksplisit, bukan diserahkan ke
                            `register`. Input di sini adalah komponen Base UI,
                            yang menormalkan `value: undefined` pada input
                            number menjadi 0 — sehingga "belum diisi" tampil
                            sebagai stok nol, dan staff yang menyimpannya tanpa
                            sadar menandai produk habis. String kosong menjaga
                            field tetap terkendali sekaligus benar-benar
                            kosong. */}
                        <Input
                          id="qe-stockQuantity"
                          type="number"
                          min={0}
                          className={FIELD_CLASS}
                          placeholder="Kosongkan jika tidak dilacak per jumlah"
                          value={stockQuantity ?? ""}
                          onChange={(e) =>
                            setValue(
                              "stockQuantity",
                              e.target.value === "" ? undefined : Number(e.target.value),
                              { shouldDirty: true, shouldValidate: true },
                            )
                          }
                          onWheel={(e) => e.currentTarget.blur()}
                        />
                        {errors.stockQuantity && (
                          <p className={ERROR_CLASS}>{errors.stockQuantity.message}</p>
                        )}
                      </div>
                    )}
                  </div>
                </FormSection>

                {isVariable && categorySection}
                {isVariable && specSection}
              </div>

              <div
                className={cn(
                  "flex min-w-0 flex-col gap-4 md:order-none md:gap-5",
                  isVariable ? "order-2" : "order-3",
                )}
              >
                {!isVariable && categorySection}
                {!isVariable && specSection}

                {isVariable && (
                  <FormSection
                    icon={Layers}
                    title="Varian Produk"
                    description="Harga & stok produk ini ditentukan per varian"
                    accent="bg-info/10 text-info"
                  >
                    {isLoadingVariations ? (
                      <p className="flex items-center gap-2 rounded-xl border border-dashed border-input px-3 py-4 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Memuat varian…
                      </p>
                    ) : variationsError ? (
                      <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                        <div className="text-destructive">
                          <p className="font-medium">Varian gagal dimuat.</p>
                          <p className="mt-0.5">{variationsError}</p>
                          <p className="mt-1 text-muted-foreground">
                            Tombol Simpan dikunci sampai varian termuat — harga produk ini ada di
                            variannya, jadi menyimpan sekarang tidak akan mengubah harga apa pun.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={retryVariations}
                          className="shrink-0"
                        >
                          Coba lagi
                        </Button>
                      </div>
                    ) : (
                      <VariationEditor
                        attributes={variationAttributes}
                        onAttributesChange={(next) =>
                          setValue("variationAttributes", next, { shouldDirty: true })
                        }
                        variations={variations}
                        onVariationsChange={(next) =>
                          setValue("variations", next, { shouldDirty: true })
                        }
                        // Urutan pilihan ikut disunting & dikirim di sini juga.
                        // Tanpa ini, menyimpan dari Quick Edit menyusun ulang
                        // pilihan menurut urutan baris varian dan membuang
                        // urutan yang diatur di form penuh.
                        valueOrder={valueOrder}
                        onValueOrderChange={(next) =>
                          setValue("variationValueOrder", next, { shouldDirty: true })
                        }
                        attributeOptions={attributeOptions}
                        galleryImages={(raw?.images ?? []).map((img) => ({
                          id: String(img.id),
                          url: img.src,
                        }))}
                      />
                    )}
                  </FormSection>
                )}
              </div>
            </div>
          </form>
        </div>

        {/* Bilah aksi ponsel — jempol tidak perlu naik ke pojok atas. */}
        <div className="border-t border-border bg-background px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:hidden">
          <InvalidFieldsBanner errors={errors} root={formRef} className="mb-2" />
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1 rounded-xl"
              onClick={onClose}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="quick-edit-form"
              disabled={saveDisabled}
              title={saveTitle}
              className="h-11 flex-[2] gap-2 rounded-xl"
            >
              {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Simpan
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
