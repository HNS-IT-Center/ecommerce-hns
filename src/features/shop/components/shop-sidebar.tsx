"use client"

import { useState, useEffect, useOptimistic } from "react"
import { useSearchParams } from "next/navigation"
import { ProductCategory } from "@/types/woocommerce"
import { ChevronDown, ChevronRight, Loader2, Search } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { SheetClose } from "@/components/ui/sheet"
import type { Brand } from "@/lib/api/woocommerce/brands"
import { toggleCategorySlug } from "@/lib/utils/category-tree"
import { LiveSearch } from "./live-search"
import { useShopNavigation } from "./shop-navigation"

interface ShopSidebarProps {
  categories: ProductCategory[]
  brands?: Brand[]
  maxPriceLimit?: number
  isMobile?: boolean
  /**
   * Route tujuan saat filter berubah. Default `/shop`.
   *
   * Sidebar ini dipakai di dua route (`/shop` dan `/search`) yang keduanya
   * memakai set filter yang sama. Tanpa prop ini setiap centang filter di
   * `/search` akan melempar pembeli ke `/shop` dan keyword-nya hilang.
   */
  basePath?: string
  /**
   * Nama query param kata kunci pencarian yang harus DIPERTAHANKAN saat
   * "Hapus Filter" ditekan — `search` di `/shop`, `q` di `/search`.
   * Menghapus filter berarti membuang kategori/merek/harga, bukan membatalkan
   * pencarian yang sedang dilihat pembeli.
   */
  searchParamName?: string
}

export function ShopSidebar({
  categories,
  brands = [],
  maxPriceLimit = 100000000,
  isMobile,
  basePath = "/shop",
  searchParamName = "search",
}: ShopSidebarProps) {
  const searchParams = useSearchParams()
  const { isPending, navigate } = useShopNavigation()

  /**
   * Query yang SEDANG DIMINTA, bukan yang sudah tiba dari server.
   *
   * Centang dibaca dari sini supaya langsung berubah saat ditekan. Dulu ia
   * dibaca dari URL, sehingga centangnya baru muncul setelah halaman selesai
   * dimuat ulang — sedetik atau lebih tanpa perubahan apa pun di layar, dan
   * di ponsel terasa seperti tombolnya tidak bisa ditekan. Handler di bawah
   * juga membangun query berikutnya dari sini, jadi dua centang beruntun yang
   * cepat tidak saling menimpa.
   *
   * Nilai optimis ini kembali mengikuti URL begitu transisinya selesai.
   */
  const [optimisticQuery, setOptimisticQuery] = useOptimistic(searchParams.toString())
  const optimisticParams = new URLSearchParams(optimisticQuery)

  const currentCategories = optimisticParams.getAll("category")
  const currentBrands = optimisticParams.getAll("brand")
  const isOnSale = optimisticParams.get("onSale") === "true"

  /**
   * Akhiran id elemen untuk salinan di sheet mobile.
   *
   * Halaman katalog merender sidebar ini DUA kali — sekali di sidebar desktop
   * (hanya disembunyikan CSS di ponsel, tetap ada di DOM) dan sekali di sheet
   * filter mobile. Dengan id yang sama, `<label htmlFor="cat-113">` di sheet
   * menunjuk ke checkbox DESKTOP yang tersembunyi, karena id pertama yang
   * menang: menekan nama kategori di ponsel mencentang salinan yang tidak
   * terlihat, dan centang di sheet baru muncul setelah halaman selesai dimuat.
   *
   * Akhiran, bukan awalan, supaya selector baseline `input[id^="cat-"]` di
   * catatan bawah tetap berlaku.
   */
  const idSuffix = isMobile ? "-m" : ""

  /** Ganti query: centang langsung berubah, halaman dimuat di belakangnya. */
  const pushParams = (params: URLSearchParams) => {
    const query = params.toString()
    navigate(query ? `${basePath}?${query}` : basePath, () => setOptimisticQuery(query))
  }

  const [categorySearch, setCategorySearch] = useState("")
  const [brandSearch, setBrandSearch] = useState("")
  
  const initialMin = Number(searchParams.get("minPrice")) || 0
  const initialMax = Number(searchParams.get("maxPrice")) || maxPriceLimit
  const [localPriceRange, setLocalPriceRange] = useState([initialMin, initialMax])

  const [expandedCats, setExpandedCats] = useState<Record<number, boolean>>({})

  // Independent custom accordion states (all true by default)
  const [openSections, setOpenSections] = useState({
    category: true,
    brand: true,
    price: true,
    other: true
  })

  const toggleSection = (section: keyof typeof openSections) => {
    setOpenSections(prev => ({ ...prev, [section]: !prev[section] }))
  }

  /**
   * DUA EFEK DI BERKAS INI SENGAJA DIKECUALIKAN dari `set-state-in-effect` dan
   * `exhaustive-deps` — keputusan sadar 13 Agustus 2026, bukan aturan yang
   * dilewatkan karena merepotkan.
   *
   * **Alasannya riwayat berkas ini.** Perbaikan sejenis pernah dilakukan di
   * sini dan MENGUBAH PERILAKU tanpa disengaja (lihat `PRE-DEPLOY-CHECKLIST.md`,
   * batch 13 Juli 2026): kategori auto-expand yang sebelumnya memaksa dirinya
   * selalu terbuka, berubah jadi bisa ditutup manual. Waktu itu kebetulan
   * justru perbaikan — tapi ia terjadi tanpa ada yang merencanakannya.
   *
   * Perilaku yang berlaku HARI INI sudah benar dan sengaja. Menukarnya demi
   * satu angka lint bukan pertukaran yang sepadan, apalagi selama repo ini
   * belum punya uji otomatis yang menjaganya (lihat task "Pasang test suite").
   *
   * **REKAMAN BASELINE — inilah yang wajib dijaga.** Diukur 13 Agustus 2026
   * lewat Playwright dengan selector spesifik (`input[id^="cat-"]` untuk
   * centang, ikon `chevron-down`/`chevron-right` untuk buka/tutup):
   *
   *   A. `/shop` polos
   *      → 0 tercentang, 6 grup terbuka, 6 tertutup
   *   B. `/shop?category=komponen-pc-nb` (kategori INDUK)
   *      → `cat-4` tercentang, 6 terbuka (tidak berubah)
   *   C. `/shop?category=komponen-pc-nb-motherboard` (kategori ANAK)
   *      → `cat-5` tercentang, 7 terbuka — INDUKNYA AUTO-EXPAND
   *   D. `/shop?minPrice=1000000&maxPrice=5000000`
   *      → 0 tercentang, 6 terbuka; slider mengikuti nilai URL
   *   E. Klik tombol chevron pada grup yang auto-expand (`cat-4`)
   *      → ikon berubah `chevron-down` → `chevron-right`
   *      → artinya AUTO-EXPAND BISA DITUTUP MANUAL. Ini perilaku yang paling
   *        rawan hilang; kalau setelah perubahan grupnya memaksa terbuka lagi,
   *        itu kemunduran ke bug lama.
   *
   *   0 error konsol di seluruh skenario.
   *
   * Catatan cara menguji: JANGAN menyimpulkan dari hitungan total grup terbuka.
   * Menutup satu grup bisa memunculkan grup lain sehingga totalnya kebetulan
   * sama (sempat terbaca "7 → 7" dan tampak seperti tidak bisa ditutup).
   * Periksa ikon pada TOMBOL SPESIFIK milik kategori yang bersangkutan.
   *
   * Kalau suatu saat aturan ini mau ditegakkan di sini, syaratnya: uji otomatis
   * untuk kelima skenario di atas ada lebih dulu.
   */

  // Auto-expand the parent of the currently selected child categories.
  // Sengaja membaca URL, bukan `currentCategories` yang optimis — efek ini
  // dijaga baseline di atas dan tidak ikut diubah.
  const urlCategories = searchParams.getAll("category")
  const currentCategoriesStr = urlCategories.join(",")
  useEffect(() => {
    const parentIdsToExpand: Record<number, boolean> = {}
    urlCategories.forEach(slug => {
      const cat = categories.find(c => c.slug === slug)
      if (cat && cat.parent !== 0) {
        parentIdsToExpand[cat.parent] = true
      }
    })
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lihat catatan di atas
    setExpandedCats(prev => {
      let hasChanges = false
      const next = { ...prev }
      for (const id in parentIdsToExpand) {
        if (!next[id]) {
          next[id] = true
          hasChanges = true
        }
      }
      return hasChanges ? next : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lihat catatan di atas
  }, [categories, currentCategoriesStr])

  const handleCategoryChange = (slug: string, checked: boolean) => {
    const params = new URLSearchParams(optimisticQuery)
    params.delete("page")
    // Mencentang anak melepas induknya (dan sebaliknya) — tanpa itu induk yang
    // sudah tercentang menelan pilihan anaknya dan hasilnya tidak berubah.
    params.delete("category")
    toggleCategorySlug(currentCategories, slug, checked, categories).forEach(c => {
      params.append("category", c)
    })
    pushParams(params)
  }

  const handleBrandChange = (slug: string, checked: boolean) => {
    const params = new URLSearchParams(optimisticQuery)
    params.delete("page")
    if (checked) {
      if (!currentBrands.includes(slug)) params.append("brand", slug)
    } else {
      params.delete("brand")
      currentBrands.forEach(b => {
        if (b !== slug) params.append("brand", b)
      })
    }
    pushParams(params)
  }

  const handleOnSaleChange = (checked: boolean) => {
    const params = new URLSearchParams(optimisticQuery)
    params.delete("page")
    if (checked) params.set("onSale", "true")
    else params.delete("onSale")
    pushParams(params)
  }

  const handlePriceCommit = () => {
    const params = new URLSearchParams(optimisticQuery)
    params.delete("page")
    if (localPriceRange[0] > 0) params.set("minPrice", localPriceRange[0].toString())
    else params.delete("minPrice")
    
    if (localPriceRange[1] < maxPriceLimit) params.set("maxPrice", localPriceRange[1].toString())
    else params.delete("maxPrice")

    pushParams(params)
  }

  // Reset local state if external URL changes
  useEffect(() => {
    const currentMin = Number(searchParams.get("minPrice")) || 0
    const currentMax = Number(searchParams.get("maxPrice")) || maxPriceLimit
    if (currentMin !== localPriceRange[0] || currentMax !== localPriceRange[1]) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lihat catatan di atas
      setLocalPriceRange([currentMin, currentMax])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lihat catatan di atas
  }, [searchParams, maxPriceLimit])

  const clearFilters = () => {
    // Kata kunci pencarian bukan filter — ia konteks halaman yang sedang
    // dilihat pembeli. Membuangnya di sini akan mengosongkan hasil `/search`.
    const keyword = optimisticParams.get(searchParamName)
    const params = new URLSearchParams()
    if (keyword) params.set(searchParamName, keyword)
    pushParams(params)
  }

  const toggleExpand = (id: number) => {
    setExpandedCats(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const filteredBrands = brands.filter(b => b.name.toLowerCase().includes(brandSearch.toLowerCase()))
  
  const rootCategories = categories.filter(c => c.parent === 0)
  const getChildren = (parentId: number) => categories.filter(c => c.parent === parentId)

  const isCatVisible = (cat: ProductCategory) => {
    if (!categorySearch) return true
    const searchLow = categorySearch.toLowerCase()
    if (cat.name.toLowerCase().includes(searchLow)) return true
    const children = getChildren(cat.id)
    return children.some(child => child.name.toLowerCase().includes(searchLow))
  }

  const formatIDR = (val: number) => {
    return new Intl.NumberFormat('id-ID').format(val)
  }
  
  const parseIDR = (val: string) => {
    const numbers = val.replace(/[^0-9]/g, "")
    return numbers ? parseInt(numbers, 10) : 0
  }

  /**
   * Di desktop sidebar ini berdiri sebagai kotak putih sendiri (pola mockup
   * Shop, Desember 2026): judul + "Hapus Filter" di kepala kotak, tiap bagian
   * dipisah garis tipis dengan padding di dalam kotak. Di mobile ia hidup di
   * dalam sheet yang sudah punya wadahnya sendiri, jadi tampilannya tidak
   * diubah. Yang berbeda HANYA kelas — isi dan perilaku tiap bagian sama.
   */
  const section = isMobile ? "border-b border-border pb-6 mb-6" : "border-b border-border px-5 py-4"
  const lastSection = isMobile ? "pb-6 mb-6" : "px-5 py-4"

  return (
    <div className={isMobile ? "flex flex-col pb-10" : "flex flex-col rounded-2xl border border-border bg-card"}>
      {isMobile ? (
        <div className="flex items-center justify-between mb-4 border-b border-border pb-4">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            Filters
            {isPending && <Loader2 className="h-4 w-4 animate-spin text-brand-green" aria-label="Memuat hasil" />}
          </h2>
          <button
            onClick={clearFilters}
            className="text-sm font-semibold text-sale-red hover:underline transition-all"
          >
            Hapus Filter
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="flex items-center gap-2 text-[15px] font-extrabold">
            Filter
            {isPending && <Loader2 className="h-4 w-4 animate-spin text-brand-green" aria-label="Memuat hasil" />}
          </h2>
          <button
            onClick={clearFilters}
            className="text-sm font-semibold text-sale-red hover:underline transition-all"
          >
            Hapus Filter
          </button>
        </div>
      )}

      <div className="flex flex-col w-full">
        {/* Kata Kunci — HANYA di mobile.

            Di mobile kotak pencarian di atas grid disembunyikan: ia tergulung
            hilang begitu pembeli menelusuri produk, sehingga menyaring hasil
            berarti menggulung jauh ke atas dulu. Satu-satunya kontrol
            penyaringan yang selalu terjangkau sambil menggulung adalah
            gelembung filter yang `fixed` di kanan bawah — jadi kata kuncinya
            ikut pindah ke dalam sini.

            Di desktop blok ini TIDAK dirender: kotak di atas grid masih ada di
            sana, dan menampilkan dua kotak yang menulis parameter yang sama
            persis dalam satu layar cuma membingungkan.

            Catatan: "Hapus Filter" di atas sengaja TIDAK mengosongkan kotak
            ini — lihat `clearFilters`. Kata kunci adalah konteks halaman yang
            sedang dilihat pembeli, bukan salah satu penyaring; di `/search` ia
            bahkan jadi judul halamannya. Itu sebabnya blok ini diberi tombol
            kosongkan sendiri. */}
        {isMobile && (
          <div className="border-b border-border pb-6 mb-6">
            <h3 className="text-base font-bold text-foreground mb-3">Kata Kunci</h3>
            <LiveSearch
              basePath={basePath}
              paramName={searchParamName}
              placeholder="Cari di dalam hasil..."
              fullWidth
              inputClassName="border-field-border bg-field"
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Menyaring hasil yang sedang tampil, tanpa membatalkan filter di bawah.
            </p>
          </div>
        )}

        {/* Kategori Filter */}
        <div className={section}>
          <button 
            onClick={() => toggleSection("category")}
            className="flex w-full items-center justify-between group py-1 mb-2"
          >
            <h3 className="text-base font-bold text-foreground group-hover:text-brand-green transition-colors">Kategori</h3>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${openSections.category ? 'rotate-180' : ''}`} />
          </button>
          
          {openSections.category && (
            <div className="pt-2 animate-in fade-in slide-in-from-top-1">
              <div className="relative mb-3">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input 
                  placeholder="Cari kategori..." 
                  value={categorySearch}
                  onChange={e => setCategorySearch(e.target.value)}
                  className="pl-9 h-9 border-field-border bg-field" 
                />
              </div>

              <div className="flex flex-col max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                {rootCategories.filter(isCatVisible).map(cat => {
                  const children = getChildren(cat.id)
                  const hasChildren = children.length > 0
                  const forceExpand = categorySearch && children.some(child => child.name.toLowerCase().includes(categorySearch.toLowerCase()))
                  const isExpanded = expandedCats[cat.id] || forceExpand

                  return (
                    <div key={cat.id} className="flex flex-col mb-1 pb-1">
                      <div className="flex items-center justify-between py-1.5 group">
                        <div className="flex items-center space-x-2">
                          <Checkbox 
                            id={`cat-${cat.id}${idSuffix}`} 
                            checked={currentCategories.includes(cat.slug)}
                            onCheckedChange={(checked) => handleCategoryChange(cat.slug, !!checked)}
                          />
                          <label 
                            htmlFor={`cat-${cat.id}${idSuffix}`}
                            className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer text-foreground/90 hover:text-brand-green transition-colors"
                          >
                            {cat.name}
                          </label>
                        </div>
                        
                        {hasChildren && (
                          <button 
                            onClick={() => toggleExpand(cat.id)}
                            className="p-1 rounded-md hover:bg-muted text-muted-foreground transition-all"
                          >
                            {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        )}
                      </div>
                      
                      {hasChildren && isExpanded && (
                        <div className="ml-6 flex flex-col space-y-2 mt-1 mb-2">
                          {children.filter(child => !categorySearch || child.name.toLowerCase().includes(categorySearch.toLowerCase())).map(child => (
                            <div key={child.id} className="flex items-center space-x-2 py-1">
                              <Checkbox 
                                id={`cat-${child.id}${idSuffix}`} 
                                checked={currentCategories.includes(child.slug)}
                                onCheckedChange={(checked) => handleCategoryChange(child.slug, !!checked)}
                              />
                              <label 
                                htmlFor={`cat-${child.id}${idSuffix}`}
                                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer text-muted-foreground hover:text-brand-green transition-colors"
                              >
                                {child.name}
                              </label>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* Brand Filter */}
        {brands.length > 0 && (
          <div className={section}>
            <button 
              onClick={() => toggleSection("brand")}
              className="flex w-full items-center justify-between group py-1 mb-2"
            >
              <h3 className="text-base font-bold text-foreground group-hover:text-brand-green transition-colors">Merek</h3>
              <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${openSections.brand ? 'rotate-180' : ''}`} />
            </button>
            
            {openSections.brand && (
              <div className="pt-2 animate-in fade-in slide-in-from-top-1">
                <div className="relative mb-3">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input 
                    placeholder="Cari merek..." 
                    value={brandSearch}
                    onChange={e => setBrandSearch(e.target.value)}
                    className="pl-9 h-9 border-field-border bg-field" 
                  />
                </div>

                <div className="flex flex-col max-h-[250px] overflow-y-auto pr-2 space-y-3 custom-scrollbar">
                  {filteredBrands.map(brand => (
                    <div key={brand.id} className="flex items-center space-x-2">
                      <Checkbox 
                        id={`brand-${brand.id}${idSuffix}`} 
                        checked={currentBrands.includes(brand.slug)}
                        onCheckedChange={(checked) => handleBrandChange(brand.slug, !!checked)}
                      />
                      <label 
                        htmlFor={`brand-${brand.id}${idSuffix}`}
                        className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer text-foreground/90 hover:text-brand-green transition-colors"
                      >
                        {brand.name}
                      </label>
                    </div>
                  ))}
                  {filteredBrands.length === 0 && (
                    <p className="text-sm text-muted-foreground italic">Merek tidak ditemukan.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Harga Filter */}
        <div className={section}>
          <button 
            onClick={() => toggleSection("price")}
            className="flex w-full items-center justify-between group py-1 mb-2"
          >
            <h3 className="text-base font-bold text-foreground group-hover:text-brand-green transition-colors">Harga</h3>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${openSections.price ? 'rotate-180' : ''}`} />
          </button>
          
          {openSections.price && (
            <div className="pt-2 flex flex-col gap-3 animate-in fade-in slide-in-from-top-1">
              <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-medium">Rp</span>
                  <Input 
                    className="pl-10 h-10 border-field-border bg-field" 
                    value={localPriceRange[0] === 0 ? "" : formatIDR(localPriceRange[0])}
                    onBlur={handlePriceCommit}
                    onKeyDown={(e) => e.key === 'Enter' && handlePriceCommit()}
                    onChange={(e) => {
                      const val = parseIDR(e.target.value)
                      setLocalPriceRange([val, localPriceRange[1]])
                    }}
                    placeholder="Harga Minimum"
                  />
              </div>
              <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-medium">Rp</span>
                  <Input 
                    className="pl-10 h-10 border-field-border bg-field" 
                    value={localPriceRange[1] === maxPriceLimit ? "" : formatIDR(localPriceRange[1])}
                    onBlur={handlePriceCommit}
                    onKeyDown={(e) => e.key === 'Enter' && handlePriceCommit()}
                    onChange={(e) => {
                      const val = parseIDR(e.target.value)
                      setLocalPriceRange([localPriceRange[0], val])
                    }}
                    placeholder="Harga Maksimum"
                  />
              </div>
            </div>
          )}
        </div>

        {/* Promo Filter */}
        <div className={lastSection}>
          <button 
            onClick={() => toggleSection("other")}
            className="flex w-full items-center justify-between group py-1 mb-2"
          >
            <h3 className="text-base font-bold text-foreground group-hover:text-brand-green transition-colors">Lainnya</h3>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${openSections.other ? 'rotate-180' : ''}`} />
          </button>
          
          {openSections.other && (
            <div className="pt-2 animate-in fade-in slide-in-from-top-1">
              <div className="flex items-center space-x-2 group">
                <Checkbox 
                  id={`onSale${idSuffix}`} 
                  checked={isOnSale}
                  onCheckedChange={(checked) => handleOnSaleChange(!!checked)}
                />
                <label 
                  htmlFor={`onSale${idSuffix}`}
                  className="text-sm font-bold text-sale-red group-hover:text-red-600 leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer"
                >
                  Hanya Tampilkan Promo
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
      
      {/* Filter sudah berlaku saat dicentang — tombol ini hanya menutup sheet
          supaya pembeli melihat hasilnya.

          `SheetClose`, bukan Escape palsu ke `document` seperti dulu — itu
          menutup lapisan apa pun yang kebetulan mendengarkan Escape, bukan
          sheet ini secara khusus.

          Tetap bisa ditekan saat hasil masih dimuat: sheet tertutup, navigasinya
          jalan terus (lihat `keepHistoryEntryOnClose` di `ShopFilterBubble`),
          dan grid menampilkan "Memuat produk…" (`ShopResultsPending`). */}
      {isMobile && (
        <div className="mt-2">
          <SheetClose
            render={
              <button
                type="button"
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-green py-3 font-bold text-white shadow-md transition-colors hover:bg-brand-green/90"
              />
            }
          >
            {isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isPending ? "Memuat hasil…" : "Terapkan Filter"}
          </SheetClose>
        </div>
      )}
    </div>
  )
}
