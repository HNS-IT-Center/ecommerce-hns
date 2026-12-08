"use client"

import * as React from "react"
import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  Plus,
  Loader2,
  QrCode,
  Download,
  Sparkles,
  PackageSearch,
  Wallet,
  Layers,
  Lock,
  FolderTree,
  Images,
  CheckCircle2,
  XCircle,
  Tag,
  TriangleAlert,
  ExternalLink,
  Save,
  Package,
  Globe,
} from "lucide-react"
import { productFormSchema, type ProductFormValues } from "@/lib/validators/product"
import type { ProductCategory, ProductAttributeTaxonomy, SkuConflict } from "@/types/woocommerce"
import type { Brand } from "@/lib/api/woocommerce/brands"
import { UnsavedChangesGuard } from "@/components/admin/unsaved-changes-guard"
import { StickyTopBar } from "@/components/admin/sticky-top-bar"
import { QRCodeCanvas } from "qrcode.react"
import { CategoryPicker } from "./category-picker"
import { AttributeRow } from "./attribute-row"
import { ImageUploader, type ProductImageItem } from "./image-uploader"
import { VideoUploader } from "./video-uploader"
import { RichTextEditor } from "@/components/admin/rich-text-editor"
import { VariationEditor } from "./variation-editor"
import { listHref } from "./list-url"
import { AccurateCodeField } from "./accurate-code-field"
import { tautkanKodeAccurateAction } from "./actions"
import { umumkanTautanOtomatis } from "./umumkan-tautan-otomatis"
import { PindahSkuButton, bacaBentrokSku } from "./pindah-sku"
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
import type { HasilTautDariSku } from "@/lib/api/accurate/price-table"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Button } from "@/components/ui/button"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { RupiahInput } from "@/components/ui/rupiah-input"
import { Combobox } from "@/components/ui/combobox"
import { useToastManager } from "@/components/ui/toast"
import { requestAi } from "@/lib/utils/ai-request"
import { compressImage } from "@/lib/utils/image-compression"
import { readJsonResponse } from "@/lib/utils/read-json-response"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { cn, formatRupiah } from "@/lib/utils"

type ProdukFormProps = {
  categories: ProductCategory[]
  attributeOptions: ProductAttributeTaxonomy[]
  brands: Brand[]
  productId?: number
  /**
   * Kode Accurate tersimpan (`products.accurate_code`). Sengaja prop sendiri,
   * bukan bagian `defaultValues`: ia tidak ikut payload produk saat menyimpan
   * dan punya jalur tulisnya sendiri — lihat `AccurateCodeField`.
   */
  accurateCode?: string | null
  defaultValues?: Partial<ProductFormValues>
  defaultImages?: ProductImageItem[]
  /**
   * Query daftar `/admin/produk` asal (saringan, urutan, halaman). Setelah
   * MENYUNTING, staff dikembalikan ke daftar yang sama. Produk BARU sengaja
   * tidak memakainya — lihat `onSubmit`.
   */
  returnQuery?: string
}

const STATUS_OPTIONS = [
  { value: "publish", label: "Publish", hint: "Langsung tayang di toko", activeClass: "text-success" },
  { value: "draft", label: "Draft", hint: "Disimpan, belum tayang", activeClass: "text-muted-foreground" },
  { value: "private", label: "Private", hint: "Tayang, tapi tersembunyi", activeClass: "text-info" },
] as const satisfies readonly (SegmentOption<ProductFormValues["status"]> & { hint: string })[]

const STOCK_OPTIONS = [
  { value: "instock", label: "Tersedia", icon: CheckCircle2, activeClass: "text-success" },
  { value: "outofstock", label: "Stok Habis", icon: XCircle, activeClass: "text-destructive" },
] as const satisfies readonly SegmentOption<ProductFormValues["stockStatus"]>[]

/** Oranye khas Groq — kedua aksi AI di form ini memang ditenagai Groq. */
const AI_BUTTON_CLASS =
  "gap-1.5 bg-[#F55036]/10 text-[#F55036] hover:bg-[#F55036]/20 dark:bg-[#F55036]/15 dark:text-[#FF8A6B] dark:hover:bg-[#F55036]/25"

export function ProdukForm({
  categories,
  attributeOptions,
  brands,
  productId,
  accurateCode = null,
  defaultValues,
  defaultImages,
  returnQuery = "",
}: ProdukFormProps) {
  const router = useRouter()
  const toastManager = useToastManager()
  const isEdit = Boolean(productId)
  const [images, setImages] = useState<ProductImageItem[]>(defaultImages ?? [])
  const [isFormatting, setIsFormatting] = useState(false)
  const [isGeneratingShort, setIsGeneratingShort] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  /** Terisi saat simpan ditolak karena SKU-nya dipegang produk lain. */
  const [tawaranPindahSku, setTawaranPindahSku] = useState<{
    bentrok: SkuConflict[]
    kirimUlang: () => Promise<void>
  } | null>(null)
  /**
   * Kode Accurate untuk produk BARU, ditahan sampai produknya tersimpan.
   *
   * Hanya terisi lewat `AccurateCodeField` mode "tunda", dan hanya kalau
   * pemeriksaannya lolos — kode yang ditolak dikembalikan sebagai null, supaya
   * yang tidak sah tidak ikut terbawa ke penautan setelah produk dibuat.
   */
  const [kodeAccurate, setKodeAccurate] = useState<string | null>(accurateCode)
  /**
   * Galat pemeriksaan kode Accurate yang belum dibereskan, untuk produk BARU.
   *
   * Dibawa sampai ke dialog konfirmasi. Tanpa ini, staff yang kodenya ditolak
   * bisa menekan "Buat Produk" dan mendapat produk tanpa tautan — merasa sudah
   * mengisi kode, tanpa satu pun hal yang membantahnya.
   */
  const [galatKodeAccurate, setGalatKodeAccurate] = useState<string | null>(null)
  /**
   * Kode Accurate yang SAH saat ini (tersimpan, atau lolos pemeriksaan untuk
   * produk baru) — dilaporkan `AccurateCodeField` lewat `onKodeSah`.
   */
  const [kodeSah, setKodeSah] = useState<string | null>(accurateCode)
  /**
   * "SKU sama dengan Kode Accurate" (27 Oktober 2026). Diukur pada data: 94%
   * produk tertaut ber-SKU persis kodenya, jadi bawaannya mengikuti — kecuali
   * produk yang SKU-nya sudah berisi nilai lain (kode pabrikan, kode gabungan
   * "a / b"). Nilai itu bisa sudah tercetak di stiker barcode, jadi tidak
   * pernah ditimpa diam-diam: centangnya mulai kosong, staff yang memutuskan.
   */
  const [skuIkutKode, setSkuIkutKode] = useState(() => {
    const skuAwal = (defaultValues?.sku ?? "").trim()
    return skuAwal === "" || skuAwal.toUpperCase() === (accurateCode ?? "").trim().toUpperCase()
  })
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [pendingValues, setPendingValues] = useState<ProductFormValues | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<string | null>(null)
  const [aiWaitSeconds, setAiWaitSeconds] = useState(0)

  const {
    register,
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isDirty },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    // Kolom bermasalah ditunjukkan `announceInvalidProductFields` — fokus
    // bawaan hanya kenal kolom ber-ref dan akan menggulir ke tempat lain.
    shouldFocusError: false,
    defaultValues: {
      name: "",
      sku: "",
      type: "simple",
      description: "",
      shortDescription: "",
      regularPrice: "",
      salePrice: "",
      salePriceDateEnd: "",
      variationAttributes: [],
      variations: [],
      manageStock: false,
      stockStatus: "instock",
      stockQuantity: undefined,
      status: "publish",
      categoryIds: [],
      attributes: [],
      imageIds: defaultImages?.map((img) => img.id) ?? [],
      videoUrl: "",
      brand: "",
      ...defaultValues,
    },
  })

  const { fields, append, remove } = useFieldArray({ control, name: "attributes" })
  const selectedCategoryIds = watch("categoryIds")
  const productType = watch("type")
  const variationAttributes = watch("variationAttributes") ?? []
  const variations = watch("variations") ?? []
  const variationValueOrder = watch("variationValueOrder")
  const isVariableProduct = productType === "variable"
  // Galat kode Accurate produk baru hanya relevan selama kolomnya tampil —
  // induk bervarian tidak punya kolom itu (kodenya lewat SKU varian).
  const galatKodeTampil = !isEdit && !isVariableProduct ? galatKodeAccurate : null
  // SKU mengikuti kode sah selama dicentang. Induk bervarian dikecualikan:
  // SKU-nya per varian, dan kode yang terlanjur menempel di induk harus
  // dilepas, bukan disalin ke mana-mana.
  const skuDiikutkan = !isVariableProduct && skuIkutKode && kodeSah !== null
  useEffect(() => {
    if (skuDiikutkan && kodeSah) setValue("sku", kodeSah, { shouldDirty: true, shouldValidate: true })
  }, [skuDiikutkan, kodeSah, setValue])
  const existingVariationCount = defaultValues?.variations?.length ?? 0
  const hasExistingVariations = existingVariationCount > 0
  /**
   * Produk bervariasi yang sedang diubah jadi produk biasa. Variannya hanya
   * terhapus saat disimpan, dan dialog konfirmasi menyebutnya lebih dulu —
   * berganti pilihan tipe lalu kembali lagi tidak menyentuh apa pun.
   */
  const isRemovingVariations =
    isEdit && defaultValues?.type === "variable" && hasExistingVariations && productType === "simple"

  /**
   * Pesan galat per baris varian, dikunci indeksnya.
   *
   * `errors.variations` dari react-hook-form adalah array JARANG (sparse):
   * indeks yang barisnya tidak bermasalah berisi lubang, dan `Array.prototype.map`
   * mempertahankan lubang itu apa adanya. Melewatkannya langsung ke
   * `Object.fromEntries` melempar "Iterator value undefined is not an entry
   * object" — persis yang terjadi saat admin menambah baris varian baru, karena
   * baris kosong itu membuat sebagian indeks bermasalah dan sebagian tidak.
   *
   * Karena itu dirakit dengan perulangan biasa yang melewati entri kosong,
   * bukan `map` + `fromEntries`.
   */
  const variationRowErrors = React.useMemo(() => {
    const rows = errors.variations
    if (!Array.isArray(rows)) return {}

    const result: Record<number, string | undefined> = {}
    rows.forEach((rowError, index) => {
      if (!rowError) return
      const message =
        rowError.message ??
        rowError.regularPrice?.message ??
        rowError.attributes?.message
      if (message) result[index] = message
    })
    return result
  }, [errors.variations])

  // Saran untuk baris Spesifikasi, tanpa atribut yang sedang dipakai sebagai
  // pembeda varian — perannya per produk, jadi penyaringan ini juga per produk
  // dan tidak mengubah master atribut.
  const selectableAttributeOptions = React.useMemo(() => {
    if (!isVariableProduct || variationAttributes.length === 0) return attributeOptions
    const taken = new Set(variationAttributes.map((name) => name.trim().toLowerCase()))
    return attributeOptions.filter((attr) => !taken.has(attr.name.trim().toLowerCase()))
  }, [isVariableProduct, variationAttributes, attributeOptions])
  const description = watch("description") ?? ""
  const regularPrice = watch("regularPrice") ?? ""
  const salePrice = watch("salePrice") ?? ""
  const stockStatus = watch("stockStatus")
  const stockQuantity = watch("stockQuantity")
  const videoUrl = watch("videoUrl") ?? ""
  const status = watch("status")
  const brand = watch("brand") ?? ""

  const brandOptions = brands.map((b) => ({ id: b.id, label: b.name }))

  function syncImages(next: ProductImageItem[]) {
    setImages(next)
    // `shouldDirty` diperlukan: tanpa itu `setValue` mengubah nilainya tanpa
    // menandai formulir berubah, sehingga menambah/mengurutkan gambar lalu
    // berpindah halaman tidak memicu peringatan apa pun.
    setValue(
      "imageIds",
      next.map((img) => img.id),
      { shouldDirty: true }
    )
  }

  /**
   * Unggah gambar yang masih ditahan di browser, lalu kembalikan URL final
   * dalam urutan yang sama persis dengan yang terlihat di galeri — urutan itu
   * yang menentukan gambar utama di sisi pembeli.
   */
  /**
   * Unggah gambar varian yang masih ditahan di klien.
   *
   * Mengembalikan URL per indeks varian; indeks yang gambarnya tidak diganti
   * bernilai `undefined` sehingga pemanggil bisa mempertahankan URL lama.
   *
   * Dijalankan bersama unggahan galeri utama saat Simpan ditekan — bukan saat
   * berkas dipilih — supaya membatalkan form tidak meninggalkan berkas yatim
   * di R2.
   */
  async function uploadPendingVariationImages(
    variations: ProductFormValues["variations"],
  ): Promise<(string | undefined)[]> {
    const pending = variations.filter((v) => v.imageFile).length
    if (pending === 0) return variations.map(() => undefined)

    const urls: (string | undefined)[] = []
    let uploaded = 0

    for (const variation of variations) {
      if (!variation.imageFile) {
        urls.push(undefined)
        continue
      }

      uploaded += 1
      setUploadProgress(`Mengunggah gambar varian ${uploaded} dari ${pending}…`)

      // Dikompres di sini, sama seperti galeri utama yang mengompres saat
      // berkas dipilih. Dulu foto varian terkirim mentah — foto HP 5-8 MB
      // ditolak proxy Hostinger dengan halaman HTML 413 sebelum sampai ke
      // Next. Dikerjakan saat simpan, bukan di `pickImage`, karena editor
      // varian menulis state dari closure render: menunggu kompresi di sana
      // bisa menimpa isian lain yang diubah admin selama menunggu.
      const { file, previewUrl } = await compressImage(variation.imageFile)
      URL.revokeObjectURL(previewUrl)

      const formData = new FormData()
      formData.append("file", file)
      const res = await fetch("/api/admin/media", { method: "POST", body: formData })
      const data = await readJsonResponse<{ source_url: string }>(res, "Upload gambar varian gagal")
      urls.push(data.source_url)
    }

    setUploadProgress(null)
    return urls
  }

  async function uploadPendingImages(): Promise<string[]> {
    const urls: string[] = []
    let uploaded = 0
    const pendingTotal = images.filter((img) => img.file).length

    for (const image of images) {
      if (!image.file) {
        if (image.uploadedUrl) urls.push(image.uploadedUrl)
        continue
      }

      uploaded += 1
      setUploadProgress(`Mengunggah gambar ${uploaded} dari ${pendingTotal}…`)

      const formData = new FormData()
      formData.append("file", image.file)
      const res = await fetch("/api/admin/media", { method: "POST", body: formData })
      const data = await readJsonResponse<{ source_url: string }>(res, "Upload gambar gagal")
      urls.push(data.source_url)
    }

    setUploadProgress(null)
    return urls
  }

  const formRef = React.useRef<HTMLFormElement>(null)

  function onValidated(values: ProductFormValues) {
    setSubmitError(null)
    setPendingValues(values)
    setConfirmOpen(true)
  }

  async function saveProduct() {
    if (!pendingValues) return
    const values = pendingValues

    setConfirmOpen(false)
    setIsSaving(true)
    setSubmitError(null)
    setTawaranPindahSku(null)

    // Disimpan di luar `try` supaya tawaran "Pindahkan SKU" bisa mengirim ulang
    // muatan yang SAMA — tanpa mengunggah gambar sekali lagi.
    let payload: Record<string, unknown> | null = null

    try {
      const imageUrls = await uploadPendingImages()
      const variationImageUrls = await uploadPendingVariationImages(values.variations)

      payload = {
        name: values.name,
        // Dulu dipatok "simple". Saat admin menyimpan produk bervariasi, tipenya
        // ikut turun jadi simple dan seluruh varian kehilangan induk — data
        // rusak diam-diam tanpa pesan error. Sekarang tipenya ikut pilihan form.
        type: values.type,
        status: values.status,
        // Selalu dikirim, termasuk untuk produk bervariasi yang kolomnya tidak
        // ditampilkan: nilainya datang dari defaultValues, jadi mengirimkannya
        // kembali apa adanya membuat SKU induk yang sudah tersimpan tidak
        // terhapus hanya karena kolomnya tidak tampil.
        sku: values.sku ?? "",
        description: values.description || "",
        short_description: values.shortDescription || "",
        regular_price: values.regularPrice,
        sale_price: values.salePrice || "",
        // Tanggal dari <input type="date"> tidak berzona waktu. Diakhiri pada
        // penghujung hari yang dipilih supaya obral masih berlaku sepanjang
        // tanggal itu, bukan berhenti pada dini hari.
        date_on_sale_to_gmt:
          values.salePrice && values.salePriceDateEnd
            ? new Date(`${values.salePriceDateEnd}T23:59:59`).toISOString()
            : "",
        manage_stock: values.stockStatus === "instock" && values.stockQuantity !== undefined,
        stock_status: values.stockStatus,
        // `null`, bukan 0, saat jumlah tidak diisi.
        //
        // "Tersedia" tanpa angka berarti stok TIDAK dilacak per jumlah — barang
        // ada, jumlahnya saja yang tidak dihitung. Mengirim 0 membuat server
        // membacanya sebagai "stok nol" lalu menurunkan statusnya jadi habis,
        // sehingga produk yang baru saja ditandai tersedia langsung tampil
        // "Stok Habis" di toko.
        stock_quantity: values.stockStatus === "instock" ? values.stockQuantity ?? null : null,
        categories: values.categoryIds.map((id) => ({ id })),
        // Baris tanpa nilai disaring: admin bisa saja mengetik nama atribut
        // lalu berpindah tanpa mengisinya, dan atribut kosong tidak punya arti
        // di halaman produk.
        attributes: values.attributes
          .filter((attr) => attr.name.trim() && attr.values.length > 0)
          .map((attr) => ({
            name: attr.name,
            options: attr.values,
            visible: true,
          })),
        // Dikirim hanya untuk produk bervariasi. Pada produk simple, field ini
        // sengaja dibiarkan undefined supaya server tidak menyentuh varian sama
        // sekali — mengirim array kosong justru berarti "hapus semua varian".
        ...(values.type === "variable" && {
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
            // URL hasil unggahan menang atas URL lama: kalau admin mengganti
            // gambar varian, berkas baru itulah yang dipakai.
            image_url: variationImageUrls[index] ?? variation.imageUrl ?? null,
          })),
        }),
        // Persetujuan yang sudah dilihat staff di dialog konfirmasi. Tanpanya
        // server menolak perubahan tipe selama varian lama masih ada.
        ...(isRemovingVariations && { remove_variations: true }),
        images: imageUrls.map((url) => ({ url })),
        video_url: values.videoUrl || null,
        brand: values.brand || null,
      }

      await kirimProduk(payload, values)
    } catch (error) {
      gagalSimpan(error, payload, values)
    }
  }

  /**
   * Galat simpan. Kalau penyebabnya SKU yang dipegang produk lain, tawarkan
   * memindahkannya: muatan yang sama dikirim ulang dengan `ambil_alih_sku`.
   */
  function gagalSimpan(
    error: unknown,
    payload: Record<string, unknown> | null,
    values: ProductFormValues,
  ) {
    setUploadProgress(null)
    setIsSaving(false)
    setSubmitError(error instanceof Error ? error.message : "Gagal menyimpan produk")

    const bentrok = bacaBentrokSku(error)
    if (!payload || bentrok.length === 0) return
    const muatan = payload
    setTawaranPindahSku({
      bentrok,
      kirimUlang: async () => {
        setIsSaving(true)
        setSubmitError(null)
        setTawaranPindahSku(null)
        try {
          await kirimProduk({ ...muatan, ambil_alih_sku: true }, values)
        } catch (errorUlang) {
          gagalSimpan(errorUlang, muatan, values)
        }
      },
    })
  }

  async function kirimProduk(payload: Record<string, unknown>, values: ProductFormValues) {
    const res = await fetch("/api/admin/products", {
      method: isEdit ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isEdit ? { id: productId, ...payload } : payload),
    })
    const data = await readJsonResponse<{ id?: number; tautanOtomatis?: HasilTautDariSku }>(
      res,
      "Gagal menyimpan produk",
    )

    // Edit kembali ke daftar asal, dengan saringannya. Produk baru ke daftar
    // polos: urutan bawaan "terbaru di atas" menjamin ia ada di baris
    // pertama, sedangkan daftar asal bisa saja halaman 3 atau urut A–Z dan
    // produk barunya tidak kelihatan di sana.
    const savedId = isEdit ? productId : data.id

    // Kode yang sempat diketik sebelum tipe produk diganti jadi bervarian
    // tidak dipakai: induk bervarian tidak ditautkan (`tautkanKode` menolak),
    // kodenya masuk lewat SKU varian.
    const kodeProdukBaru = !isEdit && values.type !== "variable" ? kodeAccurate : null

    // Produk baru yang kolom Kode Accurate-nya diisi ditautkan di bawah ini
    // dengan kode ITU — kalau berbeda dari SKU-nya, pengumuman "tertaut dari
    // SKU" untuk produk itu sudah tidak benar lagi.
    umumkanTautanOtomatis(
      toastManager,
      data.tautanOtomatis,
      kodeProdukBaru ? savedId : undefined,
    )

    /**
     * Penautan Accurate untuk produk BARU dikerjakan di sini, sesudah
     * produknya ada — `tautkanKode` mencocokkan `WHERE woo_id`, jadi tidak
     * mungkin lebih awal. Produk yang disunting tidak lewat sini: kolomnya
     * menyimpan sendiri saat ditinggalkan.
     *
     * Kalau penautannya gagal, produknya TETAP jadi — mengulang simpan hanya
     * akan membuat produk kedua. Yang berubah cuma tujuannya: staff dibawa ke
     * halaman edit produk itu, bukan ke daftar, karena di sanalah kolom Kode
     * Accurate bisa langsung diisi ulang. Toast di project ini hilang sendiri
     * setelah beberapa detik, jadi ia dipakai untuk MENJELASKAN, bukan sebagai
     * satu-satunya jejak pekerjaan yang belum selesai.
     *
     * Menelannya diam-diam akan meninggalkan produk yang dikira tertaut
     * padahal tidak — dan itu baru ketahuan jauh kemudian, saat harganya tidak
     * pernah cocok dengan kasir.
     */
    if (kodeProdukBaru && savedId) {
      const hasilTaut = await tautkanKodeAccurateAction({ wooId: savedId, kode: kodeProdukBaru })
      if (hasilTaut.error) {
        toastManager.add({
          title: "Produk dibuat, tapi kode Accurate belum tertaut",
          description: `${hasilTaut.error} Isi ulang kolom Kode Accurate di halaman ini.`,
          data: { variant: "danger" },
        })
        router.push(`/admin/produk/${savedId}`)
        router.refresh()
        return
      }
    }

    router.push(listHref(isEdit ? returnQuery : "", savedId))
    router.refresh()
  }

  async function handleFormatSpecs() {
    if (!description.trim()) {
      setSubmitError("Silakan tulis spesifikasi terlebih dahulu sebelum merapikan dengan AI.")
      return
    }

    setIsFormatting(true)
    setSubmitError(null)
    try {
      const data = await requestAi<{ html: string; count: number }>(
        "/api/admin/format-specs",
        { text: description },
        { onWaiting: setAiWaitSeconds }
      )
      setValue("description", data.html, { shouldDirty: true, shouldValidate: true })
      toastManager.add({
        title: "Spesifikasi berhasil dirapikan",
        description: `${data.count} baris spesifikasi berhasil disusun.`,
        data: { variant: "success" },
      })
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Gagal merapikan spesifikasi")
    } finally {
      setAiWaitSeconds(0)
      setIsFormatting(false)
    }
  }

  async function handleGenerateShortDescription() {
    if (!description.trim()) {
      setSubmitError("Isi Deskripsi Lengkap (Spesifikasi) dulu — AI memakainya sebagai referensi.")
      return
    }

    setIsGeneratingShort(true)
    setSubmitError(null)
    try {
      const data = await requestAi<{ text: string }>(
        "/api/admin/generate-short-description",
        { description },
        { onWaiting: setAiWaitSeconds }
      )
      setValue("shortDescription", data.text, { shouldDirty: true, shouldValidate: true })
      toastManager.add({
        title: "Deskripsi singkat berhasil dibuat",
        description: "Diringkas dari Deskripsi Lengkap (Spesifikasi).",
        data: { variant: "success" },
      })
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Gagal membuat deskripsi singkat")
    } finally {
      setAiWaitSeconds(0)
      setIsGeneratingShort(false)
    }
  }

  function downloadQRCode() {
    const canvas = document.getElementById("product-qr-code") as HTMLCanvasElement
    if (!canvas) return
    const pngUrl = canvas.toDataURL("image/png")
    const downloadLink = document.createElement("a")
    downloadLink.href = pngUrl
    downloadLink.download = `qr-produk-${productId}.png`
    document.body.appendChild(downloadLink)
    downloadLink.click()
    document.body.removeChild(downloadLink)
  }

  // Origin yang sedang dibuka lebih dulu, baru env sebagai cadangan saat SSR:
  // urutan sebaliknya membuat QR di panel production ikut menunjuk localhost
  // kalau NEXT_PUBLIC_SITE_URL belum disesuaikan per-lingkungan.
  const siteUrl =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_SITE_URL || ""
  const qrLink = `${siteUrl}/p/${productId}`

  const statusOption = STATUS_OPTIONS.find((opt) => opt.value === status)
  const sectionLinks = [
    { id: "seksi-info", label: "Informasi" },
    { id: "seksi-media", label: "Gambar & Video" },
    { id: "seksi-harga", label: isVariableProduct ? "Harga & Varian" : "Harga & Stok" },
    { id: "seksi-spek", label: "Spesifikasi" },
    { id: "seksi-publikasi", label: "Publikasi" },
    { id: "seksi-kategori", label: "Kategori & Brand" },
  ]

  /** Tombol, bukan tautan `#id`: tidak mengubah URL, dan pasti tidak
   *  disentuh penjaga perubahan-belum-disimpan. */
  function jumpTo(id: string) {
    const target = document.getElementById(id)
    if (!target) return
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" })
  }

  const saveLabel = isEdit ? "Simpan Perubahan" : "Buat Produk"

  return (
    <UnsavedChangesGuard isDirty={isDirty && !isSaving}>
      <form
        ref={formRef}
        onSubmit={handleSubmit(onValidated, (formErrors) =>
          announceInvalidProductFields(formErrors, formRef.current, toastManager),
        )}
        // Ruang untuk bilah simpan yang menempel di dasar layar ponsel.
        className="space-y-5 pb-28 md:pb-0"
      >
        {/* Bilah aksi di atas & lengket (desktop): formulir ini panjang, dan
            tombol simpan di dasar halaman berarti harus menggulir jauh ke bawah
            setiap kali ingin menyimpan. Di ponsel perannya diambil bilah bawah.
            `StickyTopBar`, bukan `sticky` CSS — yang terakhir tidak pernah
            menempel di panel admin (alasannya di komponen itu). */}
        <StickyTopBar
          className="rounded-2xl border border-border/70 bg-background/90 px-3 py-2.5 shadow-sm backdrop-blur-md md:px-4"
          stuckClassName="rounded-t-none border-t-0 shadow-lg"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
                  isDirty
                    ? "bg-warning/15 text-warning"
                    : "bg-muted text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    isDirty ? "bg-warning" : "bg-muted-foreground/60",
                  )}
                />
                {isDirty ? "Ada perubahan belum disimpan" : "Belum ada perubahan"}
              </span>
              {uploadProgress && (
                <span className="truncate text-xs text-muted-foreground">{uploadProgress}</span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {isEdit && productId && (
                // Tab baru: penjaga perubahan-belum-disimpan sengaja tidak
                // mencegat `_blank`, dan isian di tab ini tetap utuh.
                <a
                  href={`/p/${productId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Lihat di toko</span>
                </a>
              )}
              <Button
                type="submit"
                disabled={isSaving}
                className="hidden h-9 gap-2 rounded-xl px-4 md:inline-flex"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {saveLabel}
              </Button>
            </div>
          </div>
          <InvalidFieldsBanner errors={errors} root={formRef} className="mt-2.5 hidden md:flex" />
        </StickyTopBar>

        {/* Lompat ke bagian — di ponsel bergeser menyamping. */}
        <nav
          aria-label="Bagian formulir"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0"
        >
          {sectionLinks.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => jumpTo(link.id)}
              className="shrink-0 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-sm transition-colors hover:border-primary/40 hover:text-primary"
            >
              {link.label}
            </button>
          ))}
        </nav>

        {aiWaitSeconds > 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-xs text-warning">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            Kuota AI per menit sedang penuh — mencoba lagi otomatis dalam {aiWaitSeconds} detik…
          </div>
        )}

        {submitError && (
          <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              {submitError}
              {tawaranPindahSku && (
                <PindahSkuButton
                  bentrok={tawaranPindahSku.bentrok}
                  onPindahkan={tawaranPindahSku.kirimUlang}
                  disabled={isSaving}
                />
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* Kolom utama — isi produk */}
          <div className="min-w-0 space-y-5">
            <FormSection
              id="seksi-info"
              icon={PackageSearch}
              title="Informasi Dasar"
              description="Nama, kode, dan deskripsi yang tampil di toko"
              accent="bg-primary/10 text-primary"
              contentClassName="space-y-5"
            >
              <div data-field="name">
                <Label htmlFor="name" className="mb-1.5">
                  Nama Produk
                </Label>
                {/* Textarea 2 baris, bukan input 1 baris: nama produk IT panjang
                    ("LAPTOP ASUS ROG STRIX G16 i9-13980HX RTX4070 …") dan kalau
                    hanya satu baris, ujungnya tidak pernah terlihat saat diperiksa. */}
                <textarea
                  id="name"
                  rows={2}
                  {...register("name", {
                    setValueAs: (v: unknown) => String(v ?? "").replace(/\s*\n+\s*/g, " ").trim(),
                  })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault()
                  }}
                  className={cn(TEXTAREA_CLASS, "resize-none font-medium")}
                />
                {errors.name && <p className={ERROR_CLASS}>{errors.name.message}</p>}
              </div>

              <div className="grid grid-cols-1 gap-4 rounded-xl bg-muted/30 p-3 sm:p-4">
                {/* Kode Accurate untuk produk biasa. Induk bervarian hanya
                    mendapat keterangan — kodenya masuk lewat SKU varian (lihat
                    `indukBervarian`). Sama seperti di Quick Edit, isian ini di
                    luar react-hook-form: yang tersimpan bukan bagian dari
                    produk melainkan tautannya, dan ia menempuh pemeriksaan
                    sendiri. Ditaruh DI ATAS SKU sejak 27 Oktober 2026 karena
                    SKU kini mengikutinya. */}
                <AccurateCodeField
                  indukBervarian={isVariableProduct}
                  onKodeSah={setKodeSah}
                  {...(isEdit && productId
                    ? { mode: "simpan" as const, wooId: productId, kode: accurateCode }
                    : {
                        mode: "tunda" as const,
                        kode: accurateCode,
                        onUbah: setKodeAccurate,
                        onGalat: setGalatKodeAccurate,
                      })}
                  id="accurate-code"
                />

                {/* SKU induk hanya ditawarkan untuk produk simple. Pada produk
                    bervariasi, yang benar-benar dijual adalah variannya dan
                    SKU-nya diisi per baris di tabel varian di bawah — kolom di
                    sini cuma akan jadi kode tambahan yang tidak menunjuk barang
                    mana pun. Nilai yang sudah tersimpan tetap ikut terkirim
                    saat menyimpan, jadi mengubah tipe produk tidak
                    menghapusnya. */}
                {isVariableProduct ? (
                  <div className="rounded-xl border border-dashed border-input bg-background/60 px-3 py-2.5 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">SKU</span> diisi per varian —
                    lihat kolom SKU di daftar varian di bawah.
                  </div>
                ) : (
                  <div data-field="sku" className="space-y-2">
                    {kodeSah !== null && (
                      <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                        <Checkbox
                          className="mt-0.5"
                          checked={skuIkutKode}
                          onCheckedChange={(dicentang) => setSkuIkutKode(dicentang === true)}
                        />
                        <span>
                          <span className="font-medium text-foreground">SKU sama dengan Kode Accurate</span>
                          <span className="block text-xs text-muted-foreground">
                            Hilangkan centang kalau SKU-nya berbeda, mis. kode pabrikan.
                          </span>
                        </span>
                      </label>
                    )}
                    {skuDiikutkan ? (
                      <div className="pl-6.5 text-xs text-muted-foreground">
                        SKU: <span className="font-mono text-foreground">{kodeSah}</span> (ikut
                        otomatis{isEdit ? ", tersimpan saat klik Simpan" : ""})
                        {errors.sku && <p className={ERROR_CLASS}>{errors.sku.message}</p>}
                      </div>
                    ) : (
                      <div>
                        <Label htmlFor="sku" className="mb-1.5">
                          SKU <span className="font-normal text-muted-foreground">(opsional)</span>
                        </Label>
                        <Input
                          id="sku"
                          className={cn(FIELD_CLASS, "bg-background font-mono")}
                          placeholder="Kosongkan kalau produk ini belum punya SKU"
                          {...register("sku")}
                        />
                        {errors.sku && <p className={ERROR_CLASS}>{errors.sku.message}</p>}
                        <p className={HINT_CLASS}>
                          Dipakai pemindai barcode dan tautan varian <code>?sku=</code>. Harus unik —
                          tidak boleh sama dengan SKU produk atau varian lain.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <Label htmlFor="shortDescription">Deskripsi Singkat</Label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleGenerateShortDescription}
                    disabled={isGeneratingShort}
                    className={cn(AI_BUTTON_CLASS, "rounded-lg")}
                  >
                    {isGeneratingShort ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Buat dengan AI
                  </Button>
                </div>
                <textarea
                  id="shortDescription"
                  {...register("shortDescription")}
                  rows={5}
                  className={TEXTAREA_CLASS}
                />
                <p className={HINT_CLASS}>
                  Tombol AI meringkas dari Deskripsi Lengkap (Spesifikasi) di bawah.
                </p>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <Label htmlFor="description">Deskripsi Lengkap (Spesifikasi)</Label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleFormatSpecs}
                    disabled={isFormatting}
                    className={cn(AI_BUTTON_CLASS, "rounded-lg")}
                  >
                    {isFormatting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Rapikan dengan AI
                  </Button>
                </div>
                <RichTextEditor
                  value={description}
                  onChange={(html) => setValue("description", html, { shouldDirty: true })}
                  placeholder="Tulis atau tempel spesifikasi produk di sini…"
                  emptyPreviewHtml="<p>Belum ada spesifikasi.</p>"
                />
              </div>
            </FormSection>

            <FormSection
              id="seksi-media"
              icon={Images}
              title="Gambar & Video"
              description="Gambar pertama jadi gambar utama — seret untuk mengubah urutan"
              accent="bg-sale-red/10 text-sale-red"
              contentClassName="space-y-5"
            >
              <ImageUploader images={images} onChange={syncImages} />
              <div className="border-t border-border/70 pt-5">
                <Label className="mb-1.5">Video Produk (opsional)</Label>
                <VideoUploader
                  value={videoUrl}
                  onChange={(url) => setValue("videoUrl", url, { shouldDirty: true })}
                />
              </div>
            </FormSection>

            <FormSection
              id="seksi-harga"
              icon={Wallet}
              title="Harga & Stok"
              description={
                isVariableProduct
                  ? "Harga & stok diatur per varian"
                  : "Harga yang tampil ke pelanggan"
              }
              accent="bg-success/10 text-success"
              contentClassName="space-y-5"
            >
              <div>
                <Label className="mb-2">Tipe Produk</Label>
                <RadioGroup
                  value={productType}
                  onValueChange={(val) =>
                    setValue("type", val as ProductFormValues["type"], {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3"
                >
                  {[
                    {
                      value: "simple",
                      label: "Produk Biasa",
                      hint: "Satu harga, satu stok",
                      icon: Package,
                    },
                    {
                      value: "variable",
                      label: "Produk Bervariasi",
                      hint: "Punya pilihan (warna/ukuran) dengan harga & stok sendiri",
                      icon: Layers,
                    },
                  ].map((option) => {
                    const OptionIcon = option.icon
                    const active = productType === option.value
                    return (
                      <label
                        key={option.value}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-all",
                          active
                            ? "border-primary bg-primary/5 ring-3 ring-primary/10"
                            : "border-input hover:border-primary/40 hover:bg-muted/30",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                            active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                          )}
                        >
                          <OptionIcon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">{option.label}</span>
                          <span className="block text-xs text-muted-foreground">{option.hint}</span>
                        </span>
                        <RadioGroupItem value={option.value} className="mt-0.5" />
                      </label>
                    )
                  })}
                </RadioGroup>
                {isVariableProduct && hasExistingVariations && (
                  <p className={HINT_CLASS}>
                    Produk ini punya {existingVariationCount} varian. Kalau diubah jadi Produk Biasa,
                    semua varian akan dihapus saat disimpan.
                  </p>
                )}
                {isRemovingVariations && (
                  <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                    <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" />
                    {existingVariationCount} varian akan dihapus permanen saat disimpan. Isi harga
                    dan stok produk di bawah — itulah yang dipakai setelah varian hilang.
                  </p>
                )}
              </div>

              {isVariableProduct && (
                <VariationEditor
                  attributes={variationAttributes}
                  onAttributesChange={(next) =>
                    setValue("variationAttributes", next, { shouldDirty: true, shouldValidate: true })
                  }
                  variations={variations}
                  onVariationsChange={(next) =>
                    setValue("variations", next, { shouldDirty: true, shouldValidate: true })
                  }
                  valueOrder={variationValueOrder}
                  onValueOrderChange={(next) =>
                    setValue("variationValueOrder", next, { shouldDirty: true })
                  }
                  attributeOptions={attributeOptions}
                  // Hanya gambar yang sudah punya URL: berkas yang masih
                  // menunggu diunggah belum bisa dirujuk varian.
                  galleryImages={images
                    .filter((img) => img.uploadedUrl)
                    .map((img) => ({ id: img.id, url: img.uploadedUrl! }))}
                  attributesError={errors.variationAttributes?.message}
                  variationsError={
                    Array.isArray(errors.variations)
                      ? undefined
                      : errors.variations?.message
                  }
                  errors={variationRowErrors}
                />
              )}

              <div
                className={cn(
                  "grid grid-cols-1 gap-4 sm:grid-cols-2",
                  // Produk bervariasi tidak punya harga sendiri — harganya nempel
                  // di tiap varian, dan halaman produk menampilkan "mulai dari"
                  // varian termurah.
                  isVariableProduct && "hidden",
                )}
              >
                <div data-field="regularPrice">
                  <Label htmlFor="regularPrice" className="mb-1.5">
                    Harga Normal
                  </Label>
                  <RupiahInput
                    id="regularPrice"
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
                  <Label htmlFor="salePrice" className="mb-1.5">
                    Harga Obral <span className="font-normal text-muted-foreground">(opsional)</span>
                  </Label>
                  <RupiahInput
                    id="salePrice"
                    className={cn(FIELD_CLASS, "font-semibold text-sale-red")}
                    value={salePrice}
                    onValueChange={(v) => setValue("salePrice", v, { shouldDirty: true })}
                  />
                </div>
              </div>

              {/* Selalu terlihat, tidak lagi muncul-hilang mengikuti Harga
                  Obral: kolom yang menampakkan diri sendiri membuat orang
                  mengira fiturnya tidak ada. Dinonaktifkan saja saat belum
                  relevan, lengkap dengan alasannya. */}
              <div>
                <Label htmlFor="salePriceDateEnd" className="mb-1.5">
                  Obral Berlaku Sampai <span className="font-normal text-muted-foreground">(opsional)</span>
                </Label>
                <Input
                  id="salePriceDateEnd"
                  type="date"
                  disabled={!salePrice}
                  className={cn(FIELD_CLASS, "w-full sm:w-60")}
                  {...register("salePriceDateEnd")}
                />
                <p className={HINT_CLASS}>
                  {salePrice
                    ? "Lewat tanggal ini harga otomatis kembali ke Harga Normal — tanpa perlu diubah manual. Kosongkan kalau obral tidak dibatasi waktu."
                    : "Isi Harga Obral dulu untuk mengatur batas waktunya."}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label className="mb-1.5">Ketersediaan Stok</Label>
                  <SegmentedControl
                    ariaLabel="Ketersediaan stok"
                    value={stockStatus}
                    onChange={(val) =>
                      setValue("stockStatus", val, {
                        shouldDirty: true,
                      })
                    }
                    options={STOCK_OPTIONS}
                    className="h-11"
                  />
                </div>

                {stockStatus === "instock" && (
                  <div data-field="stockQuantity">
                    <Label htmlFor="stockQuantity" className="mb-1.5">
                      Jumlah Stok <span className="font-normal text-muted-foreground">(opsional)</span>
                    </Label>
                    {/* `value` dikendalikan eksplisit, bukan diserahkan ke
                        `register` — lihat catatan yang sama di
                        quick-edit-modal.tsx. Input di sini komponen Base UI,
                        yang mengubah `value: undefined` pada input number
                        menjadi 0, sehingga "belum diisi" tampil sebagai stok
                        nol. */}
                    <Input
                      id="stockQuantity"
                      type="number"
                      min={0}
                      className={FIELD_CLASS}
                      placeholder="Kosongkan jika tidak dilacak"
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
                  </div>
                )}
              </div>
            </FormSection>

            {/* Atribut di kolom utama — barisnya butuh dua dropdown
                bersebelahan, yang tidak muat di kolom samping. */}
            <FormSection
              id="seksi-spek"
              icon={Layers}
              title="Spesifikasi Produk"
              description="Berlaku untuk semua varian"
              accent="bg-info/10 text-info"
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
                  <span className="hidden sm:inline">Tambah Atribut</span>
                  <span className="sm:hidden">Tambah</span>
                </Button>
              }
            >
              <p className="text-xs leading-relaxed text-muted-foreground">
                Spesifikasi berlaku untuk <strong>semua varian</strong> produk ini — mis. &ldquo;DDR 5&rdquo;
                atau &ldquo;16 GB&rdquo;, yang sama di tiap pilihan warna.
              </p>

              {/* Atribut pembeda varian ikut ditampilkan tapi dikunci.
                  Menyembunyikannya sama sekali membuat admin bingung kenapa WARNA
                  "tidak ada" di spesifikasi padahal tampil di halaman produk;
                  membiarkannya bisa diedit membuat dua sumber kebenaran yang akan
                  berselisih dengan tabel varian. */}
              {isVariableProduct && variationAttributes.length > 0 && (
                <div className="rounded-xl border border-info/30 bg-info/5 px-3 py-2.5">
                  <p className="mb-1.5 text-xs font-semibold text-info">
                    Dipakai sebagai pembeda varian
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {variationAttributes.map((name) => (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1 rounded-full bg-info/10 px-2.5 py-1 text-xs font-medium text-info"
                      >
                        <Lock className="h-3 w-3" />
                        {name}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Nilainya diatur per varian di bagian <strong>Harga &amp; Stok</strong> di atas, jadi
                    tidak bisa diubah dari sini.
                  </p>
                </div>
              )}

              {fields.length === 0 && (
                <p className="rounded-xl border border-dashed border-input px-3 py-4 text-center text-xs text-muted-foreground">
                  Belum ada spesifikasi. Klik &quot;Tambah Atribut&quot; untuk menambahkan.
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
                    onNameChange={(v) =>
                      setValue(`attributes.${index}.name`, v, { shouldDirty: true })
                    }
                    onValuesChange={(v) =>
                      setValue(`attributes.${index}.values`, v, { shouldDirty: true })
                    }
                    onRemove={() => remove(index)}
                    // Atribut yang sudah jadi pembeda varian dikeluarkan dari saran,
                    // supaya admin tidak memilihnya lagi di sini dan membuat nilai
                    // spesifikasi yang bertabrakan dengan nilai per varian.
                    attributeOptions={selectableAttributeOptions}
                  />
                </div>
              ))}
            </FormSection>
          </div>

          {/* Kolom samping — publikasi, kategori, brand. Sengaja TIDAK
              lengket: pemilih kategori tinggi dan akan terpotong. */}
          <div className="min-w-0 space-y-5">
            <FormSection
              id="seksi-publikasi"
              icon={Globe}
              title="Publikasi"
              description={statusOption?.hint}
              accent="bg-primary/10 text-primary"
              contentClassName="space-y-4"
            >
              <SegmentedControl
                ariaLabel="Status produk"
                value={status}
                onChange={(val) => setValue("status", val, { shouldDirty: true })}
                options={STATUS_OPTIONS}
              />

              {isEdit && productId && (
                <div className="flex items-start gap-3 rounded-xl bg-muted/40 p-3">
                  <div className="shrink-0 rounded-lg bg-white p-1.5 shadow-sm">
                    <QRCodeCanvas
                      id="product-qr-code"
                      value={qrLink}
                      size={350}
                      level="H"
                      marginSize={1}
                      style={{ width: 84, height: 84 }}
                    />
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold">
                      <QrCode className="h-3.5 w-3.5 text-primary" />
                      QR Code Produk
                    </p>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      Tetap berfungsi walau nama/URL berubah — memakai ID permanen.
                    </p>
                    <code
                      className="block truncate rounded bg-background px-1.5 py-0.5 text-[11px]"
                      title={qrLink}
                    >
                      {qrLink}
                    </code>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-7 rounded-lg"
                      onClick={downloadQRCode}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </Button>
                  </div>
                </div>
              )}
            </FormSection>

            <FormSection
              id="seksi-kategori"
              icon={FolderTree}
              title="Kategori"
              description="Pilih minimal satu"
              accent="bg-warning/10 text-warning"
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

            <FormSection icon={Tag} title="Brand" accent="bg-info/10 text-info">
              <Combobox
                value={brand}
                onValueChange={(v) => setValue("brand", v, { shouldDirty: true })}
                options={brandOptions}
                placeholder="Pilih atau ketik brand baru…"
                createHint={(q) => `Brand baru: "${q}"`}
                inputClassName={FIELD_CLASS}
              />
              <p className={HINT_CLASS}>
                Pilih dari brand yang sudah ada, atau ketik nama baru untuk membuatnya.
              </p>
            </FormSection>
          </div>
        </div>

        {/* Bilah simpan ponsel: menempel di dasar layar, jempol tidak perlu
            menggulir balik ke atas. Masih di dalam <form>, jadi tombolnya
            submit biasa — jalurnya sama persis dengan tombol desktop. */}
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.25)] backdrop-blur-md md:hidden">
          <InvalidFieldsBanner errors={errors} root={formRef} className="mb-2" />
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {uploadProgress ?? (isDirty ? "Ada perubahan belum disimpan" : "Belum ada perubahan")}
            </p>
            <Button type="submit" disabled={isSaving} className="h-11 gap-2 rounded-xl px-5">
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {saveLabel}
            </Button>
          </div>
        </div>
      </form>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia className="bg-primary/10 text-primary">
              <PackageSearch />
            </AlertDialogMedia>
            <AlertDialogTitle>
              {isEdit ? "Simpan perubahan produk?" : "Buat produk ini sekarang?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Periksa sekali lagi sebelum data dikirim.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {pendingValues && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-lg bg-muted/50 p-3 text-xs">
              <dt className="text-muted-foreground">Nama</dt>
              <dd className="font-medium break-words">{pendingValues.name}</dd>

              <dt className="text-muted-foreground">Status</dt>
              <dd className="font-medium">
                {STATUS_OPTIONS.find((o) => o.value === pendingValues.status)?.label}
              </dd>

              <dt className="text-muted-foreground">Harga</dt>
              <dd className="font-medium">
                {formatRupiah(Number(pendingValues.regularPrice || 0))}
                {pendingValues.salePrice && (
                  <span className="text-sale-red">
                    {" → "}
                    {formatRupiah(Number(pendingValues.salePrice))}
                    {pendingValues.salePriceDateEnd && ` (s/d ${pendingValues.salePriceDateEnd})`}
                  </span>
                )}
              </dd>

              <dt className="text-muted-foreground">Stok</dt>
              <dd className="font-medium">
                {pendingValues.stockStatus === "instock"
                  ? `Tersedia${
                      pendingValues.stockQuantity !== undefined
                        ? ` (${pendingValues.stockQuantity})`
                        : ""
                    }`
                  : "Stok Habis"}
              </dd>

              {pendingValues.brand && (
                <>
                  <dt className="text-muted-foreground">Brand</dt>
                  <dd className="font-medium">{pendingValues.brand}</dd>
                </>
              )}

              <dt className="text-muted-foreground">Kategori</dt>
              <dd className="font-medium">{pendingValues.categoryIds.length} dipilih</dd>

              <dt className="text-muted-foreground">Gambar</dt>
              <dd className="font-medium">
                {images.length} gambar
                {images.some((i) => i.file) &&
                  ` (${images.filter((i) => i.file).length} baru akan diunggah)`}
              </dd>
            </dl>
          )}

          {/* Kode Accurate yang ditolak disebut DI SINI, bukan cuma di bawah
              isiannya. Orang yang sudah sampai ke dialog ini sedang menatap
              ringkasan, bukan formulir di belakangnya — dan produk yang jadi
              tanpa tautan tidak mengeluh apa pun sesudahnya. */}
          {galatKodeTampil && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
              <p className="font-medium text-destructive">Kode Accurate tidak jadi ditautkan</p>
              <p className="mt-1 text-muted-foreground">{galatKodeAccurate}</p>
              <p className="mt-1.5 text-muted-foreground">
                Produknya tetap bisa dibuat, tapi harganya tidak akan tersambung ke kasir sampai
                kodenya ditautkan lewat Quick Edit.
              </p>
            </div>
          )}

          {/* Satu-satunya penyimpanan di form ini yang menghapus data permanen,
              jadi variannya disebut satu per satu — staff harus bisa melihat
              persis apa yang akan hilang, bukan sekadar angkanya. */}
          {isRemovingVariations && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
              <p className="font-medium text-destructive">
                {existingVariationCount} varian akan dihapus permanen
              </p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-muted-foreground">
                {(defaultValues?.variations ?? []).map((variation, index) => {
                  const label = Object.values(variation.attributes).filter(Boolean).join(" / ")
                  return (
                    <li key={variation.id ?? index} className="break-words">
                      {label || `Varian ${index + 1}`}
                      {variation.sku && ` — SKU ${variation.sku}`}
                    </li>
                  )
                })}
              </ul>
              <p className="mt-1.5 text-muted-foreground">
                Harga, stok, gambar, dan Kode Accurate milik varian ikut hilang. Produk ini lalu
                dijual dengan harga dan stok di atas.
              </p>
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel>
              {galatKodeTampil ? "Kembali Betulkan" : "Periksa Lagi"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={saveProduct}
              variant={isRemovingVariations ? "destructive" : undefined}
            >
              {isRemovingVariations
                ? "Hapus Varian & Simpan"
                : isEdit
                  ? "Ya, Simpan"
                  : galatKodeTampil
                    ? "Buat Tanpa Tautan"
                    : "Ya, Buat Produk"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </UnsavedChangesGuard>
  )
}
