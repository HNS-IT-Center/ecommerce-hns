export type ProductImage = {
  id: number;
  src: string;
  alt: string;
};

export type ProductCategory = {
  id: number;
  name: string;
  slug: string;
  parent: number;
  description: string;
  display: string;
  image: ProductImage | null;
  menu_order: number;
  count: number;
};

export type ProductAttribute = {
  id: number;
  name: string;
  slug: string;
  options: string[];
  variation: boolean;
};

export type Product = {
  id: number;
  name: string;
  slug: string;
  permalink: string;
  type: "simple" | "variable" | "grouped" | "external";
  status: "publish" | "draft" | "pending" | "private";
  description: string;
  short_description: string;
  sku: string;
  /**
   * Kode barang di Accurate (`products.accurate_code`), penambat ke database
   * kasir. BUKAN `sku` — keduanya kolom berbeda dengan tugas berbeda, dan
   * `accurate_code` yang dipakai seluruh join harga (lihat docs/13).
   *
   * `null` untuk produk yang belum ditautkan, dan itu keadaan normal.
   */
  accurate_code: string | null;
  date_created: string;
  date_modified: string;
  price: string;
  regular_price: string;
  sale_price: string;
  /**
   * Batas atas rentang harga produk bervariasi — `price` & `regular_price` induk
   * adalah varian TERMURAH, field ini varian TERMAHAL (harga efektif dan harga
   * normalnya). Hanya terisi untuk produk `variable` yang variannya berharga;
   * produk lain `undefined`.
   */
  price_max?: string;
  regular_price_max?: string;
  on_sale: boolean;
  date_on_sale_from_gmt: string | null;
  date_on_sale_to_gmt: string | null;
  stock_status: "instock" | "outofstock" | "onbackorder";
  stock_quantity: number | null;
  /** `primary` menandai kategori utama — jalur yang dipakai breadcrumb & URL kanonik. */
  categories: Array<{ id: number; name: string; slug: string; primary?: boolean }>;
  brands: Array<{ id: number; name: string; slug: string }>;
  images: Array<ProductImage>;
  video_url: string | null;
  attributes: Array<ProductAttribute>;
  variations: number[];
  meta_data: Array<{ id: number; key: string; value: unknown }>;
  average_rating: string;
  rating_count: number;
  total_sales: number;
};

export type ProductVariationAttribute = {
  id: number;
  name: string;
  option: string;
};

export type ProductVariation = {
  id: number;
  sku: string;
  price: string;
  regular_price: string;
  sale_price: string;
  on_sale: boolean;
  stock_status: "instock" | "outofstock" | "onbackorder";
  stock_quantity: number | null;
  attributes: Array<ProductVariationAttribute>;
  image: ProductImage | null;
};

export type GetProductsParams = {
  /**
   * `string` = slug kategori tunggal, `number` = id tunggal, `number[]` = satu
   * kategori beserta keturunannya (halaman kategori induk melistkan produk yang
   * menempel di anak-anaknya).
   */
  category?: string | number | number[] | string[];
  excludeCategory?: string | string[];
  brand?: string | string[]; // Custom if using brands taxonomy
  perPage?: number;
  page?: number;
  orderby?: "date" | "id" | "include" | "title" | "slug" | "price" | "popularity" | "rating" | "sku" | "accurate_code";
  order?: "asc" | "desc";
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  onSale?: boolean;
  featured?: boolean;
  include?: number[];
  exclude?: number[];
  attribute?: string; // slug taxonomy, mis. "pa_kapasitas-storage"
  attributeTerm?: string | number;
  /**
   * Default (tidak diisi) = hanya produk terbit, perilaku yang dibutuhkan
   * storefront. Admin memakai "any" supaya draft dan private ikut terlihat —
   * tanpa itu produk baru, yang defaultnya draft, langsung lenyap dari daftar
   * begitu dibuat.
   */
  /**
   * "active" = terbit + draft, tanpa private. Dipakai tautan "Lihat semua" dari
   * dashboard admin, yang hanya menghitung dua status itu — tanpa pilihan ini
   * daftar yang dibukanya ikut memuat produk private dan jumlahnya tidak cocok.
   */
  status?: "publish" | "draft" | "private" | "active" | "any";
  stock_status?: "instock" | "outofstock" | "onbackorder";
  /**
   * Hanya produk yang datanya belum beres — lihat `product-health.ts`. Untuk
   * produk bervariasi, yang diperiksa adalah variannya, bukan induknya.
   */
  flag?: "missing-sku" | "empty-stock" | "missing-image";
  /**
   * Menyaring menurut penambat Accurate (`products.accurate_code`).
   *
   * Terpisah dari `flag` karena bukan penanda cacat data: produk tanpa kode
   * Accurate adalah keadaan normal bagi mayoritas katalog. Dipakai staff untuk
   * melihat sisa pekerjaan penautan, bukan untuk melaporkan masalah.
   */
  accurateLink?: "linked" | "unlinked";
  /**
   * Menyaring daftar berdasarkan jenis produk. Dipakai admin untuk memisahkan
   * produk bervariasi — harga & stoknya ditentukan per varian, jadi keduanya
   * butuh perlakuan berbeda saat disunting massal.
   *
   * "variation" sengaja tidak ditawarkan: varian adalah anak yang sudah
   * tersaring `parentId: null` di daftar induk.
   */
  type?: "simple" | "variable" | "grouped" | "external";
};

export type ProductAttributeTaxonomy = {
  id: number;
  name: string;
  slug: string;
};

export type ProductAttributeTerm = {
  id: number;
  name: string;
  count: number;
};

// Payload buat create/update produk lewat admin panel. Cuma field yang
// benar-benar dipakai form admin — WooCommerce menerima jauh lebih banyak
// field opsional daripada ini.
/** Satu varian yang dikirim form admin untuk produk bertipe "variable". */
export type ProductVariationInput = {
  /** Terisi hanya untuk varian yang sudah ada; kosong berarti varian baru. */
  id?: number;
  /** Nilai atribut pembeda, mis. { WARNA: "MERAH" }. */
  attributes: Record<string, string>;
  sku?: string;
  regular_price?: string;
  sale_price?: string;
  stock_status?: "instock" | "outofstock" | "onbackorder";
  /** `null` = stok tidak dilacak per jumlah (bukan "nol"). */
  stock_quantity?: number | null;
  /** Kosong = varian ikut gambar utama induk. */
  image_url?: string | null;
};

/**
 * Satu SKU yang ditolak karena dipegang produk lain — dikirim balik bersama
 * galat 400 `/api/admin/products` supaya formulir bisa menawarkan
 * pemindahannya (`ProductInput.ambil_alih_sku`).
 */
export type SkuConflict = {
  sku: string;
  /** Nama produk atau varian yang sekarang memegangnya. */
  pemilik: string;
  varian: boolean;
  /** Kode Accurate pemegangnya sama dengan SKU ini, jadi tautannya ikut pindah. */
  kodeAccurateIkut: boolean;
};

export type ProductInput = {
  name: string;
  type?: "simple" | "variable";
  status?: "publish" | "draft" | "private";
  /** Nama atribut pembeda varian, mis. ["WARNA"]. Hanya untuk type "variable". */
  variation_attributes?: string[];
  /** Daftar varian lengkap. Varian lama yang tak ada di sini akan dihapus. */
  variations?: ProductVariationInput[];
  /**
   * Urutan pilihan per atribut pembeda, diatur staff dengan drag & drop —
   * kunci = nama atribut huruf kecil, isi = nilai berurutan. Menentukan urutan
   * tombol varian di halaman produk. Opsional: tanpa ini urutannya mengikuti
   * kemunculan pertama di daftar varian. Lihat `lib/utils/variation-value-order.ts`.
   */
  variation_value_order?: Record<string, string[]>;
  /**
   * Persetujuan eksplisit untuk menghapus seluruh varian saat produk bervariasi
   * diubah jadi `type: "simple"`. Dikirim form produk hanya setelah staff
   * melihat peringatannya di dialog konfirmasi.
   *
   * Tanpa penanda ini perubahan tipe tetap ditolak selama variannya masih ada —
   * pemanggil lain (skrip, jalur harga) tidak boleh menghapus varian hanya
   * karena mengirim `type: "simple"`.
   */
  remove_variations?: boolean;
  /**
   * Persetujuan staff untuk MEMINDAHKAN SKU yang sedang dipegang produk lain ke
   * produk ini (tombol "Pindahkan SKU ke produk ini"). Tanpa penanda ini SKU
   * yang bentrok ditolak dengan `SkuConflict[]`; dengan penanda ini SKU
   * pemegang lama dikosongkan dalam transaksi yang sama, dan Kode Accurate
   * yang sama dengan SKU itu ikut pindah. Dikirim formulir HANYA sesudah staff
   * melihat daftar bentroknya di dialog konfirmasi.
   */
  ambil_alih_sku?: boolean;
  /**
   * SKU produk ini (`products.sku`). Opsional — mayoritas katalog belum punya.
   *
   * BUKAN `accurate_code`. Keduanya sama-sama "kode barang" di mata staff, tapi
   * kolomnya berbeda dengan tugas berbeda: seluruh join harga Accurate memakai
   * `accurate_code` (docs/13), sedangkan kolom ini kode katalog web yang tampil
   * di kolom SKU daftar produk. Mengisi salah satunya tidak mengisi yang lain.
   *
   * Kolomnya unik di database, jadi string kosong dinormalkan jadi NULL saat
   * ditulis — lihat `normalizeSku` di `lib/api/woocommerce/products.ts`.
   */
  sku?: string;
  description?: string;
  short_description?: string;
  regular_price?: string;
  sale_price?: string;
  date_on_sale_to_gmt?: string;
  manage_stock?: boolean;
  stock_status?: "instock" | "outofstock" | "onbackorder";
  /** `null` = stok tidak dilacak per jumlah (bukan "nol"). */
  stock_quantity?: number | null;
  categories?: Array<{ id: number }>;
  attributes?: Array<{ name: string; options: string[]; visible?: boolean }>;
  images?: Array<{ url: string }>;
  video_url?: string | null;
  /** Nama brand apa adanya — dicocokkan/di-upsert di server, bukan id. */
  brand?: string | null;
};
