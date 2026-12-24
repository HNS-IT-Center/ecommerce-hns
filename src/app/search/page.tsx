import type { Metadata } from "next"
import { Header } from "@/components/layout/header"
import { Footer } from "@/components/layout/footer"
import { Breadcrumb } from "@/components/seo/breadcrumb"
import { ShopSidebar } from "@/features/shop/components/shop-sidebar"
import { ShopPagination } from "@/features/shop/components/shop-pagination"
import { ShopSort } from "@/features/shop/components/shop-sort"
import { LiveSearch } from "@/features/shop/components/live-search"
import { ProductCard } from "@/components/ui/product-card"
import { getCategories } from "@/lib/api/woocommerce/categories"
import { getProductsPaginated } from "@/lib/api/woocommerce/products"
import { getAvailableBrands } from "@/lib/api/woocommerce/brands"
import { getPrisma } from "@/lib/prisma/client"
import { mapWooProductToUI } from "@/lib/api/woocommerce/mapper"
import { getStockDisplayMode } from "@/lib/api/stock-display"
import { resolveCategoryFilterIds } from "@/lib/utils/category-tree"
import { ShopFilterBubble } from "@/features/shop/components/shop-filter-bubble"
import { ShopNavigationProvider, ShopResultsPending } from "@/features/shop/components/shop-navigation"
import { SearchEmptyState } from "@/features/search/components/search-empty-state"
import { countActiveShopFilters } from "@/lib/utils/shop-filters"
import { env } from "@/config/env"
import type { GetProductsParams } from "@/types/woocommerce"

const PER_PAGE = 30

/**
 * Halaman ini memakai `q` (bukan `search` seperti `/shop`) karena URL
 * `/search?q=` sudah dipakai di banyak tempat: header search bar, dropdown
 * hasil pencarian, dan `SearchAction` schema.org di `layout.tsx`. Mengganti
 * namanya akan memutus semua itu, termasuk tautan yang sudah beredar.
 */
const SEARCH_PARAM = "q"

type SearchPageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

const ORDERBY_VALUES = ["date", "id", "include", "title", "slug", "price", "popularity", "rating", "sku"] as const
type OrderBy = NonNullable<GetProductsParams["orderby"]>

function parseOrderBy(value: string | string[] | undefined): OrderBy | undefined {
  return typeof value === "string" && (ORDERBY_VALUES as readonly string[]).includes(value)
    ? (value as OrderBy)
    : undefined
}

function parseOrder(value: string | string[] | undefined): "asc" | "desc" | undefined {
  return value === "asc" || value === "desc" ? value : undefined
}

export async function generateMetadata({ searchParams }: SearchPageProps): Promise<Metadata> {
  const resolved = await searchParams
  const q = typeof resolved[SEARCH_PARAM] === "string" ? resolved[SEARCH_PARAM] : ""

  return {
    title: q ? `Hasil Pencarian: "${q}"` : "Pencarian",
    // Halaman hasil pencarian tidak perlu di-index Google (thin/duplicate content).
    robots: { index: false, follow: true },
  }
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const resolvedParams = await searchParams

  const rawQuery = resolvedParams[SEARCH_PARAM]
  const q = typeof rawQuery === "string" ? rawQuery.trim() : ""

  const onSale = resolvedParams.onSale === "true"
  const requestedPage = Number(resolvedParams.page)
  const page = requestedPage > 0 ? requestedPage : 1

  const minPrice = resolvedParams.minPrice ? Number(resolvedParams.minPrice) : undefined
  const maxPrice = resolvedParams.maxPrice ? Number(resolvedParams.maxPrice) : undefined
  const orderby = parseOrderBy(resolvedParams.orderby)
  const order = parseOrder(resolvedParams.order)
  const brand = resolvedParams.brand

  const [categories, maxPriceAgg] = await Promise.all([
    getCategories({ hideEmpty: true, perPage: 500 }),
    getPrisma().product.aggregate({ _max: { regularPrice: true } }),
  ])

  const maxPriceLimit = maxPriceAgg._max.regularPrice ? Number(maxPriceAgg._max.regularPrice) : 100000000

  // Aturan yang sama dengan `/shop` — lihat `resolveCategoryFilterIds`.
  const categoryIds = resolvedParams.category
    ? resolveCategoryFilterIds(
        Array.isArray(resolvedParams.category) ? resolvedParams.category : [resolvedParams.category],
        categories,
      )
    : undefined

  /**
   * Sama seperti `/shop`: dihitung setelah `categoryIds` supaya facet merek
   * memakai kategori beserta keturunannya, dan ikut menyaring dari kata kunci
   * yang sedang aktif.
   */
  const brands = await getAvailableBrands({
    category: categoryIds,
    search: q || undefined,
    minPrice,
    maxPrice,
    onSale,
    brand,
  })

  /**
   * Tanpa kata kunci, halaman ini menampilkan katalog seperti `/shop` — BUKAN
   * daftar kosong.
   *
   * Sebelumnya `q` kosong memaksa hasilnya jadi array kosong, sementara
   * sidebar kategori/merek/harga tetap digambar. Pelanggan yang menghapus kata
   * kuncinya, atau yang mencentang kategori dari halaman ini, melihat filter
   * yang tampak bisa ditekan tapi tidak pernah menghasilkan apa pun. Filternya
   * memang berfungsi; yang tidak ada cuma produk untuk disaring.
   */
  const { products: wooProducts, totalPages, total } = await getProductsPaginated({
    search: q || undefined,
    category: categoryIds,
    brand,
    onSale,
    minPrice,
    maxPrice,
    orderby,
    order,
    page,
    perPage: PER_PAGE,
  })

  const stockDisplayMode = await getStockDisplayMode()
  const products = wooProducts.map((p) => mapWooProductToUI(p, stockDisplayMode))

  const basePathParams = new URLSearchParams()
  if (q) basePathParams.set(SEARCH_PARAM, q)
  if (resolvedParams.category) {
    const cats = Array.isArray(resolvedParams.category) ? resolvedParams.category : [resolvedParams.category]
    cats.forEach((c) => basePathParams.append("category", c))
  }
  if (resolvedParams.brand) {
    const brs = Array.isArray(resolvedParams.brand) ? resolvedParams.brand : [resolvedParams.brand]
    brs.forEach((b) => basePathParams.append("brand", b))
  }
  if (onSale) basePathParams.set("onSale", "true")
  if (minPrice) basePathParams.set("minPrice", minPrice.toString())
  if (maxPrice) basePathParams.set("maxPrice", maxPrice.toString())
  if (orderby) basePathParams.set("orderby", orderby)
  if (order) basePathParams.set("order", order)

  const basePath = basePathParams.toString() ? `/search?${basePathParams.toString()}` : "/search"

  const activeFilterCount = countActiveShopFilters(resolvedParams)

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <Header />
      <Breadcrumb
        items={[
          { label: "Beranda", href: "/" },
          { label: "Katalog", href: "/shop" },
          { label: q ? `Hasil Pencarian: "${q}"` : "Pencarian" },
        ]}
      />
      <main className="min-h-content flex-1 bg-muted/20 py-8 relative">
        {/* Status "sedang memuat" bersama untuk filter, urutan, kata kunci,
            grid, dan gelembung mobile — lihat `shop-navigation.tsx`. */}
        <ShopNavigationProvider>
          <div className="container mx-auto px-4 md:px-6">
            <div className="mb-8">
              <h1 className="text-3xl font-extrabold tracking-tight">
                {q ? `Hasil Pencarian: "${q}"` : "Pencarian"}
              </h1>
              {/* Jumlahnya dicetak juga saat kata kunci kosong: halaman itu
                  sekarang berisi katalog, bukan layar tunggu. */}
              <div className="mt-2 text-sm text-muted-foreground">
                {`Menampilkan ${products.length} dari total ${total} produk`}
              </div>
            </div>

            <div className="flex flex-col gap-8 md:flex-row">
              {/* Sidebar Desktop */}
              <div className="hidden w-72 shrink-0 md:block">
                <div className="pb-8">
                  <ShopSidebar
                    categories={categories}
                    brands={brands}
                    maxPriceLimit={maxPriceLimit}
                    basePath="/search"
                    searchParamName={SEARCH_PARAM}
                  />
                </div>
              </div>

              {/* Product Grid Area */}
              <div className="flex-1 flex flex-col">
                {/* Bilah alat: kotak cari + urutan dalam satu kotak putih. Baru
                    sebaris mulai `xl`; di bawahnya ruang di samping sidebar tidak
                    cukup untuk keduanya, jadi urutan turun ke baris kedua. */}
                <div className="mb-6 flex w-full flex-col gap-3 rounded-2xl border border-border bg-card p-3 xl:flex-row xl:items-center">
                  {/* Sama seperti `/shop`: hanya dari `md` ke atas. Di mobile
                      kotak ini tergulung hilang, dan perannya diambil kotak
                      "Kata Kunci" di dalam sheet filter yang gelembungnya
                      `fixed`. Kata kunci yang aktif tetap terlihat di mobile
                      karena halaman ini sudah memakainya sebagai judul. */}
                  <div className="hidden min-w-0 md:block xl:flex-1">
                    <LiveSearch basePath="/search" paramName={SEARCH_PARAM} fullWidth inputClassName="h-10 rounded-xl border-field-border bg-field" />
                  </div>
                  <div className="min-w-0 xl:ml-auto">
                    <ShopSort basePath="/search" />
                  </div>
                </div>

                <ShopResultsPending>
                  {products.length > 0 ? (
                    <>
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 xl:gap-6">
                        {products.map((product) => (
                          <ProductCard key={product.id} product={product} />
                        ))}
                      </div>
                      <ShopPagination currentPage={page} totalPages={totalPages} basePath={basePath} />
                    </>
                  ) : (
                    <SearchEmptyState
                      query={q}
                      filters={{ category: categoryIds, brand, onSale, minPrice, maxPrice }}
                      hasActiveFilters={activeFilterCount > 0}
                      whatsappNumber={env.NEXT_PUBLIC_WHATSAPP_CS_NUMBER}
                    />
                  )}
                </ShopResultsPending>
              </div>
            </div>
          </div>

          {/* Mobile Filter Bubble Overlay */}
          <ShopFilterBubble
            categories={categories}
            brands={brands}
            maxPriceLimit={maxPriceLimit}
            basePath="/search"
            searchParamName={SEARCH_PARAM}
            activeFilterCount={activeFilterCount}
          />
        </ShopNavigationProvider>
      </main>
      <Footer />
    </div>
  )
}
