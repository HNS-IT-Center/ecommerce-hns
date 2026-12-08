import { revalidateTag, unstable_cache } from "next/cache";
import { ProductSource, ProductStatus, ProductType, StockStatus, type Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma/client";
import { kabariWebData, kodeAccurateProdukDanVarian } from "@/lib/api/hns-data/kabar-tautan";
import { enqueueProductSync } from "@/lib/sync/enqueue";
import { prismaProductToWoo, productInclude, STOCK_STATUS_TO_WOO } from "./db-mapper";
import type {
  Product,
  GetProductsParams,
  ProductVariation,
  ProductAttributeTaxonomy,
  ProductAttributeTerm,
  ProductInput,
  SkuConflict,
} from "@/types/woocommerce";
import { tautkanKode } from "@/lib/api/accurate/price-table";
import { decodeHtmlEntities } from "@/lib/utils/html";
import { normalizeAttributeName } from "@/lib/utils/attribute-name";
import {
  distinctVariationValues,
  orderVariationValues,
  parseVariationValueOrder,
  variationValueOrderKey,
} from "@/lib/utils/variation-value-order";
import { CategoryOperationError } from "./categories";
import { ACTIVE_PRODUCT_STATUSES, parentFlagWhere } from "./product-health";

/**
 * Nolkan harga obral yang masa berlakunya sudah lewat.
 *
 * Sengaja dijalankan DI SINI, bukan hanya di dalam `prismaProductToWoo`: mapper
 * itu dipanggil di dalam `unstable_cache`, jadi "sekarang" yang dilihatnya adalah
 * saat entri cache dibuat — obral yang berakhir tengah hari masih akan tampil
 * diskon sampai cache-nya kedaluwarsa (300-600 detik kemudian). `decodeProduct`
 * berjalan di luar cache pada setiap permintaan, sehingga di sinilah tanggalnya
 * benar-benar akurat. Operasinya idempoten, aman walau mapper sudah menolkannya.
 */
function applySaleExpiry(product: Product): Product {
  if (!product.sale_price || !product.date_on_sale_to_gmt) return product;
  if (new Date(product.date_on_sale_to_gmt).getTime() > Date.now()) return product;

  return {
    ...product,
    sale_price: "",
    on_sale: false,
    price: product.regular_price,
    price_max: product.regular_price_max,
  };
}

function decodeProduct(product: Product): Product {
  const withPricing = applySaleExpiry(product);
  return {
    ...withPricing,
    name: decodeHtmlEntities(withPricing.name),
    categories: withPricing.categories?.map((c) => ({ ...c, name: decodeHtmlEntities(c.name) })),
    brands: withPricing.brands?.map((b) => ({ ...b, name: decodeHtmlEntities(b.name) })),
  };
}

const STATUS_FROM_PARAM = {
  publish: ProductStatus.PUBLISHED,
  draft: ProductStatus.DRAFT,
  private: ProductStatus.PRIVATE,
} as const;

const STOCK_STATUS_FROM_PARAM = {
  instock: StockStatus.INSTOCK,
  outofstock: StockStatus.OUTOFSTOCK,
  onbackorder: StockStatus.ONBACKORDER,
} as const;

const TYPE_FROM_PARAM = {
  simple: ProductType.SIMPLE,
  variable: ProductType.VARIABLE,
  grouped: ProductType.GROUPED,
  external: ProductType.EXTERNAL,
} as const;

/**
 * Diekspor supaya daftar merek di sidebar toko bisa dihitung dari kondisi yang
 * PERSIS SAMA dengan daftar produknya (lihat `getAvailableBrands` di
 * `brands.ts`). Kalau facet itu menyusun where-nya sendiri, keduanya akan
 * berbeda diam-diam begitu suatu saat ada filter baru ditambahkan di sini.
 */
export function buildPrismaWhere(params: GetProductsParams): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = {
    parentId: null, // Only fetch parent products by default for listing
  };

  // Storefront hanya boleh melihat produk terbit, jadi itu tetap defaultnya.
  // Admin melewatkan "any" supaya draft & private ikut terbawa.
  if (params.status === "active") {
    where.status = { in: ACTIVE_PRODUCT_STATUSES };
  } else if (params.status !== "any") {
    where.status = STATUS_FROM_PARAM[params.status ?? "publish"];
  }

  if (params.category) {
    // Daftar id dipakai halaman kategori induk: satu kategori beserta seluruh
    // keturunannya. Tanpa cabang ini daftar tersebut jatuh ke pencocokan slug
    // dan tidak pernah cocok dengan apa pun.
    if (Array.isArray(params.category)) {
      if (params.category.length > 0) {
        if (typeof params.category[0] === 'number') {
          where.categories = { some: { categoryId: { in: params.category as number[] } } };
        } else {
          where.categories = { some: { category: { slug: { in: params.category as string[] } } } };
        }
      }
    } else if (typeof params.category === 'string') {
      where.categories = { some: { category: { slug: params.category } } };
    } else {
      where.categories = { some: { categoryId: params.category } };
    }
  }

  if (params.excludeCategory) {
    const excludes = Array.isArray(params.excludeCategory) ? params.excludeCategory : [params.excludeCategory];
    // If where.categories doesn't exist, initialize it
    where.categories = where.categories || {};
    // Ensure we don't match any of the excluded category slugs
    where.categories.none = { category: { slug: { in: excludes } } };
  }

  if (params.brand) {
    if (Array.isArray(params.brand)) {
      if (params.brand.length > 0) {
        where.brand = { slug: { in: params.brand } };
      }
    } else {
      where.brand = { slug: params.brand };
    }
  }

  if (params.search) {
    const searchTerms = params.search.trim().split(/\s+/).filter(Boolean);
    if (searchTerms.length > 0) {
      // Tiap kata dicari ke nama, SKU, brand, DAN kategori — bukan ke nama saja.
      //
      // Alasannya: pelanggan mengetik jenis barang lalu mereknya ("laptop
      // lenovo", "mouse rexus"), padahal jenis barang itu justru jarang ada di
      // nama produk — "Lenovo LOQ 15IRX9" tidak memuat kata "laptop", kata itu
      // ada di kategorinya. Dengan pencocokan nama saja kombinasi paling wajar
      // yang diketik orang malah tidak menghasilkan apa-apa.
      //
      // Struktur OR-di-dalam-AND penting: antar kata tetap AND (tiap kata wajib
      // cocok di suatu tempat) sehingga menambah kata tetap MEMPERSEMPIT hasil.
      // Kalau seluruhnya dijadikan OR, "laptop lenovo" akan mengembalikan semua
      // laptop ditambah semua produk Lenovo — kebalikan dari yang dimaksud.
      //
      // Deskripsi sengaja TIDAK diikutkan: kata umum seperti "gaming" muncul di
      // ratusan deskripsi dan akan menenggelamkan hasil yang benar-benar relevan.
      where.AND = [
        ...(where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : []),
        ...searchTerms.map(term => ({
          OR: [
            { name: { contains: term } },
            { sku: { contains: term } },
            { brand: { name: { contains: term } } },
            { categories: { some: { category: { name: { contains: term } } } } },
          ],
        }))
      ];
    }
  }

  if (params.onSale) {
    // Harus ikut memeriksa tanggal berakhir, bukan cuma "salePrice terisi".
    // Kolom sale_price sengaja tidak dikosongkan saat masa obral lewat (lihat
    // catatan di schema.prisma), jadi tanpa syarat tanggal di sini produk yang
    // obralnya sudah berakhir tetap muncul di daftar "sedang diskon" padahal
    // halaman produknya sudah menampilkan harga normal.
    where.salePrice = { not: null };
    where.AND = [
      ...(where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : []),
      { OR: [{ saleEndDate: null }, { saleEndDate: { gt: new Date() } }] },
    ];
  }

  if (params.featured) {
    where.featured = true;
  }

  // Sebelumnya `stock_status` diteruskan pemanggil tapi tidak pernah dibaca di
  // sini, sehingga filter "Stok Kosong" di admin tidak menyaring apa pun —
  // daftar tetap menampilkan seluruh produk.
  if (params.stock_status) {
    where.stockStatus = STOCK_STATUS_FROM_PARAM[params.stock_status];
  }

  if (params.type) {
    where.type = TYPE_FROM_PARAM[params.type];
  }

  // Lewat AND, bukan ditempel langsung: kondisinya berbentuk OR, dan menaruhnya
  // di `where.OR` akan bertabrakan dengan filter lain yang kelak memakai kunci
  // yang sama.
  if (params.flag) {
    where.AND = [
      ...(where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : []),
      parentFlagWhere(params.flag),
    ];
  }

  // Penambat Accurate. Sengaja BUKAN salah satu `ProductFlag`: flag berarti
  // "data produk ini belum beres" dan ikut tampil sebagai kartu peringatan di
  // dashboard. Belum tertaut Accurate bukan cacat — mayoritas produk memang
  // begitu dan tidak semuanya perlu ditautkan (docs/13), jadi menjadikannya
  // flag akan memasang peringatan permanen atas keadaan yang normal.
  if (params.accurateLink === "linked") {
    where.accurateCode = { not: null };
  } else if (params.accurateLink === "unlinked") {
    where.accurateCode = null;
  }

  if (params.minPrice !== undefined || params.maxPrice !== undefined) {
    where.regularPrice = {};
    if (params.minPrice !== undefined) where.regularPrice.gte = params.minPrice;
    if (params.maxPrice !== undefined) where.regularPrice.lte = params.maxPrice;
  }

  return where;
}

function buildPrismaOrderBy(params: GetProductsParams): Prisma.ProductOrderByWithRelationInput {
  const orderDir = params.order === 'asc' ? 'asc' : 'desc';
  switch (params.orderby) {
    case 'date': return { importedAt: orderDir };
    case 'price': return { regularPrice: orderDir };
    case 'popularity': return { viewCount: orderDir };
    case 'title': return { name: orderDir };
    case 'sku': return { sku: orderDir };
    // Mengurutkan kolom penambat Accurate. Berguna terutama sebagai "asc":
    // NULL didahulukan di MariaDB, jadi produk yang BELUM tertaut naik ke
    // atas — itu daftar pekerjaan yang tersisa.
    case 'accurate_code': return { accurateCode: orderDir };
    default: return { id: orderDir };
  }
}

function productsTags(params: GetProductsParams): string[] {
  return ["products", params.category ? `category-${params.category}` : "all-products"];
}

export async function getProducts(
  params: GetProductsParams = {}
): Promise<Product[]> {
  const fetcher = unstable_cache(
    async () => {
      const products = await getPrisma().product.findMany({
        where: buildPrismaWhere(params),
        orderBy: buildPrismaOrderBy(params),
        take: params.perPage || 24,
        skip: params.page && params.perPage ? (params.page - 1) * params.perPage : 0,
        include: productInclude,
      });
      return products.map((p) => prismaProductToWoo(p));
    },
    [JSON.stringify(params), "getProducts"],
    { revalidate: 300, tags: productsTags(params) }
  );

  const products = await fetcher();
  return products.map(decodeProduct);
}

/** Satu entri produk untuk peta situs — hanya yang dibutuhkan `<url>`. */
export type ProductSitemapEntry = {
  slug: string;
  updatedAt: Date;
};

/**
 * Daftar slug produk terbit untuk peta situs.
 *
 * Sengaja TIDAK memakai `getProducts`: fungsi itu ikut menarik gambar, atribut,
 * variasi, dan deskripsi lengkap tiap produk. Untuk ~2.800 produk hasilnya
 * sekitar 8 MB — melewati batas 2 MB data cache Next.js, sehingga cache-nya
 * gagal diam-diam dan seluruh query berat itu diulang setiap peta situs
 * dibangun ulang. Peta situs hanya perlu dua kolom, dan dua kolom itu muat
 * dengan sangat lapang.
 */
export async function getProductsForSitemap(
  limit: number
): Promise<ProductSitemapEntry[]> {
  const fetcher = unstable_cache(
    async () => {
      const products = await getPrisma().product.findMany({
        where: { parentId: null, status: ProductStatus.PUBLISHED },
        select: { slug: true, updatedAt: true },
        orderBy: { id: "desc" },
        take: limit,
      });
      return products;
    },
    [`products-sitemap-${limit}`],
    { revalidate: 3600, tags: ["products", "all-products"] }
  );

  return fetcher();
}

export type GetProductsPaginatedResult = {
  products: Product[];
  total: number;
  totalPages: number;
};

export async function getProductsPaginated(
  params: GetProductsParams = {}
): Promise<GetProductsPaginatedResult> {
  const fetcher = unstable_cache(
    async () => {
      const where = buildPrismaWhere(params);
      const perPage = params.perPage || 24;
      
      const [total, products] = await Promise.all([
        getPrisma().product.count({ where }),
        getPrisma().product.findMany({
          where,
          orderBy: buildPrismaOrderBy(params),
          take: perPage,
          skip: params.page ? (params.page - 1) * perPage : 0,
          include: productInclude,
        }),
      ]);

      const totalPages = Math.ceil(total / perPage);
      return {
        products: products.map((p) => prismaProductToWoo(p)),
        total,
        totalPages,
      };
    },
    [JSON.stringify(params), "getProductsPaginated"],
    { revalidate: 300, tags: productsTags(params) }
  );

  const data = await fetcher();
  return { ...data, products: data.products.map(decodeProduct) };
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const fetcher = unstable_cache(
    async () => {
      const product = await getPrisma().product.findFirst({
        where: { slug, status: 'PUBLISHED' },
        include: productInclude,
      });
      return product ? prismaProductToWoo(product) : null;
    },
    [`product-${slug}`],
    { revalidate: 600, tags: [`product-${slug}`] }
  );

  const product = await fetcher();
  return product ? decodeProduct(product) : null;
}

/**
 * Produk TERBIT berdasarkan id baris Prisma (`products.id`, bukan `wooId`),
 * dalam urutan `ids`. Dipakai halaman promo (`lib/api/promos.ts`), yang
 * menyimpan keanggotaannya lewat FK ke `products.id`.
 *
 * Lewat jalur yang sama dengan daftar katalog — `prismaProductToWoo` di dalam
 * cache, `decodeProduct` (termasuk masa berlaku obral) di luarnya — supaya harga
 * di kartu promo identik dengan halaman produknya (CLAUDE.md §2.7). Draft,
 * private, dan varian disaring di sini: produk yang ditarik dari katalog ikut
 * hilang dari promo tanpa staff perlu menyunting promonya.
 *
 * Tag `products` membuat cache ini ikut segar setiap kali produk disunting
 * (`invalidateProductCaches`).
 */
export async function getPublishedProductsByIds(ids: number[]): Promise<Product[]> {
  if (ids.length === 0) return [];

  const sortedKey = [...ids].sort((a, b) => a - b).join(",");
  const fetcher = unstable_cache(
    async () => {
      const products = await getPrisma().product.findMany({
        where: { id: { in: ids }, status: ProductStatus.PUBLISHED, parentId: null },
        include: productInclude,
      });
      return products.map((p) => ({ prismaId: p.id, product: prismaProductToWoo(p) }));
    },
    ["products-by-ids", sortedKey],
    { revalidate: 300, tags: ["products"] }
  );

  const rows = await fetcher();
  const byId = new Map(rows.map((row) => [row.prismaId, row.product]));
  return ids.flatMap((id) => {
    const product = byId.get(id);
    return product ? [decodeProduct(product)] : [];
  });
}

/** Dipakai admin panel — cari produk by ID WooCommerce (dari link daftar produk). */
export async function getProductById(id: number): Promise<Product | null> {
  try {
    const fetcher = unstable_cache(
      async () => {
        const product = await getPrisma().product.findUnique({
          where: { wooId: id },
          include: productInclude,
        });
        return product ? prismaProductToWoo(product) : null;
      },
      [`product-id-${id}`],
      { revalidate: 600, tags: [`product-id-${id}`] }
    );
    const product = await fetcher();
    return product ? decodeProduct(product) : null;
  } catch {
    return null;
  }
}

/**
 * Hasil pencarian SKU: halaman mana yang harus dibuka, dan varian mana yang
 * harus terpilih begitu halamannya terbuka.
 */
export type SkuLookup = {
  /** Slug halaman produk. Untuk SKU milik varian, ini slug INDUKNYA. */
  slug: string;
  /**
   * Nama produk, dipakai layar tunggu pemindai untuk menyebut apa yang sedang
   * dibuka. Untuk SKU varian, ini nama INDUKNYA — sama dengan halaman tujuan.
   */
  name: string;
  /**
   * SKU varian yang cocok, atau null kalau SKU itu milik produk biasa.
   * Dipakai halaman produk untuk memilihkan variannya di muka.
   */
  variationSku: string | null;
};

/**
 * Mencari produk lewat SKU persis — tujuan pemindaian barcode di kolom
 * pencarian.

 * Varian di project ini BUKAN tabel tersendiri: ia baris `Product` dengan
 * `parentId` terisi (lihat schema.prisma), dan punya SKU unik sendiri. Stiker
 * barcode yang tertempel di barang display karena itu bisa memuat SKU varian,
 * bukan SKU induknya. Membuka slug varian secara langsung akan mendarat di
 * halaman yang tidak dirancang untuk berdiri sendiri, jadi yang dikembalikan
 * selalu slug induk plus SKU variannya.
 *
 * Kecocokannya sengaja PERSIS, bukan `contains`: `sku` bertanda `@unique`,
 * sehingga pencocokan persis menjamin paling banyak satu hasil dan pemindaian
 * bisa langsung mendarat di halaman produknya. Pencocokan longgar dikerjakan
 * oleh pencarian biasa, yang memang sudah menyertakan SKU — dan ke sanalah
 * pemanggil jatuh saat fungsi ini mengembalikan null.
 */
export async function getProductSlugBySku(sku: string): Promise<SkuLookup | null> {
  const trimmed = sku.trim();
  if (!trimmed) return null;

  try {
    const fetcher = unstable_cache(
      async () => {
        const row = await getPrisma().product.findUnique({
          where: { sku: trimmed },
          select: {
            sku: true,
            slug: true,
            name: true,
            status: true,
            parentId: true,
            parent: { select: { slug: true, name: true, status: true } },
          },
        });

        if (!row) return null;

        // SKU milik varian → yang dibuka halaman induknya.
        if (row.parentId !== null) {
          if (!row.parent || row.parent.status !== ProductStatus.PUBLISHED) return null;
          return { slug: row.parent.slug, name: row.parent.name, variationSku: row.sku };
        }

        if (row.status !== ProductStatus.PUBLISHED) return null;
        return { slug: row.slug, name: row.name, variationSku: null };
      },
      [`product-sku-${trimmed}`],
      { revalidate: 600, tags: [`product-sku-${trimmed}`] }
    );

    return await fetcher();
  } catch {
    return null;
  }
}

/**
 * Versi tanpa cache dari `getProductById`, khusus form edit admin.
 *
 * Layar ini adalah satu-satunya tempat data yang dibaca langsung dipakai untuk
 * MENULIS kembali: staff membuka form, mengubah satu kolom, lalu menyimpan
 * seluruh isinya. Kalau yang termuat adalah salinan lama, penyimpanan itu
 * mengembalikan nilai usang ke database tanpa ada yang menyadarinya — kerusakan
 * senyap yang jauh lebih mahal daripada waktu muat yang dihemat cache.
 *
 * Biayanya terukur kecil: halaman ini hanya dibuka segelintir staff, dan tanpa
 * cache waktu mautnya masih di bawah ambang yang terasa lambat. Halaman produk
 * publik tetap memakai versi ber-cache di atas — di sana beban trafiknya nyata
 * dan datanya tidak dipakai untuk menulis.
 */
export async function getProductByIdFresh(id: number): Promise<Product | null> {
  try {
    const product = await getPrisma().product.findUnique({
      where: { wooId: id },
      include: productInclude,
    });
    return product ? decodeProduct(prismaProductToWoo(product)) : null;
  } catch {
    return null;
  }
}

/**
 * Kolom & relasi yang benar-benar dibutuhkan sebuah `ProductVariation`.
 *
 * Sengaja BUKAN `productInclude`. Bentuk varian jauh lebih sempit dari produk
 * penuh — tidak ada kategori, tag, brand, maupun deskripsi di dalamnya — dan
 * menarik relasi itu untuk tiap anak berarti puluhan baris tambahan per
 * permintaan yang langsung dibuang oleh pemetaan di bawah. Satu induk dengan 12
 * varian menyeret 12 set kategori dan tag yang tak pernah dibaca.
 *
 * Gambar dibatasi satu: varian hanya menampilkan gambar utamanya.
 */
const variationSelect = {
  wooId: true,
  sku: true,
  regularPrice: true,
  salePrice: true,
  saleEndDate: true,
  stockStatus: true,
  stockQty: true,
  images: { orderBy: { position: "asc" as const }, take: 1 },
  attributes: {
    include: { attribute: true, value: true },
    orderBy: { position: "asc" as const },
  },
};

/** Isi sebenarnya dari `getProductVariations`, dipisah supaya bisa dipanggil
 *  dengan maupun tanpa cache tanpa menduplikasi logikanya. */
async function fetchProductVariations(productId: number): Promise<ProductVariation[]> {
      // Dari induk hanya dibutuhkan harga & satu gambar sebagai cadangan —
      // sebagian besar varian warisan Woo tidak punya gambar sendiri (877 dari
      // 2.077) dan sebagian tidak punya harga. Menarik induk dengan relasi
      // lengkap hanya untuk dua nilai itu adalah pemborosan yang terukur.
      const parent = await getPrisma().product.findUnique({
        where: { wooId: productId },
        select: {
          id: true,
          name: true,
          regularPrice: true,
          salePrice: true,
          saleEndDate: true,
          images: { orderBy: { position: "asc" }, take: 1 },
          variations: { select: { regularPrice: true, salePrice: true } },
        },
      });
      if (!parent) return [];

      // Harga induk produk VARIABLE selalu "mulai dari" varian termurah — sama
      // seperti yang dihitung `prismaProductToWoo`, dihitung ulang di sini
      // supaya induk tidak perlu ditarik lengkap hanya demi angka ini.
      const parentPrices = parent.variations
        .map((v) => ({
          regular: v.regularPrice != null ? Number(v.regularPrice) : null,
          sale: v.salePrice != null ? Number(v.salePrice) : null,
        }))
        .filter((p): p is { regular: number; sale: number | null } => p.regular !== null);

      const saleExpired =
        parent.saleEndDate !== null && parent.saleEndDate.getTime() <= Date.now();

      let parentRegular: string;
      let parentSale: string;
      if (parentPrices.length > 0) {
        const minRegular = Math.min(...parentPrices.map((p) => p.regular));
        const minEffective = Math.min(
          ...parentPrices.map((p) => (p.sale && p.sale > 0 ? p.sale : p.regular)),
        );
        parentRegular = String(minRegular);
        parentSale = minEffective < minRegular ? String(minEffective) : "";
      } else {
        parentRegular = parent.regularPrice ? String(parent.regularPrice) : "0";
        parentSale = saleExpired || !parent.salePrice ? "" : String(parent.salePrice);
      }

      const parentImageRow = parent.images[0];
      const parentImage = parentImageRow
        ? { id: parentImageRow.id, src: parentImageRow.url, alt: parent.name }
        : null;

      const variations = await getPrisma().product.findMany({
        where: { parentId: parent.id },
        select: variationSelect,
        orderBy: { id: "asc" },
      });

      return variations.map((v) => {
        // Varian tanpa harga sendiri mewarisi harga induk ("mulai dari" hasil
        // agregat varian lain). Tanpa ini, memilih varian tersebut membuat harga
        // di halaman produk berubah jadi "0".
        const ownRegular = v.regularPrice != null ? Number(v.regularPrice) : 0;
        const hasOwnPrice = ownRegular > 0;

        // Obral yang tanggalnya sudah lewat diperlakukan seolah tidak ada —
        // dihitung saat baca, sama seperti di `prismaProductToWoo`.
        const ownSaleExpired =
          v.saleEndDate !== null && v.saleEndDate.getTime() <= Date.now();
        const ownSale =
          !ownSaleExpired && v.salePrice != null && Number(v.salePrice) > 0
            ? String(v.salePrice)
            : "";

        const regular_price = hasOwnPrice ? String(ownRegular) : parentRegular;
        const sale_price = hasOwnPrice ? ownSale : parentSale;
        const price = sale_price || regular_price;

        const imageRow = v.images[0];

        return {
          id: v.wooId,
          sku: v.sku ?? "",
          price,
          regular_price,
          sale_price,
          on_sale: Boolean(sale_price),
          stock_status: v.stockStatus
            ? STOCK_STATUS_TO_WOO[v.stockStatus] ?? "instock"
            : "instock",
          stock_quantity: v.stockQty,
          // Satu nilai per atribut, yang PERTAMA menurut `position`.
          //
          // Data warisan Woo punya baris rusak yang menyimpan dua nilai untuk
          // atribut yang sama pada satu varian (mis. woo 15443: UKURAN="1\" dan
          // UKURAN="5M"). Varian hanya boleh punya satu nilai per atribut —
          // dengan dua entri bernama sama, pencocokan pilihan di halaman produk
          // jadi ambigu. Mengambil yang pertama menyamai perilaku lama lewat
          // `options[0]`, jadi tak ada produk yang berubah tampilannya.
          attributes: (() => {
            const seen = new Set<number>();
            const result: ProductVariation["attributes"] = [];
            for (const pa of v.attributes) {
              if (seen.has(pa.attribute.id)) continue;
              seen.add(pa.attribute.id);
              result.push({
                id: pa.attribute.id,
                name: pa.attribute.name,
                option: pa.value.value,
              });
            }
            return result;
          })(),
          image: imageRow ? { id: imageRow.id, src: imageRow.url, alt: "" } : parentImage,
        };
      });
}

/** Detail per varian (harga/stok/SKU spesifik) untuk produk `type: "variable"`. */
export async function getProductVariations(productId: number): Promise<ProductVariation[]> {
  const fetcher = unstable_cache(
    () => fetchProductVariations(productId),
    [`product-${productId}-variations`],
    { revalidate: 300, tags: [`product-${productId}-variations`] }
  );
  return fetcher();
}

/**
 * Versi tanpa cache, khusus form edit admin — alasannya sama dengan
 * `getProductByIdFresh`: isi form ini disimpan kembali ke database, jadi
 * membacanya dari salinan lama berarti menulis ulang data usang.
 */
export async function getProductVariationsFresh(productId: number): Promise<ProductVariation[]> {
  return fetchProductVariations(productId);
}

/** Daftar taxonomy atribut global (mis. "Kapasitas Storage" -> slug pa_kapasitas-storage). */
export async function getProductAttributes(): Promise<ProductAttributeTaxonomy[]> {
  const fetcher = unstable_cache(
    async () => {
      const attributes = await getPrisma().attribute.findMany();
      return attributes.map(a => ({
        id: a.id,
        name: a.name,
        slug: a.name.toLowerCase().replace(/\s+/g, '-'),
      }));
    },
    ["product-attributes"],
    { revalidate: 3600, tags: ["product-attributes"] }
  );
  return fetcher();
}

/** Term (pilihan nilai) untuk satu taxonomy atribut, mis. "1TB+", "2TB+" untuk Kapasitas Storage. */
export async function getProductAttributeTerms(attributeId: number): Promise<ProductAttributeTerm[]> {
  const fetcher = unstable_cache(
    async () => {
      // Diurutkan supaya daftar saran terbaca konsisten — tanpa ini urutannya
      // mengikuti urutan sisip, dan 296 nilai WARNA tampil acak.
      const terms = await getPrisma().attributeValue.findMany({
        where: { attributeId },
        orderBy: { value: "asc" },
      });
      return terms.map(t => ({
        id: t.id,
        name: t.value,
        count: 0, // In full implementation, we'd count products with this term
      }));
    },
    [`attribute-${attributeId}-terms`],
    { revalidate: 3600, tags: [`attribute-${attributeId}-terms`] }
  );
  return fetcher();
}

function slugify(name: string, wooId: number): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "") + `-${wooId}`
  );
}

function brandSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

/**
 * Cari brand berdasarkan nama, buat kalau belum ada.
 *
 * Form admin mengirim nama apa adanya (staff boleh mengetik brand baru), jadi
 * pencocokan dilakukan lewat slug — "ASUS", "Asus", dan "asus " semuanya jatuh
 * ke baris yang sama, alih-alih menumpuk tiga brand berbeda yang tampak identik
 * di katalog. Kolom `slug` unik, `name` tidak, jadi slug memang satu-satunya
 * kunci yang bisa diandalkan di sini.
 */
async function resolveBrandId(
  tx: Prisma.TransactionClient,
  brandName: string | null | undefined
): Promise<number | null> {
  const trimmed = brandName?.trim();
  if (!trimmed) return null;

  const slug = brandSlug(trimmed);
  if (!slug) return null;

  const brand = await tx.brand.upsert({
    where: { slug },
    create: { name: trimmed, slug },
    update: {},
  });
  return brand.id;
}

// --------------------------------------------------------------- kategori utama

/**
 * Tetapkan kategori utama sebuah produk.
 *
 * Produk bisa menempel di beberapa kategori, tapi hanya satu yang menjawab
 * "di rak mana barang ini sebenarnya" — itu yang dipakai breadcrumb, URL
 * kanonik, dan laporan per kategori. Tanpa penanda ini ketiganya harus menebak,
 * dan tebakan yang berbeda-beda antar halaman jauh lebih membingungkan
 * daripada satu jawaban yang konsisten.
 *
 * MariaDB tidak punya partial unique index, jadi "hanya satu utama per produk"
 * tidak bisa dititipkan ke database. Aturan itu ditegakkan di sini: penanda
 * lama dibersihkan dan yang baru dipasang dalam satu transaksi, supaya tidak
 * pernah ada saat di mana sebuah produk punya dua kategori utama.
 */
export async function setPrimaryCategory(
  productWooId: number,
  categoryId: number
): Promise<void> {
  const prisma = getPrisma();

  const product = await prisma.product.findUnique({
    where: { wooId: productWooId },
    select: { id: true },
  });
  if (!product) throw new CategoryOperationError("Produk tidak ditemukan.");

  const link = await prisma.productCategory.findUnique({
    where: { productId_categoryId: { productId: product.id, categoryId } },
  });
  if (!link) {
    throw new CategoryOperationError(
      "Produk ini tidak terdaftar di kategori tersebut. Tambahkan kategorinya lebih dulu."
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.productCategory.updateMany({
      where: { productId: product.id, isPrimary: true },
      data: { isPrimary: false },
    });
    await tx.productCategory.update({
      where: { productId_categoryId: { productId: product.id, categoryId } },
      data: { isPrimary: true },
    });
  });
}

// --------------------------------------------------------------- kategori massal

export type BulkCategoryMode = "add" | "remove";

export type BulkAssignPreview = {
  categoryId: number;
  categoryName: string;
  mode: BulkCategoryMode;
  /** Produk terpilih yang benar-benar ada. */
  selected: number;
  /** Yang kaitannya akan berubah — angka inilah yang harus dikonfirmasi. */
  willChange: number;
  /** Sudah sesuai sejak awal, tidak disentuh. */
  alreadyDone: number;
  /** Terpilih tapi tidak ditemukan lagi (mis. terhapus di tab lain). */
  missing: number;
  /**
   * Khusus mode hapus: produk yang setelah operasi ini tidak punya kategori
   * sama sekali. Bukan larangan — kadang memang disengaja — tapi produk tanpa
   * kategori tidak bisa ditemukan lewat penjelajahan, jadi PIC harus tahu.
   */
  wouldBeLeftWithoutCategory: number;
  /**
   * Khusus mode hapus: produk yang kategori ini justru kategori UTAMA-nya.
   * Melepasnya berarti produk kehilangan jalur yang dipakai breadcrumb dan URL
   * kanonik, jadi harus ditetapkan ulang setelahnya.
   */
  primaryBeingRemoved: number;
};

/** Pemeriksaan yang sama dipakai preview dan penyimpanan, supaya tidak bisa berbeda. */
async function resolveBulkTargets(productWooIds: number[], categoryId: number) {
  const prisma = getPrisma();

  if (productWooIds.length === 0) {
    throw new CategoryOperationError("Belum ada produk yang dipilih.");
  }

  const category = await prisma.category.findUnique({ where: { id: categoryId } });
  if (!category) throw new CategoryOperationError("Kategori tidak ditemukan.");

  const products = await prisma.product.findMany({
    where: { wooId: { in: productWooIds } },
    select: { id: true },
  });

  return { category, productIds: products.map((p) => p.id) };
}

/**
 * Hitung dampak penetapan kategori massal TANPA menulis apa pun — dry run.
 */
export async function previewBulkAssignCategory(
  productWooIds: number[],
  categoryId: number,
  mode: BulkCategoryMode
): Promise<BulkAssignPreview> {
  const prisma = getPrisma();
  const { category, productIds } = await resolveBulkTargets(productWooIds, categoryId);

  const existing = await prisma.productCategory.findMany({
    where: { productId: { in: productIds }, categoryId },
    select: { productId: true, isPrimary: true },
  });
  const alreadyLinked = new Set(existing.map((r) => r.productId));

  const willChange =
    mode === "add" ? productIds.length - alreadyLinked.size : alreadyLinked.size;
  const alreadyDone = productIds.length - willChange;

  let wouldBeLeftWithoutCategory = 0;
  if (mode === "remove" && alreadyLinked.size > 0) {
    const counts = await prisma.productCategory.groupBy({
      by: ["productId"],
      where: { productId: { in: [...alreadyLinked] } },
      _count: { categoryId: true },
    });
    wouldBeLeftWithoutCategory = counts.filter((c) => c._count.categoryId === 1).length;
  }

  return {
    categoryId,
    categoryName: category.name,
    mode,
    selected: productIds.length,
    willChange,
    alreadyDone,
    missing: productWooIds.length - productIds.length,
    wouldBeLeftWithoutCategory,
    primaryBeingRemoved: mode === "remove" ? existing.filter((r) => r.isPrimary).length : 0,
  };
}

/**
 * Tambahkan atau lepaskan satu kategori pada banyak produk sekaligus.
 *
 * Hanya kategori yang disebut yang disentuh — kaitan produk ke kategori lain
 * dibiarkan apa adanya. Operasi ini sengaja dibuat sesempit itu supaya bisa
 * disusun bertahap: memindahkan produk antar kategori adalah satu penghapusan
 * lalu satu penambahan, masing-masing dengan dampaknya sendiri yang terlihat
 * lebih dulu.
 *
 * Jumlah perubahan wajib dikirim balik dari layar konfirmasi. Kalau katalog
 * bergeser antara melihat dampak dan menyetujuinya, angkanya tidak lagi cocok
 * dan operasi ditolak — lebih baik gagal daripada menyentuh lebih banyak baris
 * daripada yang ditunjukkan.
 *
 * Seluruh penulisan berada dalam satu transaksi: sebagian produk berubah dan
 * sebagian tidak adalah keadaan yang paling sulit ditelusuri belakangan.
 */
export async function bulkAssignCategory(
  productWooIds: number[],
  categoryId: number,
  mode: BulkCategoryMode,
  acknowledgedChangeCount: number
): Promise<void> {
  const prisma = getPrisma();
  const { productIds } = await resolveBulkTargets(productWooIds, categoryId);

  const preview = await previewBulkAssignCategory(productWooIds, categoryId, mode);
  if (preview.willChange !== acknowledgedChangeCount) {
    throw new CategoryOperationError(
      `Jumlah produk yang terdampak berubah sejak dampaknya ditampilkan (sekarang ${preview.willChange}). Lihat dampaknya sekali lagi.`
    );
  }

  if (preview.willChange === 0) {
    throw new CategoryOperationError("Tidak ada yang perlu diubah.");
  }

  await prisma.$transaction(async (tx) => {
    if (mode === "add") {
      await tx.productCategory.createMany({
        data: productIds.map((productId) => ({ productId, categoryId })),
        skipDuplicates: true,
      });
    } else {
      await tx.productCategory.deleteMany({
        where: { productId: { in: productIds }, categoryId },
      });
    }
  });
}

/**
 * Awal pita nomor `wooId` untuk produk yang dibuat di panel admin.
 *
 * `wooId` awalnya dinomori dari `max(wooId) + 1` atas SELURUH tabel, yang
 * berarti produk buatan panel mengambil nomor dari ruang yang sama dengan post
 * ID WordPress. Selama katalog belum disinkronkan, itu tidak terasa. Begitu
 * sinkronisasi berjalan, keduanya mulai membagikan nomor berikutnya secara
 * bersamaan: pada 28 Agustus 2026 `wooId` tertinggi kita 34397 sementara
 * WooCommerce sudah di 35598, jadi produk berikutnya yang dibuat staff dan
 * produk berikutnya yang dibuat di WordPress sama-sama menuju nomor yang sama —
 * dan `@unique` pada kolom itu yang akan menggagalkan salah satunya.
 *
 * 900.000.000 dipilih karena jauh di atas post ID WordPress mana pun yang masuk
 * akal, dan masih aman di dalam `Int` MySQL (batas 2.147.483.647).
 *
 * Tiga produk lokal yang lahir sebelum pita ini ada tetap memakai nomor lamanya
 * (34394 / 34396 / 34397). Nomor itu tidak dipakai WooCommerce, dan menomori
 * ulang baris yang sudah dirujuk di tempat lain lebih berisiko daripada
 * membiarkannya — kolom `source` yang menjaga mereka, bukan besar nomornya.
 */
export const LOCAL_WOO_ID_BASE = 900_000_000;

/**
 * Harga katalog terendah yang boleh tersimpan. Di bawah ini DITOLAK, bukan
 * sekadar diperingatkan.
 *
 * Ambangnya bukan tebakan. Diukur terhadap katalog pada 18 September 2026:
 * **nol produk** berharga di bawah Rp 1.000, dan yang paling murah Rp 5.000
 * (Arctic MX Cleaning Wipes) — jarak lima kali lipat, jadi tidak ada barang
 * nyata yang terhalang.
 *
 * Yang dihalangi adalah harga rusak. Sebagian nilai di `accurate_products`
 * kehilangan tiga angka nol saat dibaca ("165.000" tersimpan "165"), dan
 * delapan di antaranya menempel pada produk yang sudah tertaut. Sebelum ini,
 * jalur penerapan harga hanya MEMPERINGATKAN — peringatan yang terlewat sekali
 * saja sudah cukup untuk menaruh "Rp 6" di halaman produk.
 *
 * Angkanya sengaja sama dengan `AMBANG_HARGA_RENDAH` di `accurate/stock-db.ts`,
 * yang dipakai menandai harga mencurigakan saat DIBACA. Keduanya menjawab
 * pertanyaan yang sama — "angka ini masuk akal sebagai harga rupiah?" — jadi
 * membiarkannya berbeda berarti panel memperingatkan sesuatu yang tetap boleh
 * disimpan, atau menolak sesuatu yang tidak pernah ditandai.
 */
export const HARGA_KATALOG_MINIMUM = 1000;

/**
 * Periksa apakah sebuah angka boleh disimpan sebagai harga katalog.
 *
 * Mengembalikan alasan penolakan, atau `null` kalau lolos. Dibuat sebagai
 * fungsi, bukan perbandingan yang ditulis ulang di tiap pemanggil, supaya
 * pesannya seragam dan ambangnya hanya hidup di satu tempat.
 *
 * `null` pada `harga` berarti "tidak diisi" dan selalu lolos — mengosongkan
 * harga obral adalah tindakan yang sah; yang dijaga di sini nilai yang ADA.
 */
export function tolakHargaKatalog(harga: number | null, label: string): string | null {
  if (harga === null) return null;
  if (!Number.isFinite(harga)) return `${label} bukan angka.`;
  if (harga <= 0) return `${label} harus lebih dari nol.`;
  if (harga < HARGA_KATALOG_MINIMUM) {
    return (
      `${label} Rp ${harga.toLocaleString("id-ID")} ditolak — di bawah batas wajar ` +
      `Rp ${HARGA_KATALOG_MINIMUM.toLocaleString("id-ID")}. ` +
      `Biasanya ini harga yang ribuannya terpotong (mis. 165 seharusnya 165.000). ` +
      `Perbaiki angkanya lebih dulu.`
    );
  }
  return null;
}

/**
 * Seberapa jauh harga boleh bergeser sebelum orang dimintai konfirmasi.
 *
 * 0,5 berarti setengah — harga baru yang kurang dari separuh atau lebih dari
 * satu setengah kali harga lama akan ditanya ulang.
 *
 * Ambangnya diukur dari kesalahan yang benar-benar terjadi, bukan dipilih
 * karena bulat. Dari ekspor log aktivitas web (2 Juli – 9 September 2026),
 * salah jumlah nol adalah kesalahan RUTIN, dan keenam kasusnya lolos dari
 * penjaga Rp 1.000 kecuali satu:
 *
 *   15.500.000 → 1.660.000    (-89%)  HP Victus FA2716TX
 *    8.800.000 →   900.000    (-90%)  IdeaPad Slim 14AMN8
 *      670.000 →    70.000    (-90%)  Gamepad Rexus Ezoth
 *      850.000 →       950    (-99%)  Processor i7 4790   ← ini saja yang kena Rp 1.000
 *   17.300.000 → 173.000.000  (+900%) Lenovo LOQ 15IRX9
 *   31.999.000 → 319.990.000  (+900%) VGA Zotac RTX 5080
 *
 * Semuanya ditemukan staff sendiri dan dikoreksi dalam hitungan menit — tapi
 * hanya karena kebetulan ada yang melihat. Selisih terjauh yang WAJAR di log
 * yang sama jauh di bawah ambang ini (mis. 15.600.000 → 20.800.000, +33%),
 * jadi harga yang sah tidak akan terhalang.
 *
 * Ini PERINGATAN, bukan penolakan. Harga turun separuh memang terjadi — obral
 * besar, barang display, cuci gudang — dan memblokirnya berarti staff mencari
 * jalan lain yang tidak terpantau.
 */
export const AMBANG_LONJAKAN_HARGA = 0.5;

/** Satu peringatan lonjakan harga, cukup untuk ditampilkan apa adanya. */
export type LonjakanHarga = {
  label: string;
  lama: number;
  baru: number;
  /** Persen perubahan, negatif berarti turun. Dibulatkan ke bilangan bulat. */
  persen: number;
  pesan: string;
};

/**
 * Periksa apakah perpindahan harga cukup jauh untuk perlu ditanyakan.
 *
 * Mengembalikan `null` kalau masih wajar. Harga lama `null` atau nol selalu
 * lolos: produk yang belum pernah berharga tidak punya pembanding, dan
 * menanyakan "berubah tak hingga persen" tidak membantu siapa pun.
 */
export function periksaLonjakanHarga(
  lama: number | null,
  baru: number | null,
  label: string,
): LonjakanHarga | null {
  if (lama === null || baru === null) return null;
  if (!Number.isFinite(lama) || !Number.isFinite(baru)) return null;
  if (lama <= 0) return null;

  const rasio = Math.abs(baru - lama) / lama;
  if (rasio <= AMBANG_LONJAKAN_HARGA) return null;

  const persen = Math.round(((baru - lama) / lama) * 100);
  const arah = baru > lama ? "naik" : "turun";
  return {
    label,
    lama,
    baru,
    persen,
    pesan:
      `${label} ${arah} ${Math.abs(persen)}% — dari Rp ${lama.toLocaleString("id-ID")} ` +
      `menjadi Rp ${baru.toLocaleString("id-ID")}. ` +
      `Perubahan sebesar ini sering berarti jumlah nolnya keliru. ` +
      `Pastikan angkanya benar sebelum melanjutkan.`,
  };
}

/**
 * `client` sengaja bisa diisi transaction client: saat membuat banyak varian
 * sekaligus, id harus dihitung dari data DI DALAM transaksi yang sedang
 * berjalan. Membacanya lewat koneksi lain akan melewatkan baris yang baru
 * dibuat beberapa langkah sebelumnya, dan seluruh varian berebut wooId yang
 * sama sampai unique constraint-nya gagal.
 */
async function nextWooId(client: Prisma.TransactionClient | ReturnType<typeof getPrisma> = getPrisma()): Promise<number> {
  const result = await client.product.aggregate({
    _max: { wooId: true },
    where: { wooId: { gte: LOCAL_WOO_ID_BASE } },
  });
  return Math.max(result._max.wooId ?? 0, LOCAL_WOO_ID_BASE - 1) + 1;
}

async function replaceProductRelations(
  tx: Prisma.TransactionClient,
  productId: number,
  input: Partial<ProductInput>
) {
  if (input.categories !== undefined) {
    await tx.productCategory.deleteMany({ where: { productId } });
    if (input.categories.length) {
      const ids = input.categories.map((c) => c.id);

      // Kategori utama = yang paling dalam di antara yang dipilih. Pemilih
      // kategori mengirim satu jalur utuh (daun beserta seluruh leluhurnya),
      // jadi yang terdalam adalah daun yang benar-benar dipilih staff — tidak
      // perlu pertanyaan tambahan di form untuk sesuatu yang sudah tersirat.
      const rows = await tx.category.findMany({
        where: { id: { in: ids } },
        select: { id: true, depth: true },
      });
      const deepest = rows.reduce<{ id: number; depth: number } | null>(
        (best, row) => (best === null || row.depth > best.depth ? row : best),
        null
      );

      await tx.productCategory.createMany({
        data: ids.map((categoryId) => ({
          productId,
          categoryId,
          isPrimary: categoryId === deepest?.id,
        })),
        skipDuplicates: true,
      });
    }
  }

  if (input.images !== undefined) {
    await tx.productImage.deleteMany({ where: { productId } });
    if (input.images.length) {
      await tx.productImage.createMany({
        data: input.images.map((img, i) => ({
          productId,
          url: img.url,
          position: i,
          isPrimary: i === 0,
        })),
      });
    }
  }

  if (input.attributes !== undefined) {
    // Form admin isi atribut sebagai teks bebas (nama+nilai), bukan pilih dari
    // master data -> upsert ke Attribute/AttributeValue supaya tetap normalisasi.
    await tx.productAttribute.deleteMany({ where: { productId } });
    if (input.attributes.length) {
      let position = 0;
      // Dua baris form bisa jatuh ke atribut yang SAMA setelah namanya dirapikan
      // ("Socket" dan "Socket:"). Tanpa penjaga ini nilai yang sama tercatat dua
      // kali dan penyimpanan gagal di unique constraint.
      const attachedValueIds = new Set<number>();
      for (const attr of input.attributes) {
        const name = normalizeAttributeName(attr.name ?? "");
        if (!name) continue;

        const attribute = await tx.attribute.upsert({
          where: { name },
          create: { name },
          update: {},
        });

        // SELURUH nilai disimpan, bukan cuma `options[0]` seperti sebelumnya.
        // Atribut spek memang hanya punya satu nilai, tapi atribut pembeda
        // varian membawa seluruh pilihan (mis. 9 warna) — mengambil elemen
        // pertama saja akan memangkasnya jadi satu dan menghapus pilihan
        // pembeli di halaman produk.
        const seen = new Set<string>();
        for (const rawValue of attr.options) {
          const value = rawValue?.trim();
          if (!value || seen.has(value.toLowerCase())) continue;
          seen.add(value.toLowerCase());

          const valueId = await resolveAttributeValueId(tx, attribute.id, value);
          if (attachedValueIds.has(valueId)) continue;
          attachedValueIds.add(valueId);

          await tx.productAttribute.create({
            data: {
              productId,
              attributeId: attribute.id,
              valueId,
              position: position++,
            },
          });
        }
      }
    }
  }
}

/**
 * Operasi varian yang ditolak karena akan merusak relasi induk-anak.
 * Dibedakan dari Error biasa supaya route API bisa membalas 400 dengan pesan
 * yang bisa dibaca admin, bukan 500 "Gagal menyimpan produk" yang buntu.
 */
export class ProductVariationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProductVariationError";
  }
}

/**
 * SKU yang ditolak karena sudah dipakai baris lain.
 *
 * Dibedakan dari Error biasa dengan alasan yang sama seperti
 * ProductVariationError: staff bisa memperbaikinya sendiri (ganti SKU), jadi
 * pesannya harus sampai apa adanya dengan 400 — bukan 500 yang buntu.
 *
 * `bentrok` terisi kalau pemegangnya produk LAIN; formulir memakainya untuk
 * menawarkan "Pindahkan SKU ke produk ini" (lihat `ProductInput.ambil_alih_sku`).
 * Kosong untuk SKU yang kembar di dalam formulir itu sendiri — itu salah ketik
 * yang harus dibetulkan staff, bukan sesuatu yang bisa dipindahkan.
 */
export class ProductSkuError extends Error {
  constructor(
    message: string,
    readonly bentrok: SkuConflict[] = [],
  ) {
    super(message);
    this.name = "ProductSkuError";
  }
}

/**
 * Menormalkan SKU dari form jadi bentuk yang boleh masuk kolom unik.
 *
 * Kosong WAJIB jadi `null`, bukan `""`. Kolom `sku` unik, dan string kosong
 * adalah nilai sah yang hanya boleh dipegang SATU baris — menyimpan `""` akan
 * membuat produk KEDUA yang disimpan tanpa SKU gagal, dengan galat keunikan
 * yang tidak nyambung sama sekali dengan apa yang staff lakukan. NULL boleh
 * berapa pun di MariaDB.
 *
 * Besar-kecil huruf tidak diubah: SKU sering harus sama persis dengan milik
 * supplier, jadi menaikkannya jadi huruf besar bukan keputusan yang boleh
 * diambil diam-diam di lapisan ini.
 */
function normalizeSku(sku: string | undefined): string | null {
  if (sku === undefined) return null;
  return sku.trim() || null;
}

/**
 * Baris LAIN yang sedang memegang SKU yang diminta — calon yang diambil alih.
 * `accurateCode` ikut dibawa karena Kode Accurate ikut pindah kalau sama
 * dengan SKU-nya (`selesaikanPindahSku`); `parent` untuk membuang cache
 * halaman induk kalau pemegangnya varian.
 */
type PemegangSku = {
  id: number;
  wooId: number;
  parentId: number | null;
  slug: string;
  name: string;
  type: ProductType;
  sku: string;
  accurateCode: string | null;
  parent: { wooId: number; slug: string } | null;
};

/**
 * Baris produk INI yang menerima SKU hasil ambil alih, dengan keadaan sebelum
 * disimpan — untuk melepas Kode Accurate lamanya kalau kode itu dulu ikut SKU
 * lamanya.
 */
type PenerimaSku = {
  wooId: number;
  skuLama: string | null;
  skuBaru: string;
  accurateCode: string | null;
};

/**
 * Kode Accurate dianggap ikut SKU-nya kalau sama persis — abaikan spasi tepi
 * dan besar-kecil huruf. 94% produk tertaut memang begitu (docs/13 §5).
 */
function kodeSamaDenganSku(kode: string | null, sku: string | null): boolean {
  return kode !== null && sku !== null && kode.trim().toUpperCase() === sku.trim().toUpperCase();
}

function keteranganSkuDipakai(
  sku: string,
  pemilik: { name: string; type: ProductType },
): string {
  return pemilik.type === ProductType.VARIATION
    ? `SKU "${sku}" sudah dipakai varian "${pemilik.name}"`
    : `SKU "${sku}" sudah dipakai produk "${pemilik.name}"`;
}

/**
 * Pemeriksaan SKU sebelum produk ditulis — SKU induk dan SKU varian sekaligus.
 *
 * Constraint unik di database-lah yang benar-benar menjaga kebenarannya —
 * pemeriksaan ini supaya pesannya berguna (menyebut pemiliknya) dan supaya
 * staff bisa memindahkan SKU dengan sadar. Route API tetap menangkap P2002
 * sebagai jaring pengaman untuk dua staff yang menyimpan pada saat yang hampir
 * sama.
 *
 * Yang diperiksa:
 *
 *   1. Kembar antar varian di formulir itu sendiri. Dibandingkan tanpa
 *      membedakan besar-kecil huruf, karena kolasi kolom `sku` juga begitu.
 *      Ini salah ketik — selalu ditolak, tidak bisa dipindahkan.
 *   2. Sudah dipegang produk LAIN. Induk dan varian milik produk ini sendiri
 *      (`selfId`) tidak dihitung: menyimpan ulang tanpa mengubah SKU bukan
 *      bentrok, dan menukar SKU antar varian sendiri ditangani
 *      `syncProductVariations`. Dulu SKU varian tidak diperiksa sama sekali
 *      dan bentroknya sampai ke staff sebagai 500 "Gagal membuat produk"
 *      (30 Oktober 2026, FAN CASING LIAN LI UNI FAN SL-INF FLEX).
 *
 * Bentrok (2) ditolak dengan `ProductSkuError.bentrok` terisi, kecuali
 * `ambilAlih` — persetujuan staff lewat tombol "Pindahkan SKU ke produk ini".
 * Dengan persetujuan itu pemegangnya dikembalikan sebagai `diambilAlih`, dan
 * pemanggil wajib mengosongkan SKU mereka di awal transaksinya (2 November
 * 2026). Menukar SKU dua produk dulu butuh tiga kali simpan dengan satu SKU
 * dikosongkan di tengahnya; kini dua kali, tanpa langkah mengosongkan.
 *
 * SKU induk yang sama dengan SKU salah satu varian BUKAN bentrok: ia dianggap
 * PINDAH ke varian (`skuIndukPindahKeVarian`), dan pemanggil mengosongkan SKU
 * induk sebelum varian ditulis. Ini keadaan wajar saat produk simple diubah
 * jadi bervarian — SKU lamanya tertinggal di induk, sementara kolomnya
 * disembunyikan formulir ("SKU diisi per varian"), jadi staff tidak punya cara
 * mengosongkannya sendiri (2 November 2026, MOTHERBOARD COLORFUL BATTLE-AX
 * H610M-E). SKU induk yang TIDAK dipakai varian mana pun dibiarkan — bisa jadi
 * ia tercetak di barcode.
 *
 * Semua bentrok dilaporkan sekaligus, bukan hanya yang pertama.
 */
async function periksaSku(
  prisma: ReturnType<typeof getPrisma>,
  opsi: {
    /** SKU induk sesudah disimpan (sudah dinormalkan). */
    skuInduk: string | null;
    /** `false` kalau SKU induk tidak berubah — tidak perlu dicari pemegangnya. */
    cekSkuInduk: boolean;
    /** `undefined` = varian tidak ikut ditulis penyimpanan ini. */
    variations: ProductInput["variations"];
    selfId: number | null;
    ambilAlih: boolean;
  },
): Promise<{ skuIndukPindahKeVarian: boolean; diambilAlih: PemegangSku[] }> {
  const skuVarian = (opsi.variations ?? [])
    .map((variation) => normalizeSku(variation.sku))
    .filter((sku): sku is string => sku !== null);

  const salahKetik: string[] = [];
  const jumlah = new Map<string, { sku: string; n: number }>();
  for (const sku of skuVarian) {
    const key = sku.toLowerCase();
    const entry = jumlah.get(key);
    if (entry) entry.n += 1;
    else jumlah.set(key, { sku, n: 1 });
  }
  for (const { sku, n } of jumlah.values()) {
    if (n > 1) salahKetik.push(`SKU "${sku}" dipakai ${n} varian di produk ini`);
  }

  const skuIndukPindahKeVarian =
    opsi.skuInduk !== null && jumlah.has(opsi.skuInduk.toLowerCase());

  const dicek = new Set(skuVarian);
  if (opsi.cekSkuInduk && opsi.skuInduk !== null && !skuIndukPindahKeVarian) {
    dicek.add(opsi.skuInduk);
  }
  if (dicek.size === 0) return { skuIndukPindahKeVarian, diambilAlih: [] };

  // Disaring di JavaScript, bukan lewat `NOT { parentId }` di kueri: `parentId`
  // nullable, dan NOT atas NULL di SQL ikut membuang baris tanpa induk —
  // persis produk biasa yang paling mungkin memegang SKU-nya.
  const ditemukan = await prisma.product.findMany({
    where: { sku: { in: [...dicek] } },
    select: {
      id: true,
      wooId: true,
      parentId: true,
      slug: true,
      name: true,
      type: true,
      sku: true,
      accurateCode: true,
      parent: { select: { wooId: true, slug: true } },
    },
  });
  const pemegang: PemegangSku[] = ditemukan
    .filter((row) => opsi.selfId === null || (row.id !== opsi.selfId && row.parentId !== opsi.selfId))
    .map((row) => ({ ...row, sku: row.sku ?? "" }));

  if (salahKetik.length > 0 || (pemegang.length > 0 && !opsi.ambilAlih)) {
    const masalah = [...salahKetik, ...pemegang.map((p) => keteranganSkuDipakai(p.sku, p))];
    // Tawaran memindahkan hanya kalau formulirnya sendiri sudah benar —
    // memindahkan SKU ke formulir yang tetap akan ditolak tidak ada gunanya.
    const bentrok =
      salahKetik.length === 0
        ? pemegang.map((p) => ({
            sku: p.sku,
            pemilik: p.name,
            varian: p.type === ProductType.VARIATION,
            kodeAccurateIkut: kodeSamaDenganSku(p.accurateCode, p.sku),
          }))
        : [];
    throw new ProductSkuError(`${masalah.join("; ")}. Pakai SKU lain.`, bentrok);
  }

  return { skuIndukPindahKeVarian, diambilAlih: pemegang };
}

/** Langkah pertama di dalam transaksi: SKU pemegang lama dilepas. */
async function lepasSkuPemegang(tx: Prisma.TransactionClient, diambilAlih: PemegangSku[]) {
  if (diambilAlih.length === 0) return;
  await tx.product.updateMany({
    where: { id: { in: diambilAlih.map((p) => p.id) } },
    data: { sku: null },
  });
}

/**
 * Sesudah transaksi yang memindahkan SKU berhasil — diambil alih dari produk
 * lain, atau ditukar antar varian produk ini sendiri:
 *
 *   1. Log produk pemegang lama — SKU-nya hilang karena produk lain, dan tanpa
 *      baris ini riwayat produk itu tidak menjelaskan ke mana SKU-nya pergi.
 *   2. Kode Accurate ikut SKU-nya (keputusan 2 November 2026): pemegang lama
 *      yang kodenya sama dengan SKU yang diambil dilepas tautannya, begitu pula
 *      baris penerima yang kodenya sama dengan SKU LAMA-nya. Untuk varian putih
 *      ↔ hitam yang SKU-nya tertukar, ini yang membuat tautannya ikut tertukar —
 *      tanpanya stok & harga Accurate tetap masuk ke warna yang salah. Penautan kode
 *      barunya dikerjakan `tautkanDariSku` di route sesudah ini — ia hanya
 *      menautkan baris yang `accurate_code`-nya kosong, karena itu pelepasan
 *      harus terjadi lebih dulu. Tanpa langkah ini SKU dan tautan tidak pindah
 *      serempak: harga & stok Accurate tetap mendarat di produk lama padahal
 *      SKU-nya sudah pindah, tanpa galat apa pun.
 *
 * Lewat `tautkanKode`, bukan UPDATE langsung, supaya jejak audit
 * UNLINK_ACCURATE dan kabar ke web Data (docs/18) tidak terlewat.
 *
 * Tidak pernah melempar: SKU-nya sudah pindah dan benar. Kegagalan di sini
 * dicatat ke console; tautan yang tertinggal tetap bisa dibetulkan di Update
 * Harga.
 */
async function selesaikanPindahSku(
  diambilAlih: PemegangSku[],
  penerima: PenerimaSku[],
  produkPenerima: string,
  oleh: string,
): Promise<void> {
  if (diambilAlih.length === 0 && penerima.length === 0) return;
  const prisma = getPrisma();

  for (const p of diambilAlih) {
    try {
      await prisma.productLog.create({
        data: {
          userName: oleh,
          productId: p.wooId,
          productName: p.name,
          action: "EDIT_PRODUCT",
          fieldAffected: "sku",
          oldValue: p.sku,
          newValue: `— (dipindah ke "${produkPenerima}")`,
        },
      });
      if (kodeSamaDenganSku(p.accurateCode, p.sku)) {
        const hasil = await tautkanKode(p.wooId, null, oleh);
        if (!hasil.ok) console.error(`[ambil-alih-sku] gagal melepas kode ${p.accurateCode}: ${hasil.alasan}`);
      }
    } catch (error) {
      console.error(`[ambil-alih-sku] gagal merapikan pemegang lama woo_id=${p.wooId}:`, error);
    }
    invalidateProductCaches({ wooId: p.parent?.wooId ?? p.wooId, slugs: [p.slug, p.parent?.slug] });
  }

  for (const r of penerima) {
    if (!kodeSamaDenganSku(r.accurateCode, r.skuLama) || kodeSamaDenganSku(r.accurateCode, r.skuBaru)) continue;
    try {
      const hasil = await tautkanKode(r.wooId, null, oleh);
      if (!hasil.ok) console.error(`[ambil-alih-sku] gagal melepas kode ${r.accurateCode}: ${hasil.alasan}`);
    } catch (error) {
      console.error(`[ambil-alih-sku] gagal melepas kode lama woo_id=${r.wooId}:`, error);
    }
  }
}

const STOCK_STATUS_FROM_INPUT = {
  instock: StockStatus.INSTOCK,
  outofstock: StockStatus.OUTOFSTOCK,
  onbackorder: StockStatus.ONBACKORDER,
} as const;

/**
 * Cari-atau-buat nilai atribut ("MERAH", "XL", "2 Meter").
 *
 * CATATAN KAPITALISASI: kolom `attribute_values.value` memakai kolasi bawaan
 * MySQL/MariaDB yang mengabaikan besar-kecil huruf, dan unique constraint
 * `attribute_values_attribute_id_value_key` ikut memakainya. Konsekuensinya
 * "HITAM" dan "Hitam" TIDAK bisa hidup berdampingan sebagai dua baris — dan
 * nilai yang lebih dulu ada yang menang.
 *
 * Jadi kalau admin mengetik "HITAM" sedangkan database sudah menyimpan "Hitam"
 * dari data warisan WooCommerce, yang tampil di toko tetap "Hitam". Ini
 * disengaja dibiarkan: menyeragamkan ejaan lintas 892 nilai atribut yang ada
 * adalah pekerjaan pembersihan data tersendiri, dan mengubah kolasi kolom
 * berisiko memecah nilai yang selama ini dianggap sama.
 *
 * Perilaku ini identik dengan `upsert`, tapi ditulis eksplisit supaya alasannya
 * terbaca dan tidak "diperbaiki" jadi sesuatu yang tidak bisa bekerja.
 */
async function resolveAttributeValueId(
  tx: Prisma.TransactionClient,
  attributeId: number,
  value: string,
): Promise<number> {
  const existing = await tx.attributeValue.findFirst({ where: { attributeId, value } });
  if (existing) return existing.id;

  const created = await tx.attributeValue.create({ data: { attributeId, value } });
  return created.id;
}

/**
 * Samakan daftar varian di database dengan yang dikirim form.
 *
 * Tiap varian disimpan sebagai baris `products` tersendiri bertipe VARIATION
 * yang menunjuk induk lewat `parentId` — struktur warisan WooCommerce yang
 * sudah dipakai 2.077 varian yang ada, jadi varian baru mengikuti pola sama
 * dan tetap terbaca oleh mapper maupun halaman produk.
 *
 * Varian lama yang tidak lagi ada di input akan DIHAPUS, jadi pemanggil wajib
 * mengirim daftar varian yang lengkap, bukan sebagian.
 */
/**
 * Asal-usul varian yang BARU dibuat.
 *
 * Kosong (perilaku bawaan) berarti varian lahir di panel admin: ia mendapat
 * nomor dari pita LOCAL dan ditandai LOCAL, sama seperti produk buatan panel.
 *
 * Importer sinkronisasi mengoper `WOO`, dan itu mengubah dua hal sekaligus:
 * variannya ditandai WOO **dan** memakai id WooCommerce aslinya. Tanpa itu,
 * varian hasil import mendapat nomor pita lokal dan tidak akan pernah bisa
 * dicocokkan lagi dengan sumbernya — harga varian berhenti bisa disinkronkan,
 * dan import berikutnya menggandakannya alih-alih mengenalinya.
 */
type VariationOrigin = { source: ProductSource } | undefined

/**
 * Menyamakan kolom harga baris induk VARIABLE dengan variannya.
 *
 * Harga induk produk bervarian TIDAK pernah tampil ke pelanggan — halaman toko,
 * halaman produk (`prismaProductToWoo`), dan PC Builder (`hargaKartu`) semuanya
 * membaca harga varian. Tapi kolomnya masih dipakai DATABASE: sort "Harga" dan
 * filter harga min/max di `/shop` (`buildPrismaOrderBy`, `buildPrismaWhere`)
 * mengurutkan & menyaring langsung pada `regularPrice` induk. Karena itu ia
 * diperlakukan sebagai nilai TURUNAN, bukan dikosongkan:
 *
 *     regularPrice = harga normal varian termurah (> 0)
 *     salePrice    = NULL
 *     saleEndDate  = NULL
 *
 * `regularPrice`, bukan harga obral, mengikuti produk SIMPLE: sort `/shop`
 * memang mengurutkan harga normal untuk semua produk. Seluruh varian dihitung
 * tanpa memandang status — himpunan yang sama dengan "mulai dari" di
 * `prismaProductToWoo`.
 *
 * Kenapa ini perlu: form admin menyembunyikan kolom harga induk untuk produk
 * bervarian, sehingga sebelum fungsi ini ada, harga sisa impor WooCommerce
 * mengendap di 796 dari 814 induk. Salah satunya obral Rp 2.250.000 tanpa
 * tanggal berakhir di RAM ADATA D35G 16GB, padahal kedua variannya Rp 2.440.000
 * dan sudah tidak diobral.
 *
 * Induk yang tidak punya satu pun varian berharga DIBIARKAN — kolom induknya
 * adalah satu-satunya harga produk itu.
 *
 * Dipanggil dari `createProduct`/`updateProduct` (di dalam transaksi yang sama)
 * dan dari `scripts/sinkron-harga-induk-variable.mts` untuk data lama.
 */
export async function syncVariableParentPrice(
  tx: Prisma.TransactionClient,
  parentId: number,
): Promise<void> {
  const { _min } = await tx.product.aggregate({
    where: { parentId, regularPrice: { gt: 0 } },
    _min: { regularPrice: true },
  });
  if (_min.regularPrice === null) return;

  await tx.product.updateMany({
    where: { id: parentId, type: ProductType.VARIABLE },
    data: { regularPrice: _min.regularPrice, salePrice: null, saleEndDate: null },
  });
}

async function syncProductVariations(
  tx: Prisma.TransactionClient,
  parent: { id: number; name: string; status: ProductStatus },
  variationAttributes: string[],
  variations: NonNullable<ProductInput["variations"]>,
  origin?: VariationOrigin,
  valueOrderRaw?: unknown,
): Promise<void> {
  // Dipetakan lewat `wooId`, BUKAN id database.
  //
  // `ProductVariation.id` yang dibaca form (dari `getProductVariations`) adalah
  // wooId — identifier publik yang dipakai seluruh sistem. Sebelumnya fungsi ini
  // mencocokkannya dengan id database, sehingga varian yang sudah ada dianggap
  // baru: ia mencoba membuat baris duplikat dan gagal pada unique constraint
  // SKU, atau — kalau SKU-nya kosong — diam-diam menggandakan varian lalu
  // menghapus yang lama.
  const existing = await tx.product.findMany({
    where: { parentId: parent.id },
    select: { id: true, wooId: true, sku: true },
  });
  const idByWooId = new Map(existing.map((v) => [v.wooId, v.id]));
  const existingIds = new Set(existing.map((v) => v.id));

  // Cocokkan lewat wooId lebih dulu; id database tetap diterima supaya
  // pemanggil lama (mis. skrip) tidak ikut rusak.
  const matchId = (variation: (typeof variations)[number]) =>
    variation.id === undefined
      ? undefined
      : idByWooId.get(variation.id) ?? (existingIds.has(variation.id) ? variation.id : undefined);

  // SKU varian lama yang berubah (atau variannya dibuang) dilepas DULU,
  // sebelum satu pun varian ditulis. Varian ditulis berurutan, jadi tanpa ini
  // menukar SKU dua varian — A mengambil SKU B, B mengambil SKU A — ditolak
  // constraint unik di langkah pertama: B masih memegang SKU-nya saat A
  // menulis. Hal yang sama untuk SKU yang dioper dari varian yang dihapus ke
  // varian baru.
  const skuBaruById = new Map<number, string | null>();
  for (const variation of variations) {
    const id = matchId(variation);
    if (id !== undefined) skuBaruById.set(id, normalizeSku(variation.sku));
  }
  const dilepas = existing
    .filter((v) => v.sku !== null && (!skuBaruById.has(v.id) || skuBaruById.get(v.id) !== v.sku))
    .map((v) => v.id);
  if (dilepas.length > 0) {
    await tx.product.updateMany({ where: { id: { in: dilepas } }, data: { sku: null } });
  }

  const keptIds = new Set<number>();

  for (const variation of variations) {
    // Label varian ikut di nama supaya baris VARIATION tetap bisa dikenali saat
    // dilihat langsung di database atau di log produk.
    const label = variationAttributes
      .map((name) => variation.attributes[name])
      .filter(Boolean)
      .join(" / ");
    const name = label ? `${parent.name} - ${label}` : parent.name;

    const data = {
      name,
      // Varian mewarisi status induk: varian terbit di bawah induk draft tidak
      // punya arti, karena halamannya sendiri tidak pernah tampil.
      status: parent.status,
      sku: variation.sku?.trim() || null,
      regularPrice: variation.regular_price || null,
      salePrice: variation.sale_price || null,
      stockStatus: STOCK_STATUS_FROM_INPUT[variation.stock_status ?? "instock"],
      stockQty: variation.stock_quantity ?? null,
    };

    let variationId: number;

    const matchedId = matchId(variation);

    if (matchedId !== undefined) {
      await tx.product.update({ where: { id: matchedId }, data });
      variationId = matchedId;
    } else {
      const wooId =
        origin?.source === ProductSource.WOO && variation.id !== undefined
          ? variation.id
          : await nextWooId(tx);
      const created = await tx.product.create({
        data: {
          ...data,
          wooId,
          source: origin?.source ?? ProductSource.LOCAL,
          type: ProductType.VARIATION,
          parentId: parent.id,
          slug: slugify(name, wooId),
        },
      });
      variationId = created.id;
    }

    keptIds.add(variationId);

    // Gambar & atribut ditulis ulang seluruhnya — jumlahnya sedikit per varian,
    // dan cara ini menghindari penelusuran beda yang rumit tanpa manfaat nyata.
    await tx.productImage.deleteMany({ where: { productId: variationId } });
    if (variation.image_url?.trim()) {
      await tx.productImage.create({
        data: { productId: variationId, url: variation.image_url.trim(), position: 0, isPrimary: true },
      });
    }

    await tx.productAttribute.deleteMany({ where: { productId: variationId } });
    let position = 0;
    for (const attributeName of variationAttributes) {
      const value = variation.attributes[attributeName]?.trim();
      const normalizedName = normalizeAttributeName(attributeName);
      if (!normalizedName || !value) continue;

      const attribute = await tx.attribute.upsert({
        where: { name: normalizedName },
        create: { name: normalizedName },
        update: {},
      });
      const valueId = await resolveAttributeValueId(tx, attribute.id, value);
      await tx.productAttribute.create({
        data: { productId: variationId, attributeId: attribute.id, valueId, position: position++ },
      });
    }
  }

  // Varian yang dibuang admin ikut dihapus beserta relasinya (onDelete: Cascade
  // di schema menangani gambar & atribut).
  const removed = [...existingIds].filter((id) => !keptIds.has(id));
  if (removed.length) {
    await tx.product.deleteMany({ where: { id: { in: removed } } });
  }

  // Induk menyimpan gabungan seluruh nilai varian sebagai daftar pilihan —
  // ini yang dibaca `prismaProductToWoo` untuk menyusun tombol di halaman produk.
  //
  // HANYA atribut pembeda varian yang dihapus di sini. Dulu barisnya
  // `deleteMany({ productId: parent.id })` tanpa syarat, dan itu menghapus
  // SELURUH atribut induk — termasuk spesifikasi yang baru saja ditulis
  // `replaceProductRelations` beberapa langkah sebelumnya (fungsi ini berjalan
  // sesudahnya). Akibatnya atribut seperti "Motherboard Size" yang dipakai PC
  // Builder lenyap setiap kali produk bervariasi disimpan, tanpa pesan apa pun.
  const variationAttributeIds: number[] = [];
  const attributeByName = new Map<string, { id: number }>();
  for (const attributeName of variationAttributes) {
    const name = normalizeAttributeName(attributeName);
    if (!name) continue;
    const attribute = await tx.attribute.upsert({
      where: { name },
      create: { name },
      update: {},
    });
    attributeByName.set(attributeName, attribute);
    variationAttributeIds.push(attribute.id);
  }

  if (variationAttributeIds.length > 0) {
    await tx.productAttribute.deleteMany({
      where: { productId: parent.id, attributeId: { in: variationAttributeIds } },
    });
  }

  // Posisi dilanjutkan dari atribut spesifikasi yang sudah ada supaya urutannya
  // tidak bertabrakan.
  const lastPosition = await tx.productAttribute.aggregate({
    where: { productId: parent.id },
    _max: { position: true },
  });
  let parentPosition = (lastPosition._max.position ?? -1) + 1;

  // Urutan pilihan yang diatur staff (drag & drop di editor varian). Tanpa
  // kiriman ini urutannya = kemunculan pertama di daftar varian, perilaku lama.
  // Disaring di sini karena body API tidak divalidasi skema mana pun.
  const valueOrder = parseVariationValueOrder(valueOrderRaw);

  for (const attributeName of variationAttributes) {
    const attribute = attributeByName.get(attributeName);
    if (!attribute) continue;

    const values = orderVariationValues(
      distinctVariationValues(variations, attributeName),
      valueOrder[variationValueOrderKey(attributeName)],
    );
    for (const value of values) {
      const valueId = await resolveAttributeValueId(tx, attribute.id, value);
      await tx.productAttribute.create({
        data: { productId: parent.id, attributeId: attribute.id, valueId, position: parentPosition++ },
      });
    }
  }
}

/**
 * Profil kedaluwarsa untuk `revalidateTag`: entri yang ditandai basi langsung
 * dibuang, bukan disajikan lagi sambil disegarkan di belakang. Ini setara
 * dengan yang dilakukan `updateTag` secara internal — dipakai lewat
 * `revalidateTag` karena `updateTag` melempar kalau dipanggil dari route
 * handler, dan form produk menyimpan lewat /api/admin/products.
 */
const EXPIRE_NOW = { expire: 0 } as const;

/**
 * Buang seluruh cache yang menyangkut satu produk, seketika.
 *
 * Dua hal penting yang dulu salah di sini:
 *
 * 1. Profil `"max"`. Di Next 16 argumen kedua `revalidateTag` adalah masa hidup
 *    entri yang sudah ditandai basi — `"max"` justru memberi umur PALING PANJANG,
 *    sehingga permintaan berikutnya tetap disajikan dari cache lama. Halaman edit
 *    admin karena itu masih menampilkan harga sebelum penyuntingan. Menghilangkan
 *    argumennya berarti kedaluwarsa segera, yaitu perilaku `updateTag` —
 *    yang sendirinya tidak bisa dipakai karena melempar kalau dipanggil dari
 *    route handler, dan form produk memang menyimpan lewat /api/admin/products.
 *
 * 2. Tag varian tidak pernah ikut dibuang, jadi daftar varian bisa basi sampai
 *    300 detik walau produknya baru saja disunting.
 *
 * Slug ikut diterima karena halaman produk publik di-cache per slug. Slug tidak
 * lagi berubah saat update (lihat `updateProduct`), jadi cukup slug produk itu.
 */
export function invalidateProductCaches(options: {
  wooId?: number;
  slugs?: (string | null | undefined)[];
}): void {
  // Daftar & katalog selalu ikut, karena harga/nama/stok tampil di sana juga.
  revalidateTag("products", EXPIRE_NOW);
  revalidateTag("all-products", EXPIRE_NOW);

  // Paket PC Prebuild membaca harga & stok komponennya lewat cache sendiri
  // (`lib/pc-prebuild/resolve.ts`). Tanpa baris ini, ia hanya menyegarkan diri
  // lewat waktu — sampai 5 menit — sehingga staff yang baru mengubah harga
  // lalu membuka halaman paket masih melihat angka lama dan mengira ada yang
  // rusak. Harga yang dipakai SAAT MEMESAN tidak pernah ikut basi
  // (`priceCartFromCatalog` sengaja tanpa cache), jadi ini murni soal apa yang
  // terlihat, bukan apa yang ditagihkan.
  revalidateTag("pc-prebuild-products", EXPIRE_NOW);

  if (options.wooId !== undefined) {
    revalidateTag(`product-id-${options.wooId}`, EXPIRE_NOW);
    revalidateTag(`product-${options.wooId}-variations`, EXPIRE_NOW);
  }

  for (const slug of options.slugs ?? []) {
    if (slug) revalidateTag(`product-${slug}`, EXPIRE_NOW);
  }
}

async function refetchAsWoo(productId: number): Promise<Product> {
  const product = await getPrisma().product.findUniqueOrThrow({
    where: { id: productId },
    include: productInclude,
  });
  return decodeProduct(prismaProductToWoo(product));
}

/** Buat produk baru (dipakai admin panel). Tulis langsung ke Prisma DB (lihat CLAUDE.md §2.2 — WooCommerce tidak lagi dipakai untuk data produk). Gambar sudah diupload ke Cloudflare R2 sebelum sampai sini (lihat lib/api/cloudflare/r2.ts, dipanggil lewat POST /api/admin/media), di sini cuma menyimpan URL-nya. BUKAN WordPress Media API — jalur itu sudah mati. */
/**
 * Penyimpangan yang HANYA boleh dipakai importer sinkronisasi WooCommerce.
 *
 * Produk yang dibuat di panel admin selalu mendapat nomor dari pita LOCAL dan
 * ditandai `LOCAL` — itu yang menjaganya dari ditimpa sinkronisasi. Produk yang
 * diimpor dari WooCommerce justru harus memakai nomor asli WooCommerce dan
 * ditandai `WOO`, supaya bisa dicocokkan lagi di sinkronisasi berikutnya.
 *
 * Jangan mengoper `wooId` dari masukan pengguna: nomornya harus benar-benar
 * berasal dari WooCommerce, kalau tidak produk lokal dan produk WooCommerce
 * bisa berebut nomor yang sama lagi.
 */
export type CreateProductOptions = {
  wooId?: number;
  source?: ProductSource;
  /** Nama staff untuk log & jejak audit tautan saat SKU diambil alih. */
  oleh?: string;
};

export async function createProduct(
  input: ProductInput,
  options: CreateProductOptions = {},
): Promise<Product> {
  const prisma = getPrisma();
  const wooId = options.wooId ?? (await nextWooId());
  const slug = slugify(input.name, wooId);
  const stockQty = input.stock_quantity ?? null;
  // Status stok datang eksplisit dari form (Tersedia/Stok Habis) sekarang —
  // "Tersedia" dengan kuantitas kosong berarti stok tidak dilacak, bukan 0.
  // Jangan turunkan status dari kuantitas seperti sebelumnya, itu membuat
  // "Tersedia" tanpa angka diam-diam tersimpan sebagai "Stok Habis".
  const stockStatus =
    input.stock_status === "outofstock"
      ? StockStatus.OUTOFSTOCK
      : input.stock_status === "onbackorder"
        ? StockStatus.ONBACKORDER
        : StockStatus.INSTOCK;

  const isVariable = input.type === "variable";
  const status = STATUS_FROM_PARAM[input.status ?? "draft"];

  // Diperiksa di LUAR transaksi: kalau SKU-nya bentrok, tidak ada gunanya
  // membuka transaksi dan menulis relasi hanya untuk digulung balik.
  //
  // SKU induk yang sama dengan SKU sebuah varian pindah ke varian itu, dan SKU
  // milik produk lain hanya diambil dengan persetujuan — lihat `periksaSku`.
  const skuDiminta = normalizeSku(input.sku);
  const { skuIndukPindahKeVarian, diambilAlih } = await periksaSku(prisma, {
    skuInduk: skuDiminta,
    cekSkuInduk: true,
    variations: isVariable ? input.variations ?? [] : undefined,
    selfId: null,
    ambilAlih: input.ambil_alih_sku === true,
  });
  const sku = skuIndukPindahKeVarian ? null : skuDiminta;

  const created = await prisma.$transaction(async (tx) => {
    await lepasSkuPemegang(tx, diambilAlih);
    const brandId = await resolveBrandId(tx, input.brand);
    const product = await tx.product.create({
      data: {
        wooId,
        source: options.source ?? ProductSource.LOCAL,
        type: isVariable ? ProductType.VARIABLE : ProductType.SIMPLE,
        status,
        name: input.name,
        slug,
        sku,
        shortDescription: input.short_description || null,
        description: input.description || null,
        regularPrice: input.regular_price || null,
        salePrice: input.sale_price || null,
        saleEndDate: input.date_on_sale_to_gmt ? new Date(input.date_on_sale_to_gmt) : null,
        stockQty,
        stockStatus,
        videoUrl: input.video_url || null,
        brandId,
      },
    });
    await replaceProductRelations(tx, product.id, input);

    // Dijalankan SETELAH replaceProductRelations: fungsi itu menulis atribut
    // biasa milik induk, sedangkan sinkronisasi varian menulis ulang atribut
    // induk sebagai daftar pilihan varian. Urutan terbalik akan membuat daftar
    // pilihan tertimpa dan selector di halaman produk kosong.
    if (isVariable) {
      await syncProductVariations(
        tx,
        { id: product.id, name: product.name, status },
        input.variation_attributes ?? [],
        input.variations ?? [],
        options.source ? { source: options.source } : undefined,
        input.variation_value_order,
      );
      await syncVariableParentPrice(tx, product.id);
    }
    return product;
  },
  // `maxWait` dinaikkan dari bawaan 2 detik. Kolam koneksi project ini
  // hanya 1 saat dev dan 3 di produksi, jadi satu permintaan lain yang
  // sedang berjalan sudah cukup membuat transaksi ini gagal MULAI — bukan
  // karena kerjanya berat, tapi karena giliran koneksinya tidak kunjung
  // datang. Menunggu lebih lama jauh lebih baik daripada menolak pekerjaan
  // yang sebenarnya sanggup dikerjakan.
  { timeout: 30000, maxWait: 15000 });

  // Produk baru belum punya Kode Accurate, jadi tidak ada penerima yang
  // kodenya perlu dilepas — hanya pemegang lamanya.
  await selesaikanPindahSku(diambilAlih, [], input.name, options.oleh ?? "Admin");

  const result = await refetchAsWoo(created.id);
  invalidateProductCaches({ wooId, slugs: [slug] });
  return result;
}

/** Update produk (dipakai admin panel). `id` di sini adalah woo_id (konvensi lama, tetap dipakai sebagai identifier publik) - lihat getProductById. */
export async function updateProduct(
  id: number,
  input: Partial<ProductInput>,
  /** `oleh`: nama staff untuk log & jejak audit tautan saat SKU diambil alih. */
  opsi: { oleh?: string } = {},
): Promise<Product> {
  const prisma = getPrisma();
  const existing = await prisma.product.findUnique({ where: { wooId: id } });
  if (!existing) throw new Error(`Produk dengan woo_id=${id} tidak ditemukan`);

  const stockQty = input.stock_quantity;

  // Produk yang punya anak tidak boleh diturunkan jadi SIMPLE begitu saja —
  // anak-anaknya akan menggantung dengan parentId yang tidak lagi bermakna
  // (schema memakai onDelete: SetNull, jadi kerusakannya senyap).
  //
  // Variannya ikut dihapus HANYA kalau pemanggil menyetujuinya lewat
  // `remove_variations`. Dulu satu-satunya jalan adalah "hapus varian dulu",
  // padahal form menolak produk bervariasi tanpa varian — dua aturan itu saling
  // mengunci sehingga produk varian tidak pernah bisa diubah jadi produk biasa.
  const removeVariations =
    input.type === "simple" && existing.type === ProductType.VARIABLE && input.remove_variations === true;
  if (input.type === "simple" && existing.type === ProductType.VARIABLE && !removeVariations) {
    const variationCount = await prisma.product.count({ where: { parentId: existing.id } });
    if (variationCount > 0) {
      throw new ProductVariationError(
        `Produk ini punya ${variationCount} varian. Konfirmasi penghapusan varian untuk mengubahnya jadi produk biasa.`,
      );
    }
  }

  // Tiga keadaan yang harus dibedakan, bukan dua:
  //
  //   `undefined` — field tidak dikirim (quick edit harga & jalur harga
  //                 Accurate mengirim sebagian field saja). SKU tersimpan
  //                 DIBIARKAN apa adanya.
  //   `null`      — dikirim kosong: SKU-nya sengaja dihapus.
  //   string      — SKU baru.
  //
  // Menyamakan yang pertama dengan yang kedua akan membuat setiap penyimpanan
  // harga cepat ikut mengosongkan SKU produknya.
  const skuDiminta = input.sku === undefined ? undefined : normalizeSku(input.sku);

  // Syaratnya sama dengan `syncProductVariations` di transaksi bawah (tipe
  // akhirnya VARIABLE dan `variations` dikirim) — varian yang tidak akan
  // ditulis tidak perlu diperiksa.
  const akanBervarian =
    input.type === undefined ? existing.type === ProductType.VARIABLE : input.type === "variable";
  const tulisVarian = akanBervarian && input.variations !== undefined;
  const { skuIndukPindahKeVarian, diambilAlih } = await periksaSku(prisma, {
    skuInduk: skuDiminta === undefined ? existing.sku : skuDiminta,
    cekSkuInduk: skuDiminta !== undefined && skuDiminta !== existing.sku,
    variations: tulisVarian ? input.variations : undefined,
    selfId: existing.id,
    ambilAlih: input.ambil_alih_sku === true,
  });

  // SKU induk yang dipakai varian pindah ke varian itu, jadi induknya
  // dikosongkan — termasuk saat `sku` tidak dikirim sama sekali, karena yang
  // memegangnya adalah nilai tersimpan. Harus terjadi di update induk, yang
  // berjalan sebelum `syncProductVariations` di transaksi yang sama; kalau
  // tidak, varian ditolak constraint unik.
  const nextSku = skuIndukPindahKeVarian ? null : skuDiminta;

  // Baris produk ini yang menerima SKU yang PINDAH — diambil alih dari produk
  // lain, atau ditukar dengan varian sendiri (putih ↔ hitam yang tertukar) —
  // dengan Kode Accurate dan SKU-nya SEBELUM disimpan; sesudahnya SKU lamanya
  // sudah tidak ada. Kode Accurate yang ikut SKU lamanya dilepas di
  // `selesaikanPindahSku`, lalu kode barunya ditautkan `tautkanDariSku`.
  //
  // SENGAJA hanya untuk SKU yang pindah, bukan setiap SKU yang berubah: staff
  // yang mengganti SKU produk tertaut dengan kode pabrikan tidak bermaksud
  // memutus tautan Accurate-nya, dan memutusnya diam-diam menghentikan sinkron
  // harga & stok produk itu.
  const penerima: PenerimaSku[] = [];
  const diambil = new Set(diambilAlih.map((p) => p.sku.toLowerCase()));
  if (nextSku && diambil.has(nextSku.toLowerCase())) {
    penerima.push({
      wooId: existing.wooId,
      skuLama: existing.sku,
      skuBaru: nextSku,
      accurateCode: existing.accurateCode,
    });
  }
  if (tulisVarian) {
    const varianLama = await prisma.product.findMany({
      where: { parentId: existing.id },
      select: { id: true, wooId: true, sku: true, accurateCode: true },
    });
    const skuLamaSendiri = new Set(
      varianLama.map((v) => v.sku?.toLowerCase()).filter((sku): sku is string => !!sku),
    );
    for (const variation of input.variations ?? []) {
      const skuBaru = normalizeSku(variation.sku);
      if (!skuBaru || variation.id === undefined) continue;
      const lama =
        varianLama.find((v) => v.wooId === variation.id) ?? varianLama.find((v) => v.id === variation.id);
      if (!lama || skuBaru.toLowerCase() === lama.sku?.toLowerCase()) continue;
      const pindah = diambil.has(skuBaru.toLowerCase()) || skuLamaSendiri.has(skuBaru.toLowerCase());
      if (pindah) {
        penerima.push({ wooId: lama.wooId, skuLama: lama.sku, skuBaru, accurateCode: lama.accurateCode });
      }
    }
  }

  // Kode Accurate produk ini & variannya, untuk kabar ke web Data (docs/13 §11).
  // Diambil SEBELUM transaksi: varian yang terhapus di bawah membawa kodenya
  // pergi, dan web Data tetap perlu tahu kode itu kini lepas. Fungsi ini tidak
  // pernah MENAMBAH kode (itu urusan `tautkanKode`), jadi daftar sebelum
  // sudah mencakup semua yang mungkin berubah.
  const kodeAccurate = await kodeAccurateProdukDanVarian(existing.id);

  const nextStatus = input.status !== undefined ? STATUS_FROM_PARAM[input.status] ?? ProductStatus.DRAFT : existing.status;
  const nextType =
    input.type === undefined
      ? existing.type
      : input.type === "variable"
        ? ProductType.VARIABLE
        : ProductType.SIMPLE;

  const updated = await prisma.$transaction(async (tx) => {
    await lepasSkuPemegang(tx, diambilAlih);
    const brandId =
      input.brand !== undefined ? await resolveBrandId(tx, input.brand) : undefined;
    const product = await tx.product.update({
      where: { id: existing.id },
      data: {
        ...(brandId !== undefined && { brandId }),
        ...(input.type !== undefined && { type: nextType }),
        // Slug SENGAJA tidak ikut berubah bersama nama — ia dibuat sekali di
        // createProduct lalu tetap selamanya, seperti permalink WooCommerce.
        //
        // Dulu slug dihitung ulang dari nama di setiap update. Form edit dan
        // quick edit harga selalu mengirim `name`, jadi simpan deskripsi atau
        // harga saja sudah memindahkan alamat produk. Alamat lama tidak dicatat
        // di mana pun, sehingga: tab yang terbuka jadi 404 saat di-refresh,
        // QR yang ditempel di produk toko offline mati untuk produk yang
        // `woo_slug`-nya kosong, dan HP yang pernah menerima redirect 308 dari
        // `woo_slug` ke slug versi sebelumnya menyimpan tujuan mati itu secara
        // permanen. Audit 18 September 2026: 53 produk terbit sudah kehilangan
        // alamat lamanya dengan cara ini.
        ...(input.name !== undefined && { name: input.name }),
        ...(nextSku !== undefined && { sku: nextSku }),
        ...(input.status !== undefined && {
          status: STATUS_FROM_PARAM[input.status] ?? ProductStatus.DRAFT,
        }),
        ...(input.short_description !== undefined && { shortDescription: input.short_description || null }),
        ...(input.description !== undefined && { description: input.description || null }),
        ...(input.regular_price !== undefined && { regularPrice: input.regular_price || null }),
        ...(input.sale_price !== undefined && { salePrice: input.sale_price || null }),
        ...(input.date_on_sale_to_gmt !== undefined && {
          saleEndDate: input.date_on_sale_to_gmt ? new Date(input.date_on_sale_to_gmt) : null,
        }),
        ...(input.video_url !== undefined && { videoUrl: input.video_url || null }),
        // Status diturunkan dari jumlah HANYA kalau jumlahnya benar-benar angka
        // dan status tidak dikirim eksplisit. `null` berarti "tidak dilacak per
        // jumlah", bukan "nol" — menurunkan status darinya akan menandai habis
        // produk yang sebenarnya tersedia.
        ...(typeof stockQty === "number" && input.stock_status === undefined && {
          stockQty,
          stockStatus: stockQty > 0 ? StockStatus.INSTOCK : StockStatus.OUTOFSTOCK,
        }),
        ...(input.stock_status !== undefined && {
          stockQty: stockQty ?? null,
          stockStatus: input.stock_status === 'instock' ? StockStatus.INSTOCK : 
                       input.stock_status === 'outofstock' ? StockStatus.OUTOFSTOCK : 
                       StockStatus.ONBACKORDER,
        }),
      },
    });

    if (input.categories || input.images || input.attributes) {
      await replaceProductRelations(tx, product.id, input as ProductInput);
    }

    // Di dalam transaksi yang sama dengan perubahan tipe: kalau penghapusan
    // gagal, produk tidak boleh tertinggal sebagai SIMPLE yang masih punya anak.
    // Gambar & atribut varian ikut terhapus lewat onDelete: Cascade.
    if (removeVariations) {
      await tx.product.deleteMany({ where: { parentId: product.id } });
    }

    // Sama seperti createProduct: harus setelah replaceProductRelations supaya
    // daftar pilihan varian di induk tidak tertimpa atribut biasa.
    if (nextType === ProductType.VARIABLE && input.variations !== undefined) {
      await syncProductVariations(
        tx,
        { id: product.id, name: product.name, status: nextStatus },
        input.variation_attributes ?? [],
        input.variations,
        undefined,
        input.variation_value_order,
      );
    }

    // Harga induk adalah turunan variannya — lihat `syncVariableParentPrice`.
    // Dijalankan untuk SETIAP penyimpanan induk VARIABLE, bukan hanya saat
    // `variations` dikirim: form mengirim balik harga induk lama dari kolom
    // yang disembunyikannya, dan nilai itu harus langsung tertimpa lagi.
    if (nextType === ProductType.VARIABLE) {
      await syncVariableParentPrice(tx, product.id);
    } else if (
      existing.type === ProductType.VARIATION &&
      existing.parentId !== null &&
      (input.regular_price !== undefined || input.sale_price !== undefined)
    ) {
      await syncVariableParentPrice(tx, existing.parentId);
    }
    return product;
  }, { timeout: 30000 });

  // Sebelum refetch, supaya hasil yang dikembalikan sudah memuat tautan
  // Accurate yang dilepas.
  await selesaikanPindahSku(diambilAlih, penerima, updated.name, opsi.oleh ?? "Admin");

  const result = await refetchAsWoo(updated.id);
  invalidateProductCaches({ wooId: id, slugs: [updated.slug] });

  // Harga varian tampil di halaman INDUKNYA, yang di-cache lewat tag induk
  // (`product-<slug induk>`, `product-<wooId induk>-variations`). Tanpa ini,
  // harga varian yang diubah langsung baru terlihat di halaman produk setelah
  // umur cache-nya habis.
  if (existing.type === ProductType.VARIATION && existing.parentId !== null) {
    const parent = await prisma.product.findUnique({
      where: { id: existing.parentId },
      select: { wooId: true, slug: true },
    });
    if (parent) invalidateProductCaches({ wooId: parent.wooId, slugs: [parent.slug] });
  }

  // Antre push ke WooCommerce. Dipasang di sini, bukan di server action, karena
  // SEMUA jalur perubahan produk bermuara ke fungsi ini — pemanggil keempat
  // yang dibuat nanti otomatis ikut terantre tanpa perlu ada yang mengingatnya.
  //
  // `existing.id`, BUKAN `id`: parameter fungsi ini adalah wooId (lihat
  // findUnique di awal), sedangkan enqueue menerima Product.id lokal.
  //
  // Ditaruh setelah update berhasil — kalau update melempar, tidak ada yang
  // perlu diantrekan. Fungsinya sendiri tidak pernah melempar dan dibatasi
  // 3 detik, jadi baris ini tidak bisa menggagalkan atau menahan simpanan admin.
  await enqueueProductSync(existing.id, "update_product");

  // Harga, nama, atau status tayang mungkin berubah — web Data menampilkannya.
  // Sesudah balasan, tidak pernah melempar.
  kabariWebData(kodeAccurate);

  return result;
}

/** Hapus produk beserta relasinya (dipakai admin panel). */
export async function deleteProduct(id: number): Promise<void> {
  const prisma = getPrisma();
  
  const product = await prisma.product.findUnique({
    where: { wooId: id }
  });
  
  if (!product) {
    throw new Error(`Produk dengan woo_id=${id} tidak ditemukan`);
  }

  // Diambil sebelum dihapus — sesudahnya kode-kode ini tidak ada di mana pun.
  const kodeAccurate = await kodeAccurateProdukDanVarian(product.id);

  // Use transaction to ensure everything is deleted cleanly
  await prisma.$transaction(async (tx) => {
    // Relasi akan terhapus otomatis jika onDelete: Cascade diset di schema Prisma.
    // Tapi untuk amannya, kita hapus manual relasinya dulu.
    await tx.productCategory.deleteMany({ where: { productId: product.id } });
    await tx.productImage.deleteMany({ where: { productId: product.id } });
    await tx.productAttribute.deleteMany({ where: { productId: product.id } });
    
    // Hapus variasi jika ini adalah produk variabel
    await tx.product.deleteMany({ where: { parentId: product.id } });
    
    // Hapus produk utama
    await tx.product.delete({ where: { id: product.id } });
  });

  invalidateProductCaches({ wooId: id, slugs: [product.slug] });
  // Kode-kode itu kini lepas; web Data diberi tahu (docs/13 §11).
  kabariWebData(kodeAccurate);
}

