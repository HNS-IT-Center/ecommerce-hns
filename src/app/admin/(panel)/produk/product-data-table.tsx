"use client"

import { useState, useTransition, useEffect, useCallback, useRef } from "react"
import Link from "next/link"
import { useRouter, useSearchParams, usePathname } from "next/navigation"
import { CheckCircle2, ChevronDown, ChevronUp, ChevronsUpDown, Edit, ImageOff, Layers, Pencil, RotateCcw, Search, SlidersHorizontal, Tag, Trash2, Loader2, XCircle, Zap } from "lucide-react"

import { cn, formatRupiah } from "@/lib/utils"
import { parseRupiah } from "@/lib/utils"
import {
  deleteProductAction,
  updateProductPriceAction,
  bulkUpdateProductStatusAction,
  updateProductSkuAction,
} from "./actions"
import { QuickEditModal } from "./quick-edit-modal"
import { HIGHLIGHT_PARAM, formHref } from "./list-url"
import { useToastManager } from "@/components/ui/toast"
import { umumkanTautanOtomatis } from "./umumkan-tautan-otomatis"
import type { Product, ProductCategory, ProductAttributeTaxonomy } from "@/types/woocommerce"
import type { RootCategoryOption } from "@/lib/api/woocommerce/categories"
import type { FlaggedVariationCounts } from "@/lib/api/woocommerce/product-health"
import { ProductImage } from "@/components/ui/product-image"

// Shadcn UI Tooltips
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"

// Shadcn UI Alert Dialog (assuming it exists in this project)
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

export type BulkProductRow = {
  id: number
  name: string
  sku: string
  /**
   * Kode barang di Accurate. `null` = belum ditautkan, dan itu wajar untuk
   * mayoritas produk.
   *
   * Berbeda dari `sku` di atas dan tidak boleh dipertukarkan: seluruh join
   * harga Accurate memakai kolom ini, bukan `sku` (docs/13).
   */
  accurateCode: string | null
  status: string
  price: number
  image: string | null
  stockStatus: string
  categories: { id: number; name: string }[]
  brands: { name: string }[]
  dateCreated: string | Date
  /** "variable" = produk induk yang punya varian; harga tampil "mulai dari". */
  type: Product["type"]
  variationCount: number
  /** Varian aktif bermasalah milik induk ini — selalu nol untuk produk simple. */
  flaggedVariations: FlaggedVariationCounts
  /** Produk WooCommerce apa adanya — dipakai Quick Edit untuk mengisi form. */
  rawProduct: Product
}

/**
 * Keterangan varian bermasalah di bawah kolom SKU/stok induk.
 *
 * Induk bervariasi masuk daftar "SKU Kosong" atau "Stok Kosong" karena
 * variannya, sedangkan kolom milik induk itu sendiri memang lazim kosong. Tanpa
 * keterangan ini barisnya tampak persis seperti induk yang sudah beres.
 */
function FlaggedVariationNote({ count, label }: { count: number; label: string }) {
  if (count === 0) return null
  return (
    <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-warning">
      <Layers className="h-3 w-3 shrink-0" />
      {count} varian {label}
    </span>
  )
}

/**
 * Penanda produk bervariasi di daftar admin.
 *
 * Tanpa ini, produk induk terlihat sama persis dengan produk biasa — padahal
 * harganya "mulai dari", stoknya ditentukan varian, dan menyuntingnya ikut
 * memengaruhi seluruh anak. Jumlah varian ikut ditampilkan supaya staff tahu
 * seberapa besar dampaknya sebelum membuka form.
 */
function VariableBadge({ count }: { count: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-info/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-info">
      <Layers className="h-3 w-3" />
      {count > 0 ? `${count} Varian` : "Variable"}
    </span>
  )
}

/**
 * Kolom harga untuk produk bervariasi.
 *
 * Sengaja TIDAK bisa disunting inline. Induk produk bervariasi tidak punya
 * harga sendiri — angka yang tampil di sini adalah "mulai dari", hasil hitungan
 * dari varian termurah. Menulis harga ke induk lewat suntingan inline tidak
 * mengubah apa pun yang dilihat pembeli (storefront tetap membaca harga varian)
 * tapi meninggalkan angka di induk yang tidak sinkron dengan varian mana pun —
 * kerusakan senyap yang baru ketahuan jauh di kemudian hari.
 *
 * Jalur yang benar sudah ada: Quick Edit membawa tabel varian lengkap, jadi
 * tombol di sini mengarah ke sana alih-alih menawarkan input yang menyesatkan.
 */
function VariablePriceCell({
  product,
  onOpenQuickEdit,
  compact = false,
}: {
  product: BulkProductRow
  onOpenQuickEdit: () => void
  compact?: boolean
}) {
  const from = Number(product.price || 0)

  return (
    <Tooltip>
      <TooltipTrigger render={
        <button
          type="button"
          onClick={onOpenQuickEdit}
          className="group flex w-full flex-col items-start gap-0.5 rounded p-1 -m-1 text-left transition-colors hover:bg-muted/50"
        >
          <span className="text-[9px] uppercase tracking-wide text-muted-foreground">
            Mulai dari
          </span>
          <span className={compact ? "text-sm font-bold" : "font-bold"}>
            {formatRupiah(from)}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-info">
            <Layers className="h-3 w-3" />
            Atur per varian
          </span>
        </button>
      } />
      <TooltipContent>
        Harga produk ini ditentukan per varian. Klik untuk membukanya di Quick Edit.
      </TooltipContent>
    </Tooltip>
  )
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  publish: { label: "Publish", className: "bg-success/10 text-success" },
  draft: { label: "Draft", className: "bg-warning/15 text-warning" },
  private: { label: "Private", className: "bg-info/10 text-info" },
}

function StatusBadge({ status }: { status: string }) {
  const badge = STATUS_BADGE[status] ?? { label: status, className: "bg-muted text-muted-foreground" }
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide", badge.className)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {badge.label}
    </span>
  )
}

function StockPill({ stockStatus }: { stockStatus: string }) {
  const inStock = stockStatus === "instock"
  const Icon = inStock ? CheckCircle2 : XCircle
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
        inStock ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
      )}
    >
      <Icon className="h-3 w-3" />
      {inStock ? "Tersedia" : "Habis"}
    </span>
  )
}

/** Menyertai sorotan baris yang baru disimpan — padam bersama sorotannya. */
function JustSavedBadge() {
  return (
    <span className="inline-flex shrink-0 animate-in items-center gap-1 rounded-md bg-warning px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white fade-in-0">
      <CheckCircle2 className="h-3 w-3" />
      Baru disimpan
    </span>
  )
}

function ProductThumb({ product, size }: { product: BulkProductRow; size: "md" | "lg" }) {
  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden rounded-xl border border-border bg-muted",
        size === "md" ? "h-11 w-11" : "h-16 w-16",
      )}
    >
      {product.image ? (
        <ProductImage
          src={product.image}
          alt={product.name}
          fill
          sizes={size === "md" ? "44px" : "64px"}
          className="object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
          <ImageOff className="h-4 w-4" />
        </div>
      )}
    </div>
  )
}

type Props = {
  products: BulkProductRow[]
  categories: { id: number; path: string }[]
  rawCategories: ProductCategory[] // For QuickEditModal
  attributeOptions: ProductAttributeTaxonomy[] // For QuickEditModal
  rootCategories: RootCategoryOption[]
}

function SortIcon({ field, currentSort, currentOrder }: { field: string, currentSort: string, currentOrder: string }) {
  if (currentSort !== field) return <ChevronsUpDown className="h-4 w-4 text-slate-400" />
  if (currentOrder === "asc") return <ChevronUp className="h-4 w-4 text-green-500" />
  return <ChevronDown className="h-4 w-4 text-red-500" />
}

/**
 * Sel SKU yang bisa diketik langsung di daftar.
 *
 * Disunting di tempat, bukan lewat Quick Edit, karena mengisi SKU adalah
 * pekerjaan beruntun: staff menyusuri daftar dengan kode di tangan dan
 * mengetiknya baris demi baris. Membuka dan menutup modal untuk satu kolom
 * akan jadi beban tersendiri. Formulir penuh dan Quick Edit tetap punya isian
 * SKU-nya sendiri — yang ini menambah jalan, bukan menggantikan.
 *
 * Produk BERVARIASI tidak menampilkan isian, melainkan tombol ke Quick Edit —
 * pola yang sama dengan kolom harga di sebelahnya, dan alasannya sama:
 * SKU-nya milik masing-masing varian, sedangkan kolom induknya memang lazim
 * kosong. Kotak ketik di sini akan mengundang staff mengisi tempat yang tidak
 * dibaca siapa pun. Jalur yang benar sudah ada — Quick Edit membawa tabel
 * varian lengkap dengan kolom SKU per baris — jadi tombolnya mengarah ke sana
 * alih-alih menawarkan isian yang menyesatkan.
 *
 * Pemanggilnya memberi `key` berisi SKU tersimpan, sehingga nilai baru dari
 * server me-remount sel ini alih-alih disalin lewat useEffect.
 */
function SkuCell({
  product,
  onOpenQuickEdit,
  onSaved,
}: {
  product: BulkProductRow
  onOpenQuickEdit: () => void
  /** Dipanggil tepat sebelum daftar dimuat ulang — untuk sorotan baris. */
  onSaved: (productId: number) => void
}) {
  const [nilai, setNilai] = useState(product.sku)
  const [menyimpan, setMenyimpan] = useState(false)
  const [galat, setGalat] = useState<string | null>(null)
  const router = useRouter()
  const toastManager = useToastManager()

  const simpan = useCallback(async () => {
    const bersih = nilai.trim()
    if (bersih === product.sku) {
      setGalat(null)
      return
    }

    setMenyimpan(true)
    setGalat(null)
    const hasil = await updateProductSkuAction(product.id, bersih)
    setMenyimpan(false)

    if (hasil.error) {
      // Isian dikembalikan ke nilai tersimpan. Teks yang ditolak kalau
      // dibiarkan menempel akan tampak seperti sudah tersimpan — dan pesan
      // penolakannya menyebut produk lain yang memegang SKU itu.
      setGalat(hasil.error)
      setNilai(product.sku)
      return
    }
    umumkanTautanOtomatis(toastManager, hasil.tautanOtomatis)
    onSaved(product.id)
    router.refresh()
  }, [nilai, product.sku, product.id, router, toastManager, onSaved])

  if (product.type === "variable") {
    return (
      <Tooltip>
        <TooltipTrigger render={
          <button
            type="button"
            onClick={onOpenQuickEdit}
            className="group -m-1 flex w-full flex-col items-start gap-0.5 rounded p-1 text-left transition-colors hover:bg-muted/50"
          >
            <span className="text-xs text-muted-foreground">—</span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-info">
              <Layers className="h-3 w-3 shrink-0" />
              Atur per varian
            </span>
          </button>
        } />
        <TooltipContent>
          SKU produk ini diisi per varian. Klik untuk membukanya di Quick Edit.
        </TooltipContent>
      </Tooltip>
    )
  }

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <input
          value={nilai}
          onChange={(e) => setNilai(e.target.value)}
          onBlur={simpan}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              e.currentTarget.blur()
            }
            if (e.key === "Escape") {
              setNilai(product.sku)
              setGalat(null)
              e.currentTarget.blur()
            }
          }}
          disabled={menyimpan}
          placeholder="—"
          aria-label={`SKU ${product.name}`}
          className="w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 py-1 text-xs transition-colors hover:border-input focus:border-input focus:bg-background focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
        />
        {menyimpan && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" />}
      </div>
      {galat && <p className="mt-1 px-2 text-[11px] leading-tight text-destructive">{galat}</p>}
    </div>
  )
}

// `categories` sengaja TIDAK ikut di-destructure walau ada di `Props`: komponen
// ini memakai `rawCategories` (bentuk berpath) untuk seluruh keperluannya.
// Prop-nya dipertahankan di tipe karena pemanggil masih mengirimnya.
export function ProductDataTable({ products, rawCategories, attributeOptions, rootCategories }: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  // Search
  const q = searchParams.get("q") || ""
  const [searchValue, setSearchValue] = useState(q)

  // Sort
  const statusFilter = searchParams.get("status_filter") || ""
  const typeFilter = searchParams.get("type_filter") || ""
  // Bentuk lama `status_filter=empty_stock` dibaca sebagai kondisi stok kosong
  // (lihat page.tsx), jadi dropdown kondisi ikut menampilkannya terpilih.
  const flagFilter =
    searchParams.get("flag_filter") || (statusFilter === "empty_stock" ? "empty-stock" : "")
  const categoryFilter = searchParams.get("category_filter") || ""
  const accurateFilter = searchParams.get("accurate_filter") || ""
  const currentSort = searchParams.get("sort") || "date"
  const currentOrder = searchParams.get("order") || "desc"

  // Sorotan produk yang baru disimpan — dari form lengkap (`?highlight=<id>`)
  // maupun dari Quick Edit (`pendingHighlight` di bawah).
  const toastManager = useToastManager()
  const highlightParam = searchParams.get(HIGHLIGHT_PARAM)
  const [highlightedId, setHighlightedId] = useState<number | null>(null)
  const handledHighlight = useRef<string | null>(null)
  const highlightTimer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(highlightTimer.current), [])

  /**
   * Sorot baris produk yang baru disimpan selama 2,5 detik dan gulir ke sana.
   * `list` adalah daftar SESUDAH simpan — produknya bisa saja sudah keluar dari
   * saringan, dan itu harus diberitahukan, bukan didiamkan.
   */
  const revealSavedProduct = useCallback(
    (id: number, list: BulkProductRow[], block: ScrollLogicalPosition) => {
      if (!list.some((product) => product.id === id)) {
        // Wajar, bukan galat: menyunting produk sering justru mengeluarkannya
        // dari saringan (mis. menambah gambar di saringan "belum ada gambar").
        // Tanpa pesan ini, staff mengira simpanannya hilang.
        toastManager.add({
          title: "Perubahan tersimpan",
          description: "Produk tadi tidak tampil di sini karena sudah tidak cocok dengan filter atau halaman ini.",
          data: { variant: "success" },
        })
        return
      }

      // Tabel desktop dan kartu mobile sama-sama ada di DOM; gulir ke yang tampil.
      requestAnimationFrame(() => {
        setHighlightedId(id)
        const target = Array.from(
          document.querySelectorAll<HTMLElement>(`[data-product-row="${id}"]`),
        ).find((el) => el.offsetParent !== null)
        target?.scrollIntoView({ block, behavior: "smooth" })
      })
      // Timer disimpan di ref, bukan dibersihkan lewat cleanup efek pemanggil:
      // membuang `?highlight=` mengubah `searchParams`, dan cleanup-nya akan
      // membatalkan timer sehingga sorotan tidak pernah padam.
      window.clearTimeout(highlightTimer.current)
      highlightTimer.current = window.setTimeout(() => setHighlightedId(null), 2500)
    },
    [toastManager],
  )

  useEffect(() => {
    if (!highlightParam || handledHighlight.current === highlightParam) return
    handledHighlight.current = highlightParam

    // Parameternya dibuang lewat history, bukan router: sorotan cukup sekali,
    // tidak boleh muncul lagi saat halaman dimuat ulang, dan membuangnya tidak
    // perlu merender ulang daftar dari server.
    const params = new URLSearchParams(window.location.search)
    params.delete(HIGHLIGHT_PARAM)
    const qs = params.toString()
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname)

    revealSavedProduct(Number(highlightParam), products, "center")
  }, [highlightParam, products, pathname, revealSavedProduct])

  /**
   * Produk yang baru disimpan dari Quick Edit atau suntingan langsung di tabel
   * (harga, SKU), menunggu daftar segar dari `router.refresh()`. Sorotan dinyalakan SETELAH `products` berganti, bukan
   * saat tombol Simpan ditekan: kalau tidak, sorotan 2,5 detik bisa sudah padam
   * sebelum angka barunya tampil, dan yang disorot justru angka lama.
   */
  const pendingHighlight = useRef<number | null>(null)
  // Stabil (tanpa dependensi) karena ikut jadi dependensi `simpan` di SkuCell.
  const markSavedForHighlight = useCallback((id: number) => {
    pendingHighlight.current = id
  }, [])

  useEffect(() => {
    const id = pendingHighlight.current
    if (id === null) return
    pendingHighlight.current = null
    // `nearest`: barisnya hampir selalu sudah di layar (baru saja diklik),
    // jadi halaman tidak perlu melompat.
    revealSavedProduct(id, products, "nearest")
  }, [products, revealSavedProduct])

  // Inline Price Edit
  const [editingPriceId, setEditingPriceId] = useState<number | null>(null)
  const [editingRegular, setEditingRegular] = useState("")
  const [editingSale, setEditingSale] = useState("")
  const [confirmPriceProduct, setConfirmPriceProduct] = useState<{
    id: number, 
    name: string, 
    oldRegular: number, 
    oldSale: number, 
    newRegular: number, 
    newSale: number | null
  } | null>(null)
  /**
   * Tahap kedua: harga lolos konfirmasi biasa, tapi lonjakannya melewati ambang
   * di `periksaLonjakanHarga`. Ditahan di sini sampai orangnya menegaskan sekali
   * lagi — dialog pertama cuma menanyakan "ubah harga?", yang ini menanyakan
   * "yakin sebesar ini?" dan menyebutkan persennya.
   */
  const [lonjakanHarga, setLonjakanHarga] = useState<{
    muatan: { id: number; newRegular: number; newSale: number | null }
    peringatan: { label: string; lama: number; baru: number; persen: number }[]
  } | null>(null)
  const [galatHarga, setGalatHarga] = useState<string | null>(null)

  // Selection
  const [selected, setSelected] = useState<Set<number>>(new Set())

  // Modals
  const [quickEditProduct, setQuickEditProduct] = useState<BulkProductRow | null>(null)
  const [deleteProduct, setDeleteProduct] = useState<BulkProductRow | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [bulkActionType, setBulkActionType] = useState("")
  const [confirmBulkAction, setConfirmBulkAction] = useState(false)
  const [isBulkUpdating, setIsBulkUpdating] = useState(false)
  /** Ponsel saja — di desktop saringan selalu terbuka. */
  const [showMobileFilters, setShowMobileFilters] = useState(false)
  /**
   * Mengubah satu parameter di URL dan mengembalikan daftar ke halaman 1.
   *
   * Dipakai bersama oleh pencarian dan kedua dropdown filter — ketiganya butuh
   * perlakuan yang sama persis, jadi tidak ada gunanya menduplikasi logikanya.
   *
   * Reset halaman itu wajib: kriteria baru hampir selalu memperkecil jumlah
   * hasil, dan bertahan di halaman 7 setelahnya menampilkan tabel kosong yang
   * terbaca seperti "tidak ada produk" padahal hasilnya ada di halaman awal.
   *
   * Dideklarasikan sebelum `useEffect` di bawah supaya efek pencarian bisa
   * memanggilnya tanpa mengakses binding yang belum terdefinisi.
   */
  const handleFilterChange = useCallback(
    (key: string, value: string) => {
      const params = new URLSearchParams(searchParams)
      if (value) params.set(key, value)
      else params.delete(key)
      params.delete("page")

      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`)
      })
    },
    [searchParams, pathname, router]
  )

  /**
   * Kondisi punya penanganan sendiri karena ia menggantikan bentuk lama
   * `status_filter=empty_stock`: memilih kondisi apa pun harus ikut membuang
   * nilai lama itu, kalau tidak "Semua Kondisi" tetap menyaring stok kosong.
   */
  const handleFlagChange = (value: string) => {
    const params = new URLSearchParams(searchParams)
    if (value) params.set("flag_filter", value)
    else params.delete("flag_filter")
    if (params.get("status_filter") === "empty_stock") params.delete("status_filter")
    params.delete("page")

    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`)
    })
  }

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchValue !== q) {
        handleFilterChange("q", searchValue)
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [searchValue, q, handleFilterChange])

  const handleSort = (field: string) => {
    const params = new URLSearchParams(searchParams)
    if (currentSort === field) {
      if (currentOrder === "asc") {
        params.set("order", "desc")
      } else {
        // Third click: return to default
        params.delete("sort")
        params.delete("order")
      }
    } else {
      // New field, default to asc
      params.set("sort", field)
      params.set("order", "asc")
    }
    
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`)
    })
  }

  const handleDelete = () => {
    if (!deleteProduct) return
    setIsDeleting(true)
    startTransition(async () => {
      const res = await deleteProductAction(deleteProduct.id)
      setIsDeleting(false)
      if (!res.error) {
        setDeleteProduct(null)
        router.refresh()
      } else {
        alert(res.error)
      }
    })
  }

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const allOnPageSelected = products.length > 0 && products.every((p) => selected.has(p.id))
  const toggleAll = () =>
    setSelected(allOnPageSelected ? new Set() : new Set(products.map((p) => p.id)))

  const handleBulkAction = () => {
    if (!bulkActionType || selected.size === 0) return
    setIsBulkUpdating(true)
    const idsToUpdate = Array.from(selected)
    startTransition(async () => {
      const res = await bulkUpdateProductStatusAction(idsToUpdate, bulkActionType)
      setIsBulkUpdating(false)
      if (!res.error) {
        setConfirmBulkAction(false)
        setSelected(new Set())
        setBulkActionType("")
        router.refresh()
      } else {
        alert(res.error)
      }
    })
  }

  const activeFilterCount = [statusFilter, typeFilter, categoryFilter, flagFilter, accurateFilter]
    .filter(Boolean).length

  /** Membuang semua saringan dropdown sekaligus — pencarian & urutan tetap. */
  const resetFilters = () => {
    const params = new URLSearchParams(searchParams)
    for (const key of ["status_filter", "type_filter", "flag_filter", "category_filter", "accurate_filter", "page"]) {
      params.delete(key)
    }
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`)
    })
  }

  // Sunting harga inline — dipakai tabel desktop dan kartu ponsel.
  const startInlinePrice = (product: BulkProductRow) => {
    setEditingRegular(String(product.rawProduct?.regular_price || ""))
    setEditingSale(String(product.rawProduct?.sale_price || ""))
    setEditingPriceId(product.id)
  }

  const confirmInlinePrice = (product: BulkProductRow) => {
    const parsedReg = parseRupiah(editingRegular)
    const parsedSale = editingSale.trim() ? parseRupiah(editingSale) : null
    if (parsedReg !== Number(product.rawProduct?.regular_price || 0) || parsedSale !== (product.rawProduct?.sale_price ? Number(product.rawProduct.sale_price) : null)) {
      setConfirmPriceProduct({
        id: product.id,
        name: product.name,
        oldRegular: Number(product.rawProduct?.regular_price || 0),
        oldSale: Number(product.rawProduct?.sale_price || 0),
        newRegular: parsedReg,
        newSale: parsedSale
      })
    }
    setEditingPriceId(null)
  }

  const formatPriceDraft = (value: string) => {
    const raw = value.replace(/[^0-9]/g, '')
    return raw === "" ? "" : formatRupiah(parseInt(raw)).replace('Rp', '').trim()
  }

  const renderInlinePriceEditor = (product: BulkProductRow) => (
    <div className="flex w-full max-w-[170px] flex-col gap-1.5 rounded-xl border border-primary/30 bg-background p-2 shadow-sm">
      <label className="flex flex-col gap-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Normal</span>
        <input
          type="text"
          inputMode="numeric"
          autoFocus
          value={editingRegular}
          onChange={(e) => setEditingRegular(formatPriceDraft(e.target.value))}
          className="h-8 w-full rounded-lg border border-input bg-background px-2 text-xs font-semibold text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/40"
        />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Obral</span>
        <input
          type="text"
          inputMode="numeric"
          placeholder="—"
          value={editingSale}
          onChange={(e) => setEditingSale(formatPriceDraft(e.target.value))}
          className="h-8 w-full rounded-lg border border-input bg-background px-2 text-xs font-semibold text-sale-red outline-none focus:border-ring focus:ring-2 focus:ring-ring/40"
        />
      </label>
      <div className="mt-0.5 flex gap-1">
        <button
          type="button"
          className="h-7 flex-1 rounded-lg bg-primary text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
          onClick={() => confirmInlinePrice(product)}
        >
          OK
        </button>
        <button
          type="button"
          className="h-7 flex-1 rounded-lg bg-muted text-[11px] font-semibold text-muted-foreground hover:bg-muted/80"
          onClick={() => setEditingPriceId(null)}
        >
          Batal
        </button>
      </div>
    </div>
  )

  const renderPriceDisplay = (product: BulkProductRow, large = false) => (
    <button
      type="button"
      className="group -m-1 flex items-center gap-2 rounded-lg p-1 text-left transition-colors hover:bg-primary/5"
      onClick={() => startInlinePrice(product)}
      title="Klik untuk ubah harga"
    >
      <span className="flex flex-col border-b border-dashed border-muted-foreground/40 pb-0.5">
        {product.rawProduct?.sale_price ? (
          <>
            <span className="text-[10px] text-muted-foreground line-through">{formatRupiah(Number(product.rawProduct.regular_price))}</span>
            <span className={cn("font-bold text-sale-red", large ? "text-sm" : "text-xs")}>{formatRupiah(Number(product.rawProduct.sale_price))}</span>
          </>
        ) : (
          <span className={cn("font-bold text-foreground", large ? "text-sm" : "text-xs")}>{formatRupiah(Number(product.rawProduct?.regular_price || 0))}</span>
        )}
      </span>
      <Pencil className="h-3 w-3 shrink-0 text-muted-foreground opacity-40 transition-opacity group-hover:opacity-100" />
    </button>
  )

  const filterSelectClass = (active: boolean) =>
    cn(
      "h-9 shrink-0 cursor-pointer rounded-full border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
      active
        ? "border-primary/40 bg-primary/10 text-primary"
        : "border-border bg-background text-foreground hover:bg-muted/60",
    )

  return (
    <TooltipProvider delay={200}>
      <div className={cn("relative space-y-4", selected.size > 0 && "pb-24")}>
      {/* Filters & Search */}
      <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.12)]">
        <div className="flex items-center gap-2">
          <div className="flex h-10 flex-1 items-center gap-2 overflow-hidden rounded-xl border border-input bg-muted/40 px-3 transition-colors focus-within:border-primary focus-within:bg-background focus-within:ring-2 focus-within:ring-primary/20">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              type="text"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Cari nama atau SKU produk…"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
            {isPending && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
          </div>
          {/* Ponsel: saringan dilipat di balik tombol supaya daftar langsung terlihat. */}
          <button
            type="button"
            onClick={() => setShowMobileFilters((open) => !open)}
            aria-expanded={showMobileFilters}
            className={cn(
              "flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold md:hidden",
              activeFilterCount > 0 || showMobileFilters
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-background",
            )}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filter
            {activeFilterCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        <div
          className={cn(
            "flex-wrap items-center gap-2",
            showMobileFilters ? "flex" : "hidden md:flex",
          )}
        >
        <select
          value={statusFilter}
          onChange={(e) => handleFilterChange("status_filter", e.target.value)}
          aria-label="Filter status produk"
          className={filterSelectClass(statusFilter !== "")}
        >
          <option value="">Semua Status</option>
          <option value="publish">Published</option>
          <option value="draft">Draft</option>
          <option value="private">Private</option>
          <option value="active">Published + Draft</option>
        </select>

        {/* Tipe sengaja jadi dropdown sendiri, bukan opsi tambahan di dropdown
            status: keduanya dimensi berbeda, sehingga "Draft" + "Bervariasi"
            bisa dipakai bersamaan. Digabung jadi satu, memilih salah satu akan
            mematikan yang lain. */}
        <select
          value={typeFilter}
          onChange={(e) => handleFilterChange("type_filter", e.target.value)}
          aria-label="Filter tipe produk"
          className={filterSelectClass(typeFilter !== "")}
        >
          <option value="">Semua Tipe</option>
          <option value="variable">Produk Bervariasi</option>
          <option value="simple">Produk Simple</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => handleFilterChange("category_filter", e.target.value)}
          aria-label="Filter kategori induk"
          className={cn(filterSelectClass(categoryFilter !== ""), "max-w-[220px]")}
        >
          <option value="">Semua Kategori</option>
          {rootCategories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>

        {/* Kondisi data, terpisah dari status: "Draft" + "SKU Kosong" adalah
            kombinasi yang wajar. Untuk produk bervariasi yang diperiksa adalah
            variannya — induk memang lazim tanpa SKU dan stok sendiri. */}
        <select
          value={flagFilter}
          onChange={(e) => handleFlagChange(e.target.value)}
          aria-label="Filter kondisi data produk"
          className={filterSelectClass(flagFilter !== "")}
        >
          <option value="">Semua Kondisi</option>
          <option value="missing-sku">SKU Kosong</option>
          <option value="empty-stock">Stok Kosong</option>
          <option value="missing-image">Foto Utama Kosong</option>
        </select>

        {/* Terpisah dari dropdown kondisi di atas dengan sengaja: belum
            tertaut Accurate bukan cacat data, melainkan sisa pekerjaan
            penautan. Menaruhnya di "Kondisi" akan membuat ribuan produk
            normal tampak bermasalah. */}
        <select
          value={accurateFilter}
          onChange={(e) => handleFilterChange("accurate_filter", e.target.value)}
          aria-label="Filter penautan kode Accurate"
          className={filterSelectClass(accurateFilter !== "")}
        >
          <option value="">Semua Tautan</option>
          <option value="unlinked">Belum Ada Kode Accurate</option>
          <option value="linked">Sudah Tertaut</option>
        </select>

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        )}
        </div>
      </div>

      {/* Bulk Action Controls — bilah mengambang di dasar layar, supaya tetap
          terjangkau sambil terus mencentang baris di bawah. */}
      {selected.size > 0 && (
        <div className="fixed inset-x-3 bottom-3 z-40 md:inset-x-auto md:left-1/2 md:-translate-x-1/2">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-foreground px-3 py-2.5 text-background shadow-2xl md:flex-nowrap md:px-4">
            <span className="flex items-center gap-2 text-xs font-semibold">
              <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">
                {selected.size}
              </span>
              <label htmlFor="bulk-action" className="whitespace-nowrap">produk dipilih</label>
            </span>
            <select
              id="bulk-action"
              value={bulkActionType}
              onChange={(e) => setBulkActionType(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl border border-background/20 bg-background/10 px-3 text-xs font-medium text-background outline-none focus:border-primary md:flex-none [&>option]:text-foreground"
            >
              <option value="">— pilih aksi —</option>
              <option value="publish">Jadikan Publish</option>
              <option value="draft">Jadikan Draft</option>
              <option value="private">Jadikan Private</option>
              <option value="outofstock">Jadikan Stok Habis</option>
              <option value="instock">Jadikan Stok Tersedia</option>
            </select>

            <button
              type="button"
              onClick={() => setConfirmBulkAction(true)}
              disabled={bulkActionType === ""}
              className="h-9 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              Terapkan
            </button>

            <button
              type="button"
              onClick={() => {
                setSelected(new Set())
                setBulkActionType("")
              }}
              className="h-9 rounded-xl px-3 text-xs font-semibold text-background/70 hover:bg-background/10 hover:text-background"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Desktop Table View */}
      <div className="hidden overflow-x-auto rounded-2xl border border-border/70 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.12)] md:block">
        <table className="w-full min-w-[980px] table-fixed text-left text-sm">
          <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="w-[48px] px-4 py-3">
                <input
                  type="checkbox"
                  checked={allOnPageSelected}
                  onChange={toggleAll}
                  aria-label="Pilih semua produk di halaman ini"
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </th>
              <th
                className="cursor-pointer px-3 py-3 font-semibold transition-colors hover:bg-muted/60"
                onClick={() => handleSort("title")}
              >
                <div className="group flex items-center justify-between gap-1">
                  <span>Produk</span>
                  <SortIcon field="title" currentSort={currentSort} currentOrder={currentOrder} />
                </div>
              </th>
              {/* Kolom Kode Accurate sengaja TIDAK ditampilkan di daftar ini.
                  Berdampingan dengan SKU, keduanya sama-sama tampak seperti
                  "kode barang" dan staff bisa mengisi yang satu mengira sedang
                  mengisi yang lain. Penyuntingannya ada di Quick Edit.
                  Kolomnya tetap hidup di database dan tetap menambat harga
                  kasir ke produk web (docs/13 §5) — hanya tidak dipajang. */}
              <th
                className="w-[130px] cursor-pointer px-3 py-3 font-semibold transition-colors hover:bg-muted/60"
                onClick={() => handleSort("sku")}
              >
                <div className="group flex items-center justify-between gap-1">
                  <span>SKU</span>
                  <SortIcon field="sku" currentSort={currentSort} currentOrder={currentOrder} />
                </div>
              </th>
              <th className="w-[104px] px-3 py-3 font-semibold">Stok</th>
              <th
                className="w-[160px] cursor-pointer px-3 py-3 font-semibold transition-colors hover:bg-muted/60"
                onClick={() => handleSort("price")}
              >
                <div className="group flex items-center justify-between gap-1">
                  <span>Harga</span>
                  <SortIcon field="price" currentSort={currentSort} currentOrder={currentOrder} />
                </div>
              </th>
              <th className="w-[170px] px-3 py-3 font-semibold">Kategori · Brand</th>
              <th
                className="w-[120px] cursor-pointer px-3 py-3 font-semibold transition-colors hover:bg-muted/60"
                onClick={() => handleSort("date")}
              >
                <div className="group flex items-center justify-between gap-1">
                  <span>Tgl Publish</span>
                  <SortIcon field="date" currentSort={currentSort} currentOrder={currentOrder} />
                </div>
              </th>
              <th className="w-[124px] px-4 py-3 text-right font-semibold">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {products.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">
                  Tidak ada produk ditemukan.
                </td>
              </tr>
            )}
            {products.map((product) => (
              <tr
                key={product.id}
                data-product-row={product.id}
                className={cn(
                  "transition-colors duration-700",
                  highlightedId === product.id
                    ? "bg-warning/15 shadow-[inset_3px_0_0_var(--color-warning)]"
                    : selected.has(product.id)
                      ? "bg-primary/5"
                      : "hover:bg-muted/30",
                )}
              >
                <td className="px-4 py-3 align-middle">
                  <input
                    type="checkbox"
                    checked={selected.has(product.id)}
                    onChange={() => toggle(product.id)}
                    aria-label={`Pilih ${product.name}`}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                </td>
                <td className="px-3 py-3 align-middle">
                  <div className="flex min-w-0 items-center gap-3">
                    <ProductThumb product={product} size="md" />
                    <div className="min-w-0 flex-1 whitespace-normal break-words">
                      <p className="mb-1 text-xs leading-snug font-semibold text-foreground">
                        {product.name}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={product.status} />
                        {product.type === "variable" && <VariableBadge count={product.variationCount} />}
                        {highlightedId === product.id && <JustSavedBadge />}
                      </div>
                      <FlaggedVariationNote count={product.flaggedVariations["missing-image"]} label="tanpa foto" />
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3 align-middle text-muted-foreground">
                  <SkuCell
                    key={product.sku}
                    product={product}
                    onOpenQuickEdit={() => setQuickEditProduct(product)}
                    onSaved={markSavedForHighlight}
                  />
                  <FlaggedVariationNote count={product.flaggedVariations["missing-sku"]} label="tanpa SKU" />
                </td>
                <td className="px-3 py-3 align-middle">
                  <StockPill stockStatus={product.stockStatus} />
                  <FlaggedVariationNote count={product.flaggedVariations["empty-stock"]} label="stok kosong" />
                </td>
                <td className="px-3 py-3 align-middle text-xs font-semibold text-foreground">
                  {product.type === "variable" ? (
                    <VariablePriceCell
                      product={product}
                      onOpenQuickEdit={() => setQuickEditProduct(product)}
                    />
                  ) : editingPriceId === product.id ? (
                    renderInlinePriceEditor(product)
                  ) : (
                    renderPriceDisplay(product)
                  )}
                </td>
                <td className="px-3 py-3 align-middle text-xs whitespace-normal break-words">
                  <p className="leading-snug text-foreground">
                    {product.categories.map(c => c.name).join(", ") || "-"}
                  </p>
                  {product.brands.length > 0 && (
                    <p className="mt-1 inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      <Tag className="h-3 w-3 shrink-0" />
                      <span className="truncate">{product.brands.map(b => b.name).join(", ")}</span>
                    </p>
                  )}
                </td>
                <td className="px-3 py-3 align-middle text-xs whitespace-nowrap text-muted-foreground">
                  {new Date(product.dateCreated).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' })}
                </td>
                <td className="px-4 py-3 text-right align-middle">
                  <div className="flex items-center justify-end gap-1">
                    <Tooltip>
                      <TooltipTrigger render={
                        <button
                          type="button"
                          onClick={() => setQuickEditProduct(product)}
                          aria-label={`Quick Edit ${product.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors hover:bg-primary/20"
                        >
                          <Zap className="h-4 w-4" />
                        </button>
                      } />
                      <TooltipContent>Quick Edit</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger render={
                        <Link
                          href={formHref(product.id, searchParams.toString())}
                          aria-label={`Edit detail ${product.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          <Edit className="h-4 w-4" />
                        </Link>
                      } />
                      <TooltipContent>Edit Detail</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger render={
                        <button
                          type="button"
                          onClick={() => setDeleteProduct(product)}
                          aria-label={`Hapus ${product.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-xl bg-destructive/10 text-destructive transition-colors hover:bg-destructive/20"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      } />
                      <TooltipContent>Hapus Produk</TooltipContent>
                    </Tooltip>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Card View */}
      <div className="flex flex-col gap-3 md:hidden">
        {products.length > 0 && (
          <label className="flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground">
            <input
              type="checkbox"
              checked={allOnPageSelected}
              onChange={toggleAll}
              className="h-4 w-4 rounded border-input accent-primary"
            />
            Pilih semua di halaman ini
          </label>
        )}
        {products.length === 0 && (
          <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground shadow-sm">
            Tidak ada produk ditemukan.
          </div>
        )}
        {products.map((product) => (
          <div
            key={product.id}
            data-product-row={product.id}
            className={cn(
              "relative flex flex-col gap-3 rounded-2xl border p-3.5 shadow-sm transition-colors duration-700",
              highlightedId === product.id
                ? "border-warning bg-warning/15"
                : selected.has(product.id)
                  ? "border-primary/40 bg-primary/5"
                  : "border-border/70 bg-card",
            )}
          >
            <div className="flex gap-3">
              <div className="flex shrink-0 flex-col items-center gap-2">
                <ProductThumb product={product} size="lg" />
                <input
                  type="checkbox"
                  checked={selected.has(product.id)}
                  onChange={() => toggle(product.id)}
                  aria-label={`Pilih ${product.name}`}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="mb-1.5 text-sm leading-snug font-semibold text-foreground">
                  {product.name}
                </p>
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={product.status} />
                  <StockPill stockStatus={product.stockStatus} />
                  {product.type === "variable" && <VariableBadge count={product.variationCount} />}
                  {highlightedId === product.id && <JustSavedBadge />}
                </div>
                <div className="truncate font-mono text-xs text-muted-foreground">
                  SKU: {product.sku || "-"}
                </div>
                <FlaggedVariationNote count={product.flaggedVariations["missing-sku"]} label="tanpa SKU" />
                <FlaggedVariationNote count={product.flaggedVariations["empty-stock"]} label="stok kosong" />
                <FlaggedVariationNote count={product.flaggedVariations["missing-image"]} label="tanpa foto" />
              </div>
            </div>

            <div className="rounded-xl bg-muted/40 px-3 py-2">
              <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Harga</span>
              {product.type === "variable" ? (
                <VariablePriceCell
                  product={product}
                  onOpenQuickEdit={() => setQuickEditProduct(product)}
                  compact
                />
              ) : editingPriceId === product.id ? (
                renderInlinePriceEditor(product)
              ) : (
                renderPriceDisplay(product, true)
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQuickEditProduct(product)}
                className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary/10 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
              >
                <Zap className="h-4 w-4" />
                Quick Edit
              </button>
              <Link
                href={formHref(product.id, searchParams.toString())}
                aria-label={`Edit detail ${product.name}`}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Edit className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => setDeleteProduct(product)}
                aria-label={`Hapus ${product.name}`}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/10 text-destructive transition-colors hover:bg-destructive/20"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {quickEditProduct && (
        <QuickEditModal
          product={quickEditProduct}
          categories={rawCategories}
          attributeOptions={attributeOptions}
          fullFormHref={formHref(quickEditProduct.id, searchParams.toString())}
          onSaved={markSavedForHighlight}
          onClose={() => setQuickEditProduct(null)}
        />
      )}

      {/* Shadcn UI Delete Dialog */}
      <AlertDialog open={!!deleteProduct} onOpenChange={(open) => !open && setDeleteProduct(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Produk?</AlertDialogTitle>
            <AlertDialogDescription>
              Tindakan ini tidak bisa dibatalkan. Produk <strong>{deleteProduct?.name}</strong> akan dihapus permanen dari database.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Batal</AlertDialogCancel>
            <AlertDialogAction 
              onClick={(e) => {
                e.preventDefault()
                handleDelete()
              }}
              disabled={isDeleting}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm Price Edit Dialog */}
      <AlertDialog open={!!confirmPriceProduct} onOpenChange={(open) => !open && setConfirmPriceProduct(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Konfirmasi Perubahan Harga</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block mb-4">Ubah harga untuk produk <strong>{confirmPriceProduct?.name}</strong>?</span>
              <span className="grid grid-cols-2 gap-4 text-sm">
                <span className="space-y-1 block">
                  <strong className="text-muted-foreground block">Harga Lama</strong>
                  <span className="block">Normal: {formatRupiah(confirmPriceProduct?.oldRegular || 0)}</span>
                  <span className="block">Obral: {confirmPriceProduct?.oldSale ? formatRupiah(confirmPriceProduct.oldSale) : "-"}</span>
                </span>
                <span className="space-y-1 block">
                  <strong className="text-primary block">Harga Baru</strong>
                  <span className="font-bold block">Normal: {formatRupiah(confirmPriceProduct?.newRegular || 0)}</span>
                  <span className="font-bold text-green-600 block">Obral: {confirmPriceProduct?.newSale ? formatRupiah(confirmPriceProduct.newSale) : "-"}</span>
                </span>
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction 
              onClick={(e) => {
                e.preventDefault()
                if (confirmPriceProduct) {
                  const muatan = {
                    id: confirmPriceProduct.id,
                    newRegular: confirmPriceProduct.newRegular,
                    newSale: confirmPriceProduct.newSale,
                  }
                  startTransition(async () => {
                    // Hasilnya DIBACA. Sebelum ini kembaliannya diabaikan, jadi
                    // harga yang ditolak penjaga (mis. di bawah Rp 1.000) tampak
                    // tersimpan padahal tidak — dialognya menutup, dan tidak ada
                    // yang memberitahu.
                    const res = await updateProductPriceAction(muatan.id, muatan.newRegular, muatan.newSale)
                    setConfirmPriceProduct(null)
                    if (res?.perluKonfirmasi && res.perluKonfirmasi.length > 0) {
                      setLonjakanHarga({ muatan, peringatan: res.perluKonfirmasi })
                    } else if (res?.error) {
                      setGalatHarga(res.error)
                    } else {
                      // Dimuat ulang eksplisit SETELAH penanda dipasang, supaya
                      // sorotan pasti menyala pada daftar yang sudah berisi
                      // harga baru — tidak bergantung pada urutan revalidasi
                      // bawaan server action.
                      markSavedForHighlight(muatan.id)
                      router.refresh()
                    }
                  })
                }
              }}
            >
              Simpan Harga
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Peringatan lonjakan harga — tahap kedua, butuh satu penegasan lagi */}
      <AlertDialog open={!!lonjakanHarga} onOpenChange={(open) => !open && setLonjakanHarga(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Perubahan harganya besar — yakin?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="mb-3 block">
                Perubahan sebesar ini sering berarti jumlah nolnya keliru. Periksa angkanya
                sekali lagi sebelum melanjutkan.
              </span>
              {lonjakanHarga?.peringatan.map((p) => (
                <span
                  key={p.label}
                  className="mt-2 block rounded-md border border-warning/40 bg-warning/5 p-3 text-sm"
                >
                  <span className="block font-medium text-foreground">{p.label}</span>
                  <span className="block">
                    {formatRupiah(p.lama)} <span aria-hidden="true">&rarr;</span>{" "}
                    <strong className="text-foreground">{formatRupiah(p.baru)}</strong>{" "}
                    <span className={p.persen > 0 ? "text-green-600" : "text-destructive"}>
                      ({p.persen > 0 ? "+" : ""}
                      {p.persen}%)
                    </span>
                  </span>
                </span>
              ))}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal, saya periksa lagi</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                const tertahan = lonjakanHarga
                if (!tertahan) return
                startTransition(async () => {
                  const res = await updateProductPriceAction(
                    tertahan.muatan.id,
                    tertahan.muatan.newRegular,
                    tertahan.muatan.newSale,
                    { konfirmasiLonjakan: true },
                  )
                  setLonjakanHarga(null)
                  if (res?.error) {
                    setGalatHarga(res.error)
                  } else {
                    markSavedForHighlight(tertahan.muatan.id)
                    router.refresh()
                  }
                })
              }}
            >
              Ya, harganya benar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Harga ditolak penjaga — ditampilkan, bukan ditelan */}
      <AlertDialog open={!!galatHarga} onOpenChange={(open) => !open && setGalatHarga(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Harga tidak disimpan</AlertDialogTitle>
            <AlertDialogDescription>{galatHarga}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setGalatHarga(null)}>Mengerti</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm Bulk Action Dialog */}
      <AlertDialog open={confirmBulkAction} onOpenChange={setConfirmBulkAction}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Konfirmasi Aksi Massal</AlertDialogTitle>
            <AlertDialogDescription>
              Apakah Anda yakin ingin menerapkan <strong>{bulkActionType}</strong> pada {selected.size} produk yang dipilih?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkUpdating}>Batal</AlertDialogCancel>
            <AlertDialogAction 
              onClick={(e) => {
                e.preventDefault()
                handleBulkAction()
              }}
              disabled={isBulkUpdating}
            >
              {isBulkUpdating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Ya, Terapkan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </TooltipProvider>
  )
}
