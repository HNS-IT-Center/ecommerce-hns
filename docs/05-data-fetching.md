# 05 — Data Fetching

> ⚠️ **SEBAGIAN DOKUMEN INI SUDAH TIDAK BERLAKU (per 2026-07-25).**
> Aturan "data produk wajib dari WooCommerce REST API" sudah dicabut. Sumber data
> produk sekarang **Prisma DB (MariaDB Hostinger)**; lihat `CLAUDE.md` §2.2 yang
> menang atas dokumen ini kalau keduanya bertentangan. Bagian yang menyangkut
> WooCommerce dibiarkan sebagai riwayat, belum ditulis ulang.


> Baca dokumen ini sebelum menambah pemanggilan API, caching, atau revalidation.
> Aturan pertama: **semua data eksternal wajib lewat `lib/api/`. Tidak ada fetch mentah di komponen.**

---

## 1. Sumber Data

| Sumber | Tujuan | Auth |
|---|---|---|
| **WooCommerce REST API** | Produk, kategori, brand, order, customer | Basic Auth (consumer key/secret) |
| **WordPress REST API** | Blog / artikel, halaman statis | Publik (baca), Basic Auth (tulis) |
| **Payment Gateway** (Midtrans/Xendit) | Buat transaksi, cek status | API key server-side |
| **Search Engine** (Meilisearch/Algolia — opsional) | Search cepat | API key |
| **WhatsApp** | Buka chat CS, kirim pre-filled pesan | Public URL (wa.me), tidak ada API call |

---

## 2. Struktur `lib/api/woocommerce/`

```
lib/api/woocommerce/
├── client.ts          ← Base fetcher dengan auth + error handling
├── products.ts        ← getProducts, getProductBySlug, getProductsByCategory
├── categories.ts      ← getCategories, getCategoryBySlug
├── brands.ts          ← getBrands, getAvailableBrands
├── orders.ts          ← createOrder, getOrder, getUserOrders
├── customers.ts       ← createCustomer, updateCustomer
└── types.ts           ← Type WooCommerce (dari types/woocommerce.ts)
```

Setiap file **hanya** menangani 1 domain. Jangan campur.

---

## 3. Base Client

Contoh `client.ts` (ditulis lengkap saat implementasi):

```typescript
import { env } from "@/config/env";

type FetchOptions = RequestInit & {
  next?: { revalidate?: number; tags?: string[] };
};

const auth = Buffer.from(
  `${env.WOOCOMMERCE_CONSUMER_KEY}:${env.WOOCOMMERCE_CONSUMER_SECRET}`,
).toString("base64");

export async function wooFetch<T>(
  path: string,
  options: FetchOptions = {},
): Promise<T> {
  const url = `${env.WOOCOMMERCE_URL}/wp-json/wc/v3${path}`;

  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${auth}`,
      ...options.headers,
    },
  });

  if (!res.ok) {
    throw new WooApiError({
      status: res.status,
      statusText: res.statusText,
      path,
    });
  }

  return res.json() as Promise<T>;
}

export class WooApiError extends Error {
  status: number;
  statusText: string;
  path: string;
  constructor(args: { status: number; statusText: string; path: string }) {
    super(`WooCommerce ${args.status} on ${args.path}: ${args.statusText}`);
    Object.assign(this, args);
  }
}
```

### Aturan Base Client
- Base URL & credential **hanya** dari `env` — tidak ada hardcode.
- Semua error dibungkus `WooApiError` agar mudah di-catch & log.
- Timeout via `AbortController` (default 10 detik).
- Retry hanya untuk error 5xx / network — tidak retry 4xx.

---

## 4. Domain Function

Setiap endpoint domain mengekspor fungsi bertipe eksplisit:

```typescript
// lib/api/woocommerce/products.ts
import { wooFetch } from "./client";
import type { Product, GetProductsParams } from "@/types/woocommerce";

export async function getProducts(
  params: GetProductsParams = {},
): Promise<Product[]> {
  const query = new URLSearchParams();
  if (params.category) query.set("category", String(params.category));
  if (params.perPage) query.set("per_page", String(params.perPage));
  if (params.page) query.set("page", String(params.page));
  if (params.orderby) query.set("orderby", params.orderby);
  if (params.order) query.set("order", params.order);
  if (params.search) query.set("search", params.search);
  query.set("status", "publish");

  return wooFetch<Product[]>(`/products?${query.toString()}`, {
    next: {
      revalidate: 300,
      tags: ["products", params.category ? `category-${params.category}` : "all-products"],
    },
  });
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const products = await wooFetch<Product[]>(`/products?slug=${slug}`, {
    next: { revalidate: 600, tags: [`product-${slug}`] },
  });
  return products[0] ?? null;
}
```

### Aturan Domain Function
- Nama fungsi menggambarkan intent, bukan endpoint (`getProducts`, bukan `fetchProductsEndpoint`).
- Return type eksplisit.
- Semua parameter dibungkus 1 objek `params` (bukan positional).
- Selalu set `revalidate` & `tags` untuk caching.

---

## 5. Caching Strategy

### 5.1 Prinsip
- Katalog & produk **wajib** di-cache (SEO + performa).
- Data yang berubah cepat (stok, cart, checkout) **wajib** dynamic (no cache).
- Cache di-invalidate lewat **webhook WooCommerce** → Route Handler `/api/revalidate`.

### 5.2 Tabel Cache Policy

| Endpoint | Revalidate | Tag | Strategi Invalidation |
|---|---|---|---|
| `/products` (list) | 300s (5 menit) | `products`, `category-<slug>` | Webhook product update/create |
| `/products?slug=X` (detail) | 600s (10 menit) | `product-<slug>` | Webhook product update |
| `/products/categories` | 3600s (1 jam) | `categories` | Manual / webhook category update |
| `/products/brands` (custom) | 3600s | `brands` | Manual |
| Daftar merek sidebar (`getAvailableBrands`) | 300s | `products`, `shop-brands` | Ikut webhook produk + aksi brand di admin |
| Blog post | 3600s | `blog`, `post-<slug>` | Webhook post update |
| Isi halaman Tentang Kami (`getAboutContent`) | 3600s | `about-page` | `updateTag` saat staff menyimpan di `/admin/tentang-kami` — lihat §46 |
| Order (create/read) | No cache | — | — |
| Customer data | No cache | — | — |
| Cart (client-side) | No cache | — | — |

### 5.3 Webhook Revalidation

WooCommerce dikonfigurasi mengirim webhook ke Next.js saat produk berubah:

```
WooCommerce Settings → Advanced → Webhooks
- Topic: Product updated → URL: https://yoursite.com/api/revalidate
- Topic: Product created → URL: https://yoursite.com/api/revalidate
- Topic: Product deleted → URL: https://yoursite.com/api/revalidate
```

Route handler:

```typescript
// src/app/api/revalidate/route.ts
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { env } from "@/config/env";

export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-webhook-secret");
  if (secret !== env.REVALIDATE_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const slug = body?.slug as string | undefined;

  revalidateTag("products");
  if (slug) revalidateTag(`product-${slug}`);

  return NextResponse.json({ revalidated: true, slug });
}
```

Konfigurasi WooCommerce: tambahkan header `x-webhook-secret` dengan nilai `REVALIDATE_SECRET`.

---

## 6. Pemakaian di Komponen

### 6.1 Server Component
```tsx
// src/app/(shop)/product/[slug]/page.tsx
import { getProductBySlug } from "@/lib/api/woocommerce/products";
import { notFound } from "next/navigation";

export default async function ProductPage({ params }: { params: { slug: string } }) {
  const product = await getProductBySlug(params.slug);
  if (!product) notFound();

  return <ProductDetail product={product} />;
}

// Generate metadata untuk SEO
export async function generateMetadata({ params }) {
  const product = await getProductBySlug(params.slug);
  if (!product) return {};
  return {
    title: product.name,
    description: product.short_description,
    openGraph: { images: [product.images[0]?.src] },
  };
}
```

### 6.2 Client Component (TanStack Query)

Untuk fetch di client (search live, infinite scroll):

```tsx
// features/search/hooks/useLiveSearch.ts
"use client";
import { useQuery } from "@tanstack/react-query";
import { searchProducts } from "@/features/search/services/searchService";

export function useLiveSearch(query: string) {
  return useQuery({
    queryKey: ["search", query],
    queryFn: () => searchProducts(query),
    enabled: query.length >= 2,
    staleTime: 30_000,
  });
}
```

**Penting:** `searchProducts` **tidak** langsung memanggil WooCommerce dari browser (kredensial akan bocor). Panggil lewat Route Handler internal:

```typescript
// features/search/services/searchService.ts
export async function searchProducts(q: string) {
  const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error("Search failed");
  return res.json();
}
```

```typescript
// src/app/api/search/route.ts
import { getProducts } from "@/lib/api/woocommerce/products";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q") ?? "";
  const products = await getProducts({ search: q, perPage: 10 });
  return Response.json(products);
}
```

---

## 7. Loading & Error Handling

### 7.1 Route Level
Setiap route punya `loading.tsx` & `error.tsx`:

```tsx
// src/app/(shop)/shop/loading.tsx
export default function ShopLoading() {
  return <ProductGridSkeleton count={12} />;
}

// src/app/(shop)/shop/error.tsx
"use client";
export default function ShopError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <ErrorState
      title="Gagal memuat produk"
      description="Mohon coba lagi. Jika masalah berlanjut, hubungi CS via WhatsApp."
      onRetry={reset}
    />
  );
}
```

### 7.2 Component Level
Untuk client component dengan TanStack Query:

```tsx
const { data, isLoading, isError, refetch } = useLiveSearch(query);
if (isLoading) return <Skeleton />;
if (isError) return <ErrorState onRetry={() => refetch()} />;
if (!data?.length) return <EmptyState />;
return <Results items={data} />;
```

---

## 8. Type Safety

### 8.1 Type WooCommerce
Simpan di `src/types/woocommerce.ts`. Contoh:

```typescript
export type Product = {
  id: number;
  name: string;
  slug: string;
  permalink: string;
  type: "simple" | "variable" | "grouped" | "external";
  status: "publish" | "draft" | "pending";
  description: string;
  short_description: string;
  sku: string;
  price: string;
  regular_price: string;
  sale_price: string;
  on_sale: boolean;
  stock_status: "instock" | "outofstock" | "onbackorder";
  stock_quantity: number | null;
  categories: Array<{ id: number; name: string; slug: string }>;
  images: Array<{ id: number; src: string; alt: string }>;
  attributes: Array<ProductAttribute>;
  variations: number[];
  meta_data: Array<{ id: number; key: string; value: unknown }>;
};

export type ProductAttribute = {
  id: number;
  name: string;
  slug: string;
  options: string[];
  variation: boolean;
};

export type GetProductsParams = {
  category?: string | number;
  brand?: string;
  perPage?: number;
  page?: number;
  orderby?: "date" | "id" | "title" | "slug" | "price" | "popularity" | "rating";
  order?: "asc" | "desc";
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  onSale?: boolean;
  featured?: boolean;
};
```

### 8.2 Runtime Validation (Optional tapi Direkomendasikan)
Untuk data eksternal, gunakan Zod untuk parse & validate:

```typescript
import { z } from "zod";

const ProductSchema = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
  price: z.string(),
  // ...
});

const products = z.array(ProductSchema).parse(rawResponse);
```

Manfaat: kalau WooCommerce response berubah, error jelas di boundary, bukan runtime error random di UI.

---

## 9. Pagination

Gunakan pattern:

```typescript
export async function getProductsPaginated(params: GetProductsParams) {
  const query = new URLSearchParams();
  query.set("per_page", String(params.perPage ?? 20));
  query.set("page", String(params.page ?? 1));
  // ...

  const res = await fetch(`${env.WOOCOMMERCE_URL}/wp-json/wc/v3/products?${query}`, {
    headers: { Authorization: `Basic ${auth}` },
    next: { revalidate: 300 },
  });

  return {
    items: (await res.json()) as Product[],
    total: Number(res.headers.get("x-wp-total") ?? 0),
    totalPages: Number(res.headers.get("x-wp-totalpages") ?? 0),
  };
}
```

WooCommerce menaruh total di header `X-WP-Total` dan `X-WP-TotalPages`.

---

## 10. Search: WooCommerce vs Search Engine Terpisah

### 10.1 Fase 1 — WooCommerce Search
Cukup untuk MVP: `/products?search=xxx`. Kekurangan: lambat untuk katalog besar, tidak ada fuzzy match, tidak ada faceted search.

### 10.2 Fase 2 — Meilisearch / Algolia
Sync produk WooCommerce → index Meilisearch (via webhook + cron). Search lewat client langsung ke Meilisearch (search-only key, aman di browser).

Detail implementasi Meilisearch akan didokumentasikan terpisah saat fase ini dimulai.

---

## 10.3 Route Handler AI di panel admin

Tiga endpoint di `/api/admin/*` memanggil Groq memakai API key sistem. Semuanya
memanggil `requireAuth()` lebih dulu — endpoint ini di luar jangkauan proxy
`/admin`, jadi tanpa itu siapa pun yang tahu alamatnya bisa menghabiskan kuota
atas nama kita.

| Endpoint | Guna | Model | `max_tokens` |
|---|---|---|---|
| `POST /api/admin/format-specs` | Merapikan tempelan spesifikasi jadi tabel | `llama-3.3-70b-versatile` ⚠️ | 1500 |
| `POST /api/admin/generate-short-description` | Deskripsi singkat produk | `llama-3.3-70b-versatile` ⚠️ | 300 |
| `POST /api/admin/pc-prebuild-performance` | Analisis performa paket PC Prebuild — badan: `{ presetId, name, slots }`, balasan: `{ performance }` | `openai/gpt-oss-120b` (`reasoning_effort: low`) | 4000 |

### `pc-prebuild-performance`: angkanya berjangkar (28 Agustus 2026)

Bentuk badan dan balasan **tidak berubah** — yang berubah isi promptnya. Sampai
28 Agustus 2026 angka FPS sepenuhnya berasal dari ingatan model atas nama
produk retail, sehingga bisa meleset berkali lipat dan berubah skala antar
perhitungan. Tiga tambahan menambatkannya:

| Berkas | Perannya |
|---|---|
| [`lib/pc-prebuild/hardware-specs.ts`](../src/lib/pc-prebuild/hardware-specs.ts) | Nama retail → spesifikasi terurai. Model menerima `RTX 4060, VRAM 8GB`, bukan `"VGA GEFORCE RTX 4060 EAGLE OC 8GB"`. |
| [`lib/pc-prebuild/performance-reference.ts`](../src/lib/pc-prebuild/performance-reference.ts) | Tangga GPU, bobot per game, plafon prosesor, batas VRAM/RAM, penskalaan antar sel. ~1.170 token. |
| [`lib/pc-prebuild/fps-plausibility.ts`](../src/lib/pc-prebuild/fps-plausibility.ts) | Menandai urutan sel terbalik & rasio 1% low mustahil, di panel admin. Tidak memperbaiki apa pun. |

**Anggaran token masih lapang:** prompt penuh ~1.945 token dari anggaran 3.500
(`inputTokenBudget` pada `openai/gpt-oss-120b` dengan `max_tokens` 4.000). Kalau
tabel acuannya diperpanjang, ukur ulang — `checkInputFits` menolak lebih dulu
dengan pesan jelas, tapi itu berarti paket berkomponen banyak tidak bisa
dianalisis.

Yang IKUT DIBUANG dan jangan dikembalikan: aturan prompt *"angkanya harus turun
secara masuk akal saat resolusi naik"*. Ia memaksa kurva GPU-bound untuk semua
game, padahal CS2 dan Valorant di 720p dibatasi prosesor — akibatnya paket
ber-prosesor lemah tampil sanggup ratusan FPS hanya karena resolusinya
diturunkan.

Ini tetap perkiraan AI, bukan hasil ukur; hasilnya tetap draf yang disetujui
staff lebih dulu.

### `pc-prebuild-performance`: satu panggilan, dan sempat dua

Selama 24–26 Agustus 2026 endpoint ini menjalankan panggilan KEDUA ke
`openai/gpt-oss-20b` untuk memilih produk pengganti dari katalog, melengkapi
daftar saran upgrade. **Fitur saran upgrade dibuang 26 Agustus 2026** atas
keputusan pemilik produk, dan panggilan keduanya ikut hilang.

Satu hal dari periode itu tetap berlaku kalau suatu saat butuh dua panggilan
lagi: **pisahkan modelnya.** `max_tokens` dipesan di muka terhadap TPM, dan TPM
dihitung PER MODEL — dua panggilan ke model yang sama berebut ember yang sama,
dua model berbeda punya ember masing-masing.

### Token penalaran ikut memakan `max_tokens`

Catatan lama di kedua endpoint produk menyatakan `openai/gpt-oss-*` dan
`qwen/qwen3.6-27b` "membalas 400 Failed to validate JSON" pada mode
`response_format: json_object`. **Itu keliru.** Penyebab aslinya `max_tokens`
yang kekecilan: ketiga model itu menulis token penalaran lebih dulu, dan
penalaran ikut dihitung terhadap `max_tokens`. Kalau jatahnya habis sebelum
JSON-nya keluar, Groq membalas `json_validate_failed` dengan `failed_generation`
kosong — terbaca seperti model yang tidak sanggup, padahal ia cuma terpotong.

Diukur pada prompt analisis performa (input ~1.400 token):

| Model | `max_tokens` | Hasil |
|---|---|---|
| `openai/gpt-oss-120b` | 200 | ❌ `json_validate_failed` |
| `openai/gpt-oss-120b` | 2500 | ✅ 856 token keluar, 3,4 dtk |
| `openai/gpt-oss-120b` | 4000 | ✅ matriks FPS penuh: 2.836 token keluar, 5,9 dtk |
| `qwen/qwen3.6-27b` | 4000 | ✅ |
| `groq/compound` | — | ❌ 413, lalu 429 — lihat di bawah |

Jadi saat memilih model untuk endpoint AI baru: cek dulu daftar model yang
benar-benar ada (`GET https://api.groq.com/openai/v1/models`), dan beri
`max_tokens` yang memuat penalaran, bukan cuma keluarannya.

### `groq/compound` bukan model — ia ROUTER, dan TPM-nya menyesatkan

`GROQ_TPM` mencatat `groq/compound` = 70.000, dan header
`x-ratelimit-limit-tokens` di endpoint itu memang membalas 70.000. **Angka itu
tidak bisa dipakai untuk menghitung muat-tidaknya sebuah permintaan.** Compound
menjalankan model lain di dalamnya, dan yang benar-benar mengikat adalah TPM
model internal itu. Diukur 26 Agustus 2026:

```
429 Rate limit reached for model `meta-llama/llama-4-scout-17b-16e-instruct`
    … tokens per minute (TPM): Limit 30000, Used 27359, Requested 13501
```

Perhatikan `Requested 13501` untuk permintaan berisi 1.255 token input dengan
`max_tokens` 8.000 — router itu **menggandakan** pemakaian karena memanggil
beberapa model internal (terlihat di `usage_breakdown` pada balasan yang
berhasil). Jangan memilih compound berdasarkan angka TPM-nya.

### Kalau keluarannya kebanyakan, perpendek SKEMA-nya dulu, bukan ganti model

Matriks FPS `game × 3 resolusi × 3 setelan` berarti 108 baris untuk dua belas
game. Dengan kunci panjang (`gameId`/`resolution`/`quality`/`avg`/`low`) itu di
luar jangkauan model mana pun yang tersedia di akun ini. Dengan kunci pendek
(`g`/`r`/`q`/`a`/`l`) ia muat lapang di model yang sudah dipakai — 108 dari 108
sel terisi, `finish_reason: "stop"`.

Kuncinya tetap **eksplisit**, bukan array berurutan tanpa nama. Array berurutan
lebih hemat lagi, tapi model yang menukar urutan menghasilkan angka yang salah
secara diam-diam — dan angka FPS yang salah tidak punya gejala apa pun sampai
ada pelanggan yang mengeluh. Pemetaan kunci pendek → bentuk panjang tinggal di
route handler-nya saja; yang tersimpan dan yang dibaca halaman selalu bentuk
panjang.

Ketiganya memakai penjaga yang sama di
[`lib/api/groq/rate-limit.ts`](../src/lib/api/groq/rate-limit.ts): `max_tokens`
DIPESAN di muka terhadap jatah TPM, jadi permintaan dicek muat (`checkInputFits`)
**sebelum** dikirim, dan galat 413/429 diterjemahkan jadi pesan yang berguna
(`rateLimitResponse`) alih-alih JSON mentah berisi id organisasi.

Balasan model diperlakukan sebagai data asing: `pc-prebuild-performance`
menjalankannya lewat parser yang sama dengan yang dipakai saat membaca dari
database (`parsePrebuildPerformance`) — id di luar katalog dibuang, angka
dijepit, teks dipotong. Rinciannya di
[`docs/11-pc-prebuild.md` §9](./11-pc-prebuild.md).

---

## 11. Rate Limiting & Retry

- WooCommerce tidak punya rate limit built-in yang kuat, tapi hosting bisa membatasi.
- Untuk request bulk (misal sync search index), gunakan concurrency limit (misal 3–5 request paralel maks).
- Retry hanya untuk error 500, 502, 503, 504, dan network error. Maks 3 kali dengan exponential backoff.

---

## 12. Yang TIDAK Boleh Dilakukan

- ❌ Fetch WooCommerce langsung dari komponen (`fetch("https://.../wp-json/...")` di dalam Client Component).
- ❌ Expose consumer key/secret via `NEXT_PUBLIC_*`.
- ❌ Cache order & customer data (privacy + data staleness).
- ❌ Fetch di dalam loop tanpa `Promise.all` (waterfall).
- ❌ Skip error handling ("nanti aja" — jangan).
- ❌ Menyimpan data produk permanen ke database Next.js (langgar aturan di 01-business-context.md).

---

## 13. Keranjang: paket PC Prebuild sebagai satu blok (28 Agustus 2026)

Ditambahkan bersama halaman pelanggan `/pc-prebuild` — lihat
[`docs/11-pc-prebuild.md`](./11-pc-prebuild.md).

### Paket TIDAK punya jalur harga sendiri

Satu paket berisi 6–8 produk, dan yang masuk keranjang adalah **komponennya
satu per satu**, bukan satu baris "paket". Tiap baris tetap membawa `productId`
katalog yang sungguhan, jadi `priceCartFromCatalog()` bekerja persis seperti
untuk barang lepas: satu kueri, harga dibaca ulang di server, varian tetap
dibaca dari baris variannya.

Alternatifnya — satu baris keranjang untuk seluruh paket — menuntut jalur harga
KEDUA di server, karena paket tidak punya `productId`. Jalur harga adalah satu-
satunya tempat di repo ini yang paling tidak boleh punya dua versi (CLAUDE.md
§2.7), jadi yang dipilih adalah menjadikannya satu kesatuan di lapisan
**tampilan** saja:

| Lapis | Bentuknya |
|---|---|
| `store/cart.ts` | baris terpisah, masing-masing membawa `bundle: CartBundleRef` |
| `lib/cart/grouping.ts` | `groupCartItems()` mengembalikannya jadi satu blok |
| `/cart`, panel keranjang, `/checkout` | satu blok bernama, satu harga, tanpa harga satuan |
| `prepareCheckoutWhatsApp` | satu nomor bernama di pesan, komponennya menjorok |

`groupCartItems()` dipakai **ketiga** halaman itu. Kalau tiap halaman
mengelompokkan sendiri, cepat atau lambat ada satu yang menampilkan tujuh
komponen berserakan sementara dua lainnya menampilkannya sebagai paket — dan
pelanggan tidak punya cara tahu mana yang benar.

### `CartItem.id` sekarang punya segmen ketiga

```
"123"              produk biasa
"123_456"          varian — 456 yang memegang harga
"123_456_bKUNCI"   komponen paket (varian)
"123__bKUNCI"      komponen paket (bukan varian) — segmen tengah kosong
```

Segmen ketiga membuat satu produk bisa hidup di dua paket sekaligus, atau di
sebuah paket sekaligus berdiri sendiri, tanpa `addItem` menggabungkan keduanya.
**Segmen 0 dan 1 tidak boleh berpindah tempat:** `priceBearingId()` di
`features/checkout/actions.ts` membaca segmen ke-2 untuk menentukan baris mana
yang memegang harga. Ketiga bentuk lama masih beredar di localStorage pelanggan
dan wajib terus dibaca — keranjang tidak pernah dimigrasi.

### `prepareCheckoutWhatsApp`: baris dirakit dari INPUT, bukan dari `cart.lines`

`priceCartFromCatalog()` **menggabungkan** baris berid sama — perilaku yang benar
untuk menghitung, tapi merusak begitu produk yang sama bisa berada di sebuah
paket sekaligus berdiri sendiri: yang tergabung kehilangan paketnya, dan
`unitPriceByCartItemId` cuma terisi untuk salah satu barisnya.

Karena itu hasil kueri dipakai sebagai **kamus harga** (`id → unitPrice`), dan
daftar yang dikirim dirakit dari input klien. Harga yang dipakai tetap
seluruhnya dari katalog; yang datang dari klien hanya id, kuantitas, dan
keterangan paket.

`CheckoutLineInput` bertambah tiga bidang **opsional** — `bundleKey`,
`bundleName`, `bundleQuantity` — dan ketiganya HANYA memengaruhi cara pesan
disusun.

### Potongan paket (17 September 2026)

Satu pengecualian atas "paket tidak punya jalur harga sendiri": potongan
nominal yang ditetapkan staff per paket (`docs/11-pc-prebuild.md` §12).

- `CheckoutLineInput` bertambah `bundlePresetId` (opsional). Ia HANYA dipakai
  mencari paketnya di `PC_PREBUILD_CONFIG`; besar potongan **tidak pernah**
  diterima dari klien. Tanpa bidang ini, id paket dibaca dari awalan
  `bundleKey` (`<presetId>|…`) — keranjang lama tetap bekerja.
- `prepareCheckoutWhatsApp` membaca konfigurasi paket hanya kalau ada baris
  paket, menilai masa berlaku dengan jam server, lalu mengurangkan potongan
  dari total blok SETELAH seluruh komponennya terkumpul.
- Hasilnya bertambah `bundleDiscountByKey` (Rp per SATU paket, dikunci
  `bundleKey`). `/cart`, panel keranjang, dan `/checkout` memakainya untuk
  menggantikan `CartBundleRef.discount` yang tersimpan — pola yang sama dengan
  `unitPriceByCartItemId` menggantikan `CartItem.price`.
- Penjaga "potongan ≥ total satu paket tidak berlaku" dijalankan dua sisi lewat
  `applicablePrebuildDiscount`: server di `prepareCheckoutWhatsApp`, klien di
  `groupDiscount()` (`lib/cart/grouping.ts`). Satu rumus, dua pemanggil.
- Pesan WhatsApp menyebut harga normal dan potongannya terang-terangan di blok
  paket, supaya CS yang menjumlahkan komponen di kasir tahu asal selisihnya.
- `/checkout` membandingkan total katalog dengan total tersimpan lewat
  `groupsTotal(groups, (i) => i.price)`, bukan lagi `getSelectedTotalPrice()` —
  yang terakhir tidak tahu soal potongan paket dan akan selalu menyatakan
  "total disesuaikan".

### Paket yang komponennya hilang TIDAK dikirim, seluruhnya

Kalau satu komponen sudah ditarik dari katalog, **seluruh paketnya** ditahan —
bukan komponennya saja yang dibuang. PC yang kehilangan motherboard-nya bukan
pesanan yang lebih murah, ia pesanan yang tidak bisa dipenuhi, dan totalnya akan
terlihat sah sampai CS membukanya.

Ditegakkan **di server** (`prepareCheckoutWhatsApp`), dan dicerminkan di klien
lewat `isGroupBlocked()` supaya tombolnya tidak menjanjikan sesuatu yang akan
ditolak. Yang memutuskan mengeluarkan paketnya tetap pelanggan; tidak ada yang
dihapus otomatis.

---

## 14. PC Builder: produk bervarian (31 Agustus 2026)

### `fetchBuilderProducts` tidak lagi mengunci `type: "SIMPLE"`

Filternya kini `type: { in: ["SIMPLE", "VARIABLE"] }`, ditambah cabang `OR`
untuk induk VARIABLE yang harganya nol tapi variannya berharga — tanpa cabang
itu seluruh produk bervarian tetap hilang walau filternya sudah longgar.
VARIATION **tidak** ikut: ia dipilih lewat induknya, bukan berdiri sendiri di
grid.

Pelonggaran ini SATU PAKET dengan
`features/builder/components/variation-picker-dialog.tsx`. Kuncinya dulu ada
justru karena wizard tidak punya cara memilih varian; kalau dialog itu suatu
hari dibongkar, kuncinya harus kembali bersamanya.

### Yang masuk rakitan adalah id baris VARIATION

Baris varian juga sebuah `Product` dengan harga, stok, dan SKU sendiri. Karena
itu `BuilderProduct.id` diisi id variannya, dan seluruh jalur hilir tidak
berubah sama sekali:

| Jalur | Perlakuannya |
|---|---|
| `priceCartFromCatalog()` | produk biasa, satu id |
| `/build-pc/print?items=` | format `stepId:productId:qty` tetap, tautan lama tetap sah |
| `recordPcBuildQuote()` | satu baris item, seperti komponen lain |
| `SavedPcBuild.items` | `{ stepId, productId, quantity, price }` tetap |

Alternatifnya — menyimpan id induk + `variationId` terpisah — menuntut
perubahan di kelima bentuk di atas sekaligus, termasuk format URL yang sudah
tersebar lewat WhatsApp. Jalur harga adalah tempat yang paling tidak boleh
disentuh tanpa alasan (CLAUDE.md §2.7).

Konsekuensi yang harus diingat: `BuilderProduct.attributes` untuk pilihan
varian diisi dari **INDUK**, bukan dari baris variannya. Atribut sebuah varian
adalah pembedanya (Kapasitas, Warna); socket sebuah motherboard tidak pernah
tercatat di sana, dan memakai atribut varian akan membuat langkah yang
bergantung pada socket membuang pilihan yang sebenarnya cocok — diam-diam.

### Opsi yang dipilih dilaporkan terpisah, tidak disambung ke `name`

Tiga lapisan baca bertambah dua medan, keduanya `null` untuk komponen biasa:

| Lapisan | Medan baru |
|---|---|
| `PricedCartLine` (`cart-pricing.ts`) | `parentName`, `variationLabel` |
| `QuoteLineItem` (`pc-build-quotes.ts`) | `parentName?`, `variationLabel?` |
| `ResolvedBuildItem.product` (`saved-pc-builds.ts`) | `variationLabel` |

Semuanya dirangkai lewat satu aturan di
[`lib/utils/variation.ts`](../src/lib/utils/variation.ts), yang menyusun label
dari **nilai atribut** — bukan dari `name`. Nama baris varian tidak bisa
dipercaya sebagai pembeda: varian warisan impor WooCommerce sering hanya
mengulang nama induknya utuh, sehingga dua baris bisa terbaca identik untuk dua
barang berbeda harga.

`name` sendiri sengaja TIDAK diubah isinya. `prepareCheckoutWhatsApp`
memakainya apa adanya untuk pesan pemesanan dan daftar barang yang hilang;
menyisipkan label ke dalamnya berarti mengubah jalur checkout demi kebutuhan PC
Builder. Karena itu pula `PrepareCheckoutResult.lines` sekarang bertipe
`CheckoutResultLine` sendiri, bukan meminjam `PricedCartLine` — ia memang tidak
pernah mengisi kedua medan itu.

`QuoteLineItem` menumpang kolom `items` yang bertipe Json, jadi tambahan ini
**tidak butuh migrasi** dan tidak merusak quotation lama: yang dicetak sebelum
medan ini ada tinggal tidak memilikinya, dan pembacanya jatuh ke `name`.
Keduanya juga TIDAK ikut ke `computeContentHash` — varian berbeda sudah pasti
id berbeda, jadi menambahkannya tidak memisahkan apa pun yang belum terpisah,
tapi akan menerbitkan kode baru untuk quotation lama yang isinya tidak berubah.

### "Total sebelum diskon" & "Anda hemat" (6 Oktober 2026)

Panel `/build-pc`, PDF quotation (`/build-pc/print`), dan `/q/<token>`
menampilkan total normal yang dicoret, total akhir, dan "Anda hemat Rp …" —
HANYA kalau ada komponen yang benar-benar didiskon katalog (`salePrice` yang
masih berlaku). Ketiganya memakai satu rumus,
[`lib/pc-builder/savings.ts`](../src/lib/pc-builder/savings.ts): hemat =
Σ (`regularPrice` − harga dibayar) × qty untuk baris yang `regularPrice`-nya di
atas harga dibayar; total sebelum diskon = total tersimpan + hemat. Tidak ada
harga baru yang lahir — keduanya angka katalog, hemat hanya keterangan atas
selisihnya (CLAUDE.md §2.7).

| Lapisan | Medan baru |
|---|---|
| `PricedCartLine` (`cart-pricing.ts`) | `regularUnitPrice` — checkout tidak membacanya |
| `PrepareBuildResult` (`actions-whatsapp.ts`) / `BuilderPricing` | `regularUnitPriceByProductId` |
| `QuoteLineItem` (`pc-build-quotes.ts`) | `regularPrice?` — diisi hanya untuk baris yang didiskon |
| `RevisionSeedItem` / `RevisionLoad` | `regularPrice?` / `hargaNormalSnapshot` |

Aturan yang wajib dijaga:

- **Quotation yang terbit sebelum medan ini ada TIDAK diberi hemat.** Harga
  normal pada hari itu tidak pernah dicatat, dan mengisinya dari katalog hari
  ini membuat angka di dokumen lama bergeser sendiri — melanggar jaminan
  "alamat yang sama selalu memberi dokumen yang sama persis" di halaman cetak.
- **Harga normal selalu berpasangan dengan harga yang dipakai.** Revisi yang
  mempertahankan harga lama ikut mempertahankan harga normal lamanya (boleh
  tidak ada); "Gunakan harga terbaru" mengambil keduanya dari katalog.
- **Panel builder memakai urutan sumber yang sama dengan `unitPriceOf`**
  (revisi → katalog server → data saat komponen dipilih), dan baris hemat
  disembunyikan sampai katalog terbaca minimal sekali serta selama pemeriksaan
  harga `loading`/`error` — supaya obral basi di localStorage tidak terbaca
  sebagai hemat.
- `regularPrice` TIDAK ikut ke `computeContentHash`.
- **Lencana persen (9 Oktober 2026).** Kartu "Anda hemat" di PDF dan `/q/<token>`
  menampilkan `−N%` dari `savingsPercent()` di berkas yang sama: hemat ÷ total
  sebelum diskon, dibulatkan KE BAWAH supaya tidak pernah melebihi selisih
  sebenarnya. Keterangan atas dua angka katalog, bukan sumber potongan.
- **PC Prebuild ikut memakai rumus ini (19 Oktober 2026).** `selectionPrice()`
  (`features/pc-prebuild/lib/selection.ts`) memanggil `summarizeBuildSavings`
  dan `savingsPercent` untuk tangga Diskon++ di halaman paket dan PDF-nya.
  `PrebuildProduct` (`lib/pc-prebuild/resolve.ts`) dan `PrebuildOption`
  karena itu membawa `regularPrice` — kunci `unstable_cache`-nya naik ke
  `pc-prebuild-products-v2-…`. Harga yang dijumlahkan tetap `price`; keranjang
  dan checkout tidak membaca medan baru ini. Rinciannya di
  `docs/11-pc-prebuild.md` §12.

---

## ~~Sinkronisasi WooCommerce~~ — DIHAPUS 22 September 2026

Seluruh jalurnya sudah tidak ada lagi di repo:

| Yang dihapus | Isinya |
|---|---|
| `src/app/admin/(panel)/sinkronisasi/` | halaman panel + `sync-view.tsx` |
| `src/app/api/admin/sync/{preview,apply,import}/` | tiga route handler |
| `src/lib/api/woocommerce/sync/` | tujuh berkas: preview, diff, apply, import, local, remote, types |
| `src/lib/api/woocommerce/client.ts` | klien REST `/wp-json/wc/v3` — satu-satunya pemakai `WOOCOMMERCE_CONSUMER_KEY/SECRET`, yang ikut dihapus dari `config/env.ts` |
| izin `sinkronisasi` | dari `ADMIN_PAGES` & menu sidebar |

**Kenapa.** Situs WordPress lama sudah tidak terjangkau dari mana pun — halaman
ini sendiri sudah dinonaktifkan lebih dulu dengan catatan bahwa pilihannya bukan
cuma "hidupkan lagi" melainkan juga "pensiunkan sekalian". Migrasi produknya
sendiri tuntas: 3.326 dari 3.330 produk induk bersumber `WOO`, dan antrean dorong
balik kosong. Yang tersisa hanyalah kode yang tidak bisa dijalankan, ditambah
sepasang kunci baca-tulis katalog yang wajib diisi di environment untuk sesuatu
yang tidak pernah dipanggil.

**Yang TIDAK ikut dihapus,** dan alasannya:

- `ProductSource.WOO` beserta kolom `woo_id` — asal-usul tiap produk tetap
  tercatat, dan itu yang membedakan produk hasil migrasi dari produk buatan
  sendiri. Lihat catatan `createProductFromSync` di `products.ts`.
- Antrean dorong-balik (`product_sync_jobs`, `lib/sync/enqueue.ts`) — dipanggil
  `products.ts` setiap produk berubah. Membuangnya butuh migrasi skema, jadi ia
  keputusan tersendiri, bukan efek samping penghapusan ini.
- `lib/sync/constants.ts` (`SYNC_PUSHED`/`SYNC_FAILED`) — sudah nol importer
  sejak sebelum penghapusan ini; ia bagian dari antrean di atas.
- `WOOCOMMERCE_URL` — masih dipakai blog (`/wp-json/wp/v2`) dan sebagai host
  gambar produk lama.

**Baris `role_permissions` dengan `page = 'sinkronisasi'`** menjadi yatim. Tidak
berbahaya — `muatIzinUser()` membuang kunci yang tidak dikenal saat membaca, dan
editor peran tidak menyalinnya kembali saat peran disunting. Bersihkan lewat
satu `DELETE` kalau mau rapi.

Riwayat lengkap fitur ini — pratinjau, diff, penerapan harga, importer produk
baru — ada di git sampai commit sebelum penghapusan.

## 15. Banner: kampanye penaung (`banner_batches`) — 31 Agustus 2026

Model `BannerBatch` sudah ada di skema sejak commit `87fe725` (29 Agustus),
tapi tanpa satu baris kode pun yang memakainya. Bagian ini mencatat lapisan
data yang akhirnya mengisinya.

### Dua lapisan, satu query

| Berkas | Isinya |
|---|---|
| [`lib/api/banners.ts`](../src/lib/api/banners.ts) | banner + relasi `batch` |
| [`lib/api/banner-batches.ts`](../src/lib/api/banner-batches.ts) | CRUD kampanye untuk panel admin |

`banner-batches.ts` **tidak** memakai `unstable_cache`. Gerbang tayang milik
kampanye dibaca lewat `include: { batch: true }` di `getActiveBanners()` — satu
query, satu entri cache, satu tag (`promo-banners`). Cache kedua hanya menambah
tempat yang bisa basi sendiri, dan yang basi di sini berarti banner promo
tayang atau hilang di waktu yang salah.

### Gerbangnya dihitung saat dibaca, sama seperti jadwal banner

`effectiveBannerState()` di [`lib/utils/banner.ts`](../src/lib/utils/banner.ts)
menggabungkan dua jadwal: banner baru tayang kalau **dirinya sendiri DAN
kampanye penaungnya** sama-sama sedang tayang. Perhitungannya tetap di luar
`unstable_cache` dengan alasan yang sudah ditulis di berkas itu — "sekarang"
yang dipakai harus saat permintaan, bukan saat entri cache dibuat.

Fungsinya murni (tanpa Prisma) supaya daftar di admin dan penyaring di beranda
memakai aturan yang sama persis. Kalau lencana "Tayang" di admin dan isi
beranda bisa berbeda, yang salah bukan datanya — melainkan ada dua aturan.

### Kampanye yang dihapus BERHENTI menjadi gerbang

`softDeleteBatch()` hanya mengisi `deletedAt` (CLAUDE.md §2.8 — ini data
operasional HNS, dan barisnya justru arsip kampanyenya). Baik
`getActiveBanners()` maupun daftar admin menyaring kampanye ber-`deletedAt`
menjadi `null` sebelum dipakai sebagai gerbang: setelah dihapus ia tinggal
label pada tiap banner, bukan lagi penentu tayang.

Akibat yang disengaja: menghapus kampanye yang sedang mematikan banner membuat
banner itu kembali mengikuti setelannya sendiri — dan bisa langsung tayang.
Karena itu `getAllBatches()` ikut menghitung `heldBannerCount`, dan dialog
konfirmasi hapus menyebut angkanya sebelum staff menekan Hapus. Alternatifnya
(kampanye terhapus tetap menahan) membuat banner bisa tersembunyi selamanya
oleh baris yang sudah tidak muncul di layar mana pun.

### Revalidation

Seluruh aksi kampanye (`createBannerBatch`, `updateBannerBatch`,
`deleteBannerBatch` di `app/admin/(panel)/banner/actions.ts`) memanggil
`revalidateBannerPages()` yang sama dengan aksi banner: tag `promo-banners`,
lalu `/admin/banner` dan `/`. Mengubah jadwal kampanye mengubah isi beranda,
jadi keduanya tidak boleh dipisah.

### Urutan tampil: blok kampanye dulu, lalu `sortOrder`

`sortBannersForDisplay()` (di `lib/utils/banner.ts`) adalah satu-satunya aturan
urutan, dipakai `getActiveBanners()` **dan** daftar admin:

1. Banner milik kampanye yang **sedang tayang** naik ke depan sebagai satu
   blok — kalau kampanyenya punya enam banner, keenamnya yang pertama dilihat
   pengunjung.
2. Di dalam masing-masing blok, urut menurut `sortOrder`.

Kampanye yang belum mulai, sudah berakhir, dimatikan, atau dihapus tidak
mengunci apa pun; anggotanya ikut antre seperti banner biasa.

### `sortOrder` hanya ditulis oleh `reorderBanners`

Kolom isian "Urutan Tampil" sudah **dibuang** dari formulir banner. Kotak angka
dan daftar seret adalah dua sumber kebenaran untuk hal yang sama, dan yang satu
menimpa yang lain tanpa diketahui staff — persis yang sudah diperingatkan
komentar di `prisma/schema.prisma`.

| Operasi | Perlakuan `sortOrder` |
|---|---|
| `createBanner()` | `max(sortOrder) + 1` — banner baru selalu paling bawah |
| `updateBanner()` | tidak disentuh sama sekali |
| `reorderBanners(ids)` | menulis ulang **seluruhnya** jadi 0..n-1 dalam satu transaksi |

`ids` wajib memuat SELURUH banner, bukan hanya yang sedang tayang: menulis ulang
sebagian membuat nomor yang tidak ikut ditulis bertabrakan dengan yang baru, dan
dua banner yang berbagi nomor membuat beranda memilih salah satunya sembarang.
Satu transaksi dipakai supaya tidak pernah ada keadaan separuh lama separuh baru.

Di sisi klien urutannya ditahan `useOptimistic`, bukan state biasa — baris pindah
seketika saat dilepas, lalu kembali mengikuti data server begitu
`router.refresh()` selesai. Tidak ada salinan urutan yang hidup sendiri di klien.

---

## 15. Pemindaian QR & barcode di kolom pencarian (1 September 2026)

Tombol kamera di ujung kanan kolom pencarian membuka pemindai penuh layar.
Sasarannya stiker yang tertempel di barang display: QR produk yang dicetak dari
`/admin/produk`, dan barcode SKU dari gudang.

### `GET /api/products/resolve`

Menukar identitas hasil pemindaian menjadi slug halaman produk.

| Query | Sumber | Jawaban |
|---|---|---|
| `?id=34394` | QR produk, isinya tautan pendek `/p/<id>` | `{ slug, variationSku: null }` |
| `?sku=ABC123` | barcode SKU | `{ slug, variationSku }` |

- `?id=` memakai `getProductById()`, yang mencari lewat **`wooId`** — nomor yang
  sama dengan yang dipakai QR dan `/p/[id]`. Bukan primary key `Product.id`.
- `?sku=` memakai `getProductSlugBySku()`, pencocokan **persis** (kolomnya
  `@unique`, jadi paling banyak satu hasil). Kalau SKU itu milik sebuah varian,
  yang dikembalikan **slug induknya** plus SKU variannya — varian di sini adalah
  baris `Product` tersendiri dengan `parentId`, dan halamannya tidak dirancang
  berdiri sendiri.
- `404` berarti "tidak ada", dan itu jawaban yang sah: pemindai memakainya untuk
  jatuh ke `/search?q=<sku>`, yang memang sudah mencocokkan SKU secara longgar.
  `resolveScannedProduct()` karena itu mengembalikan `null` untuk 404 dan hanya
  melempar untuk kegagalan jaringan/server.

### Kenapa tidak langsung `router.push('/p/<id>')`

`/p/[id]` itu Route Handler yang menjawab dengan redirect 301, bukan sebuah
page. Menuju ke sana lewat router klien berarti bergantung pada penanganan
redirect di tengah navigasi RSC, dan pemindainya kehilangan kesempatan berkata
"produk tidak ditemukan" — orang akan mendarat di `/shop` tanpa penjelasan.

### Preselect varian lewat `?sku=`

`/product/[slug]` membaca `searchParams.sku` dan menerjemahkannya jadi
`initialSelected` untuk `ProductDetail`. Hanya dipakai kalau **seluruh** atribut
pembeda berhasil dipetakan; pilihan setengah jadi lebih membingungkan daripada
tidak memilih apa pun.

Membaca `searchParams` di sini tidak mengorbankan pra-render apa pun: halaman
itu memang sudah dinamis karena `resolveSiteUrl()` membaca `headers()`, dan
tidak ada `generateStaticParams`. `alternates.canonical` menunjuk URL bersih
tanpa `?sku=` supaya mesin pencari tidak membaginya jadi halaman duplikat.

### Hasil pindaian adalah masukan yang tidak dipercaya

`parseScannedCode()` (`features/search/lib/`) menolak kode dari domain asing.
Lapis yang sebenarnya menentukan bukan daftar izinnya, melainkan bahwa yang
diambil dari URL **hanya identitas produk** — id atau slug — lalu path-nya
disusun ulang sebagai path relatif. Meneruskan `url.href` apa adanya akan
mengubah kamera jadi open redirect yang tidak terlihat seperti open redirect,
karena siapa pun yang bisa menempelkan stiker di area display ikut menentukan
tujuannya. Jangan "sederhanakan" bagian itu.

Daftar host resminya tinggal di `lib/utils/trusted-host.ts` — dipakai bersama
oleh `site-url.ts` (server) dan parser ini (klien), supaya tidak ada dua daftar
izin yang harus diingat untuk diperbarui bersamaan.

### Kotak bidik itu batas baca, bukan hiasan (1 September 2026)

Versi pertama membaca **seluruh** bingkai kamera, jadi kode apa pun yang
kebetulan masuk layar ikut terbaca meski jelas di luar kotak — staff mengarahkan
ke satu barang lalu mendarat di produk sebelahnya. Sekarang `computeSourceRect()`
menerjemahkan kotak di layar menjadi koordinat di dalam bingkai kamera, dan
kedua jalur baca (native `BarcodeDetector` maupun ZXing) membaca dari canvas
potongan yang sama. Tidak ada jalur yang diam-diam masih membaca seluruh layar.

Perhitungannya harus mengikuti `object-cover` pada elemen video — video
diperbesar sampai menutupi elemen, lalu kelebihannya dipotong rata di kedua sisi
— dikali `cssZoom`. Kalau kelas CSS video diubah (mis. jadi `object-contain`),
rumus itu **wajib** ikut diubah, kalau tidak potongannya meleset tanpa gejala
yang kelihatan: kamera tetap menyala, cuma hasil bacanya salah sasaran.

### Resolusi kamera sengaja tidak dipatok

`getUserMedia` dulu meminta `width/height: { ideal: 1280/720 }`, dan itulah sebab
gambarnya terlihat "zoom banget": meminta bingkai 16:9 dari sensor yang rasionya
lain membuat browser memotong bingkai, lalu `object-cover` memotongnya sekali
lagi supaya menutupi layar ponsel yang jangkung. Dua pemotongan bertumpuk
menyisakan bagian tengah saja. Dibiarkan memilih sendiri, kamera memberi bidang
pandang penuhnya — tampilan "1x" yang diharapkan. Jangan kembalikan patokan itu.

Perbesaran sekarang dikendalikan tombol 1x/2x/3x: lewat lensa (`applyConstraints`
dengan `zoom`) kalau perangkatnya sanggup, dan sisanya ditambal digital lewat
CSS. iPhone selalu jatuh ke jalur digital — Safari tidak mendukung constraint
`zoom` sama sekali.

### Jeda sebelum berpindah halaman

Pembacaan sering selesai dalam puluhan milidetik, dan berpindah secepat itu
terbaca sebagai layar yang melompat sendiri. `FEEDBACK_MS` menahan layar tunggu
sebentar sambil menyebut nama produk yang dituju — karena itu
`/api/products/resolve` ikut mengembalikan `name`. Menutup panel selama jeda itu
membatalkan perpindahannya (`cancelledRef`); tanpa itu halaman produk tetap
muncul beberapa ratus milidetik setelah orangnya jelas-jelas membatalkan.

---

## 16. Unggahan berkas: `POST /api/admin/media` (1 September 2026)

Satu-satunya endpoint unggah di project ini. Delapan komponen admin memakainya
(produk, varian, banner, brand, logo game, gambar preset PC prebuild, video
produk), dan semuanya bermuara ke `uploadMedia()` di
`lib/api/cloudflare/r2.ts` → Cloudflare R2.

### Jenis berkas ditentukan dari isi berkas, bukan dari kiriman klien

Pemeriksaannya ada di `lib/validators/media-upload.ts` dan dipanggil **dari
dalam `uploadMedia()`**, bukan dari route. Alasannya sama dengan yang membuat
`requireOwner` menolak jadi pemeriksaan terpusat (lihat `lib/auth/index.ts`):
penjaga yang harus diingat setiap pemanggil baru cepat atau lambat terlewat.
Selama unggahan lewat `uploadMedia()`, tidak ada jalur yang lolos.

| Diterima | Batas |
|---|---|
| `image/jpeg`, `image/png`, `image/webp`, `image/avif`, `image/gif` | 8 MB |
| `video/mp4`, `video/webm` | 4 MB |

Tiga hal yang perlu diingat saat menyentuh area ini:

1. **`file.type` dan `file.name` kiriman klien tidak dipercaya sama sekali.**
   Jenis berkas dibaca dari magic bytes; `ContentType` objek R2 dan ekstensi
   nama objek dua-duanya diturunkan dari hasil pembacaan itu. Ini bukan
   kerewelan: sebelum ada pemeriksaan ini, `ContentType` diambil mentah dari
   klien, jadi sebuah .html yang diunggah akan benar-benar dieksekusi browser
   saat dibuka dari `media.hnsitcenter.com` — permanen, di domain yang melayani
   seluruh gambar produk.
2. **SVG ditolak dan punya pesan sendiri.** Ia satu-satunya "gambar" yang lolos
   saringan `accept="image/*"` di browser tapi boleh memuat skrip. Kalau suatu
   saat SVG benar-benar dibutuhkan, jalurnya adalah sanitasi + penyajian sebagai
   `Content-Disposition: attachment`, bukan melonggarkan daftar ini.
3. **`accept` pada `<input type="file">` bukan pengaman.** Ia cuma menyaring
   dialog pemilih berkas dan dilewati begitu saja oleh permintaan yang dibuat
   langsung. Nilainya diambil dari `IMAGE_ACCEPT_ATTRIBUTE` /
   `VIDEO_ACCEPT_ATTRIBUTE` di berkas validator supaya daftar yang ditawarkan ke
   staff tidak pernah berbeda dari yang benar-benar diterima server — tapi yang
   menahan tetap `validateUpload`.

### Balasan

| Status | Kapan |
|---|---|
| `200` | `{ id, source_url, alt }` |
| `400` | Berkas ditolak: jenis tidak diterima, SVG, atau berkas kosong |
| `413` | Melebihi batas ukuran jenisnya |
| `401` | Belum login (`requireAuth`) |
| `503` | R2 belum dikonfigurasi, atau unggahan ke R2 gagal |

Pesan `503` sengaja generik. Error mentah dari AWS SDK **tidak** diteruskan ke
browser karena isinya bisa memuat endpoint `<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`
beserta detail penandatanganan permintaan; detail lengkapnya tetap masuk
`console.error` di server. Jangan "membantu" debugging dengan mengembalikan
`error.message` ke klien di endpoint ini.

### Batas ukuran video menempel pada batas platform

4 MB dipilih karena request body serverless Vercel dibatasi sekitar 4,5 MB —
berkas yang lebih besar putus di tengah jalan tanpa keterangan yang bisa dibaca
staff. Video yang lebih besar dipasang lewat tab **Link** di `video-uploader.tsx`
(YouTube), bukan diunggah ke R2. Kalau hosting-nya suatu saat pindah dan batas
itu hilang, `MAX_VIDEO_BYTES` boleh dinaikkan — tapi ingat `uploadMedia()`
menahan seluruh isi berkas di memori proses, jadi angkanya tetap tidak boleh
bebas.

---

## 17. Filter merek di sidebar toko hanya memuat merek yang terpakai (1 September 2026)

`/shop` dan `/search` dulu memanggil `getBrands()` — seluruh isi tabel `brands`,
tanpa syarat apa pun. Akibatnya membuka kategori Laptop tetap menampilkan 124
opsi merek, termasuk merek printer dan kursi gaming yang tidak punya satu pun
laptop. Sekarang keduanya memakai **`getAvailableBrands(params)`** di
`lib/api/woocommerce/brands.ts`. Diukur pada 1 September 2026: `/shop` polos 124
opsi, `/shop?category=laptop` 15 opsi.

`getBrands()` **tetap ada dan tetap dipakai** oleh form produk di admin panel —
di sana staff justru harus bisa memilih merek apa pun, termasuk yang belum
dipakai produk mana pun.

### Ini soal isi daftar opsi, bukan hasil pencarian

Query produknya tidak disentuh sama sekali. Produk yang `brandId`-nya null tetap
tampil di grid seperti biasa — ia hanya tidak diwakili opsi apa pun di kotak
"Merek", karena tidak ada nama merek yang bisa dicentang. Angkanya nyata: dari
241 produk di kategori Laptop, 174 punya merek dan **67 sisanya tidak** — dan 67
produk itu tetap terlihat pembeli.

### Dua hal yang mudah dirusak saat menyunting ulang

1. **Filter merek dikeluarkan dari `where` facet-nya.** Kalau ikut dimasukkan,
   mencentang "Asus" akan menghapus semua merek lain dari daftar dan multi-pilih
   jadi mustahil. Diperiksa: `?category=laptop&brand=asus` tetap menampilkan 15
   opsi.
2. **Merek yang sedang tercentang selalu ikut ditampilkan**, walaupun kombinasi
   filternya menghasilkan nol produk. Tanpa ini,
   `?category=laptop&brand=asus&minPrice=1&maxPrice=2` membuat checkbox Asus
   lenyap padahal filternya masih aktif — pembeli melihat "0 produk" tanpa ada
   yang bisa dilepas. Diperiksa: opsinya tetap 1, bukan 0.

### Kenapa `buildPrismaWhere` diekspor

Facet ini memakai fungsi yang sama persis dengan daftar produknya
(`lib/api/woocommerce/products.ts`). Kalau ia menyusun `where`-nya sendiri,
keduanya akan berbeda diam-diam begitu ada filter baru ditambahkan di satu sisi
saja — dan bedanya muncul sebagai opsi merek yang hasilnya kosong, persis bug
yang diperbaiki di sini. Paginasi dan urutan sengaja TIDAK ikut masuk
`AvailableBrandsParams`: keduanya tidak memengaruhi merek mana yang tersedia,
dan kalau ikut jadi kunci cache, setiap pindah halaman membuat entri cache baru
untuk daftar yang isinya sama.

---

## 18. Dashboard admin (`/admin`) & penyaring kondisi produk (14 September 2026)

Halaman Overview admin dulu seluruhnya placeholder (angka penjualan karangan,
grafik, "Pesanan Terbaru"). Sekarang ia berisi lima kartu dari data Prisma asli:

| Kartu | Sumber (`lib/api/admin-dashboard.ts`) | Penyaring | Izin |
|---|---|---|---|
| Total produk (semua / simple / bervariasi + jumlah varian) | `getProductTypeTotals` | kategori induk | `produk` |
| Produk tanpa SKU — kelompok simple & varian | `getProductFlagSummary("missing-sku")` | kategori induk | `produk` |
| Stok kosong — kelompok simple & varian | `getProductFlagSummary("empty-stock")` | kategori induk | `produk` |
| Belum ada foto utama — kelompok produk (simple + induk bervariasi) & varian *(ditambahkan 15 Sep 2026)* | `getProductFlagSummary("missing-image")` | kategori induk | `produk` |
| 10 produk terbaru (`importedAt`) | `getLatestProducts` | — | `produk` |
| 20 log produk terakhir | `getRecentProductLogs` | harga (bawaan) / semua / per aksi | `logs` |

- **Tanpa cache**, sengaja: staff memakai dashboard untuk memeriksa apakah SKU
  atau stok yang baru diisi sudah keluar dari daftar.
- **Semua hitungan produk hanya terbit + draft** (`ACTIVE_PRODUCT_STATUSES`).
  Varian dihitung hanya kalau varian DAN induknya aktif.
- **Mengganti penyaring memanggil server action** (`app/admin/(panel)/_overview/actions.ts`),
  bukan mengubah URL: tiap kartu berdiri sendiri, dan mengganti kategori di satu
  kartu tidak merender ulang kartu lain. Data awal tetap dirender server. Action
  memeriksa izin ulang — menyembunyikan kartu di halaman bukan pengamanan.
- `/admin` **tidak** memakai `requirePageView`: ia tujuan pengalihan halaman yang
  ditolak. Kartu disaring per izin; user tanpa izin `produk` maupun `logs`
  melihat pesan kosong.

### Satu definisi "bermasalah", dua pemakai

`lib/api/woocommerce/product-health.ts` adalah satu-satunya tempat yang
mendefinisikan SKU kosong (`sku` NULL atau `""`) dan stok kosong
(`OUTOFSTOCK` **atau** `stockQty <= 0`). Dashboard menghitung darinya, dan
`buildPrismaWhere` menyaring daftar produk darinya lewat parameter baru
`flag`. Diverifikasi 14 Sep 2026: angka kartu = jumlah baris daftar untuk semua
kategori, AKSESSORIES KOMPUTER, dan LAPTOP & PC — mis. SKU kosong 1.617 simple /
656 induk bervariasi.

Jangan menyusun ulang kondisi ini di tempat lain. Kalau definisinya berubah,
ubah di berkas itu supaya kartu dan daftar tetap bernilai sama.

**Produk bervariasi ditandai lewat variannya.** Induk memang lazim tanpa SKU dan
stok sendiri. Daftar admin hanya berisi induk, jadi "Lihat semua" untuk varian
membuka daftar INDUK yang punya minimal satu varian aktif bermasalah, dan tabel
menampilkan keterangan "N varian tanpa SKU / stok kosong"
(`countFlaggedVariationsByParent`). Varian tidak punya baris
`product_categories` sendiri (0 baris per 14 Sep 2026), jadi cakupan kategorinya
dibaca dari induk.

**Pengecualian: foto utama kosong (`missing-image`, 15 Sep 2026).** Kondisinya
`images: { none: { url: { not: "" } } }` — tidak ada satu pun baris
`product_images` ber-URL. Berbeda dari SKU dan stok, induk bervariasi juga
diperiksa lewat barisnya SENDIRI (`flagAppliesToParent`), karena foto induk
itulah yang tampil di kartu toko. Akibatnya:

- Kelompok pertama di kartu berlabel "Produk" (simple + induk bervariasi), bukan
  "Produk simple", dan baris induk diberi lencana "Bervariasi".
- Daftar `flag_filter=missing-image` memuat induk yang bermasalah karena dirinya
  sendiri MAUPUN karena variannya, jadi tidak ada satu angka kartu yang sama
  dengan jumlah barisnya. Tautan kartu untuk flag ini sengaja tanpa angka.
- Varian yang "meminjam" foto induk sebenarnya menyimpan URL itu sebagai baris
  miliknya sendiri, jadi tidak terhitung kosong.
- URL yang terisi tapi menjawab 404 **tidak** terdeteksi — memeriksa ribuan URL
  dari server terlalu mahal. Storefront menanganinya lewat `ProductImage`
  (lihat di bawah).

### Foto produk kosong/rusak di storefront (15 Sep 2026)

`mapWooProductToUI` kini mengisi `image_url: null` untuk produk tanpa foto,
bukan lagi `/images/placeholder.svg`. URL placeholder yang terisi membuat
`components/ui/product-image.tsx` mengira ada foto, sehingga pelanggan melihat
kotak "No Image" berbahasa Inggris yang tidak ikut tema gelap. Builder juga
tidak lagi memakai `/placeholder.jpg` (berkasnya memang tidak pernah ada).

Setiap foto produk di storefront dirender lewat `ProductImage`, yang menangani
dua kasus sekaligus: `src` kosong (keputusan server) dan URL yang gagal dimuat
(`onError`, hanya bisa diketahui peramban). Prop `fallback` mengganti ikon
bawaan saat kotak kosong perlu tetap informatif — mis. nama opsi di strip varian.
Pengecualian: halaman cetak `/build-pc/print` masih memakai `<img>` biasa di
Server Component.

### Parameter baru di `/admin/produk`

| Parameter | Nilai | Catatan |
|---|---|---|
| `status_filter` | + `active` | Terbit + draft. Dipakai semua tautan dari dashboard. |
| `flag_filter` | `missing-sku`, `empty-stock`, `missing-image` | Menggantikan `status_filter=empty_stock` lama, yang masih diterima. Stok kosong kini juga menjaring varian dan `stockQty <= 0`. |
| `category_filter` | id kategori | Kategori beserta seluruh keturunannya (`resolveCategoryScope`). Id tak dikenal = hasil kosong, bukan semua produk. |

`PRICE_ACTIONS`, label aksi, warna lencana, dan `formatLogValue` dipindah dari
halaman/tabel Logs ke `lib/logs/actions.ts` supaya kartu log dan halaman Logs
tidak bisa tampil berbeda.

## 19. `/verify` — alat cek quotation untuk kasir (15 September 2026)

Sampai 15 Sep 2026 `/verify` dan `/verify/[code]` terbuka untuk siapa pun.
Sekarang keduanya hanya untuk akun admin yang perannya punya izin **`verify`**
("Verifikasi Rakitan (/verify)" di Manajemen User → Peran). Halamannya sengaja
tetap di luar `/admin`: kasir hanya berurusan dengan verifikasi, jadi panel
admin (sidebar, dashboard) tidak ada gunanya bagi mereka.

### Tiga lapis penjaga

| Lapis | Yang diperiksa | Tanpa akses |
|---|---|---|
| `src/proxy.ts` (matcher `/verify`, `/verify/:path*`) | cookie sesi admin saja (Edge, tanpa Prisma) | redirect ke `/` |
| `page.tsx` keduanya: `requirePageView("verify", { deniedRedirect: "/" })` | izin peran dari DB | redirect ke `/` |
| `GET /api/admin/pc-build-quotes/search` | `requirePermission("verify", "view")` | 401 / 403 JSON |

Yang tanpa akses dikirim ke **beranda**, bukan halaman login — pengunjung tanpa
sesi yang paling sering sampai ke sini adalah pelanggan yang mengklik kode di
PDF quotation-nya sendiri. Kasir yang belum masuk cukup login lalu membuka
tautannya lagi.

Staff lama tanpa `roleId` ikut mendapat akses lewat fallback `muatIzinUser`
(staff = edit semua kecuali `pelanggan` & `harga-modal`). Peran dinamis harus
diberi izin `verify` secara eksplisit.

### Kode di PDF adalah tautan

`/build-pc/print` membungkus nomor quotation dengan
`<a href="${resolveSiteUrl()}/verify/KODE">`. Alamatnya mutlak karena PDF dibuka
di luar browser, dan lewat `resolveSiteUrl()` supaya tidak menjadi
`0.0.0.0:3000` di balik proxy atau host palsu dari header `Host`.

### Kode juga ikut di pesan Konsultasi WhatsApp (18 September 2026)

Tombol **Konsultasi** di PC Builder (`prepareBuildWhatsApp`,
`features/builder/actions-whatsapp.ts`) sekarang ikut memanggil
`recordPcBuildQuote` dan menambahkan baris *"Kode quotation (untuk CS): KODE"*
beserta tautan `/verify/KODE` ke pesan. File PDF tidak bisa dilampirkan lewat
`wa.me` (link itu hanya mengisi teks), jadi kode inilah pengganti lampirannya.

- Yang dicatat adalah hasil `priceCartFromCatalog`, yaitu angka yang persis
  tertulis di pesan. Karena kodenya deterministik (`id:qty:harga`), rakitan
  yang sama dengan harga yang sama mendapat kode yang SAMA dengan PDF-nya.
- Label "untuk CS" disengaja: pelanggan yang mengklik tautannya dialihkan ke
  beranda. Rincian untuk pelanggan tetap ada di teks pesan itu sendiri.
- Untuk pesan versi ringkas (URL > 4000 karakter), kode inilah satu-satunya
  jalan CS membuka rincian rakitan.
- Kalau pencatatan gagal, pesan tetap terkirim tanpa kode, dengan pola yang
  sama seperti halaman print.
- Pesan hanya memuat **total**, tanpa harga per komponen. Di bawah total ada
  catatan bahwa harga berlaku per tanggal kirim (WIB), dapat berubah
  sewaktu-waktu, dan baru terkunci dengan DP.

### Fungsi data baru (`lib/api/pc-build-quotes.ts`)

| Fungsi | Dipakai | Catatan |
|---|---|---|
| `listRecentQuotes(sort, 15)` | grid `/verify` | `sort`: `dicetak` (`updatedAt`, bawaan) atau `dibuat` (`createdAt`), dari `?urut=` |
| `searchQuotesByCode(term, 8)` | route pencarian | `code LIKE %term%` — kasir boleh mengetik akhiran, tanggal, atau awalan |
| `normalizeQuoteSearchTerm(raw)` | route pencarian | huruf besar, hanya `A-Z0-9-`, minimal 2 karakter |
| `getQuoteProductsCurrentInfo(ids)` | `/verify/[code]` | harga katalog terkini + gambar cadangan (varian → induk) |

`QuoteSummary` tidak membawa `items` — daftar hanya butuh `itemCount`.

Urutan bawaan `dicetak` karena mencetak ulang rakitan yang sama persis tidak
menerbitkan kode baru — hanya `updatedAt` yang maju. Kalau diurutkan menurut
tanggal dibuat, quotation yang baru saja dicetak pelanggan bisa terkubur.

### Gambar di rincian

Snapshot `items[].image` (disimpan saat cetak: gambar varian, kalau kosong
gambar induk) didahulukan, karena itu yang tercetak di dokumen. Quotation lama
yang belum menyimpannya memakai gambar produk terkini dengan aturan yang sama,
lalu placeholder `ProductImage`.

### PDF: fitur OpenType dimatikan di `.print-sheet`

Di sebagian viewer PDF (viewer bawaan HP, pratinjau WhatsApp), angka
`tabular-nums` dan tanda `+`/`-` hasil contextual alternates Inter tampil
sebagai kotak kosong. `globals.css` mematikan `calt`, `tnum`, dan `liga` untuk
`.print-sheet` dan seluruh isinya. Jangan menambahkan `tabular-nums` lagi di
halaman print.

---

## 20. PC Builder: kompatibilitas, urutan harga & masa berlaku obral (15 September 2026)

### `requiredAttributeValueIds` → `requiredAttributeValueGroups`

`fetchBuilderProducts` (`features/builder/actions.ts`) dan
`searchPrebuildProducts` (`lib/pc-prebuild/products.ts`) tidak lagi menerima
daftar `valueId` datar yang **semuanya** wajib dimiliki kandidat. Keduanya kini
menerima `AttributeRequirementGroup[]` — satu kelompok per atribut per komponen
induk:

```ts
// SEMUA kelompok wajib terpenuhi, SALAH SATU nilai di dalam tiap kelompok cukup
where.AND = groups.map((group) => ({
  attributes: { some: { valueId: { in: group } } },
}))
```

Kelompoknya disusun `buildAttributeRequirementGroups()` di
[`lib/pc-builder/compatibility.ts`](../src/lib/pc-builder/compatibility.ts) —
berkas yang sama juga memuat `isAttributeCompatible()` yang dipakai
`useNewBuilderStore.selectProduct` saat memangkas pilihan langkah lain. Grid dan
pemangkasan WAJIB memakai aturan yang sama; kalau tidak, kartu yang lolos grid
akan dibuang begitu diklik.

**Kenapa berubah.** Satu atribut bisa punya banyak nilai pada satu produk:
casing ATX tercatat sebagai tiga baris "Motherboard Size" sekaligus (Mini-ITX,
Micro-ATX, ATX) karena ketiganya memang muat. Pemeriksaan lama di store memakai
`.find()` + `!==` — hanya melihat nilai **pertama**, sehingga nilai mana yang
terambil bergantung urutan baris atribut di database, dan motherboard yang sudah
dipilih terbuang diam-diam saat casing dipilih. Aturan barunya irisan (cukup
satu nilai sama per atribut), yang juga membuat hasilnya **simetris**: tidak
lagi bergantung pada komponen mana yang dipilih lebih dulu.

Pengelompokan per komponen induk itu penting: dua induk berbeda tidak boleh
saling melonggarkan syarat. Kalau prosesor mensyaratkan DDR5 dan motherboard
menerima DDR4 atau DDR5, RAM DDR4 tetap harus gugur.

### Urutan harga tidak lagi lewat `ORDER BY regularPrice`

`sort: "price_asc" | "price_desc"` di `fetchBuilderProducts` kini diperingkat di
lapisan aplikasi, bukan di database:

1. Satu kueri ringan atas **seluruh** kandidat yang lolos filter — hanya `id`,
   kolom harga, dan harga/stok variannya.
2. Harga kartu dihitung `hargaKartu()`, fungsi yang sama yang dipakai pemetaan
   kartu, lalu diurutkan dengan `id` sebagai pemecah seri.
3. Halamannya diiris dari urutan itu, dan baris lengkapnya diambil lewat
   `id: { in: [...] }` lalu dirangkai ulang mengikuti peringkat.

`ORDER BY regularPrice` salah karena dua hal: yang tampil di kartu adalah
`salePrice` kalau ada, dan induk VARIABLE hampir selalu ber-`regularPrice` nol
(harganya ada di variannya) sehingga seluruh produk bervarian menumpuk di ujung
daftar. Gejalanya bagi pelanggan: urutan "Harga: rendah ke tinggi" terlihat
acak. Mengurutkan hanya 20 baris per halaman juga tidak cukup — yang termurah
bisa berada di halaman mana pun.

**Beban yang perlu diawasi:** kueri peringkat menarik `variations` untuk setiap
kandidat, jadi pada kategori yang padat varian jumlah barisnya berlipat dari
jumlah produknya. Kalau suatu langkah menunjuk kategori sangat lebar dan tombol
Harga terasa lambat, di situlah tempat mencarinya.

### `saleEndDate` wajib dibaca di seluruh jalur PC Builder

Kolom `saleEndDate` **tidak** dibersihkan otomatis saat tanggalnya lewat, jadi
setiap lapisan baca harus mengabaikan obral kedaluwarsa sendiri:

```
obral = salePrice > 0 && (saleEndDate === null || saleEndDate > sekarang)
price = obral ? salePrice : regularPrice
```

Etalase sudah melakukannya (`applySaleExpiry` di
`lib/api/woocommerce/products.ts`) dan jalur uang juga (`harga` di
`lib/api/woocommerce/cart-pricing.ts`), tapi PC Builder dulu tidak pernah
membaca kolom itu — bahkan tidak menyertakannya di `select`. Akibatnya kartu
komponen di `/build-pc` menampilkan harga obral kedaluwarsa sementara total
panel "My Build" dan pesan WhatsApp memakai harga normal yang lebih mahal: dua
angka berbeda untuk barang yang sama di satu layar, melanggar CLAUDE.md §2.7.

Aturannya kini seragam di empat salinan: `features/builder/actions.ts`,
`lib/pc-prebuild/products.ts`, `lib/pc-prebuild/resolve.ts`, dan
`lib/pc-prebuild/analysis-input.ts`. `salePrice` ikut dinolkan saat obralnya
lewat, bukan hanya `price`, supaya kartu tidak menampilkan harga coret untuk
potongan yang sudah tidak berlaku. `cart-pricing.ts` sengaja tidak disentuh — ia
sudah benar, dan dialah yang menentukan angka yang dikirim ke CS.

### Produk bervarian: harga induk diabaikan di kartu PC Builder (1 Oktober 2026)

`hargaKartu()` dan pemetaan kartu di `features/builder/actions.ts`
(`fetchBuilderProducts`, `fetchBuilderProductsByIds`) serta salinannya di
`lib/pc-prebuild/products.ts` kini memakai **varian termurah yang tersedia**
untuk setiap produk yang punya varian terbit — termasuk harga coret dan persen
diskonnya. Harga milik baris induk hanya dipakai kalau tidak ada satu pun varian
berharga. Ini aturan yang sama dengan `prismaProductToWoo` (`db-mapper.ts`),
yang dipakai halaman toko dan halaman produk sejak 25 Juli 2026.

Dulu harga induk menang selama nilainya > 0. Masalahnya, 796 dari 814 induk
VARIABLE masih membawa harga sisa impor WooCommerce, dan form admin
menyembunyikan kolom harga induk untuk produk bervarian — staff tidak bisa
melihat atau mengubahnya. Kasus yang memicu perbaikan: RAM ADATA D35G 16GB
tampil "Mulai dari Rp 2.250.000 (-8%)" di grid `/build-pc` karena obral di
induknya tidak punya tanggal berakhir, padahal staff sudah menghapus obral di
kedua variannya dan pemilih varian menawarkan Rp 2.440.000. Gejalanya terbaca
seperti cache yang macet; padahal jalur ini memang tidak di-cache.

Yang tidak berubah: `resolve.ts` dan `analysis-input.ts` membaca harga per baris
yang ditunjuk paket, dan paket PC Prebuild selalu menunjuk id varian untuk
produk bervarian.

### Harga induk VARIABLE adalah nilai turunan (1 Oktober 2026)

Kolom harga induk **tidak dikosongkan**, karena sort "Harga" dan filter harga
min/max di `/shop` (`buildPrismaOrderBy`, `buildPrismaWhere`) membacanya
langsung di database. Kalau NULL, produk bervarian naik ke atas urutan
termurah dan hilang dari filter rentang harga. Kolomnya kini dijaga oleh
`syncVariableParentPrice()` (`lib/api/woocommerce/products.ts`):

```
regularPrice = harga normal varian termurah (> 0, semua varian)
salePrice    = NULL
saleEndDate  = NULL
```

- `createProduct` dan `updateProduct` memanggilnya di transaksi yang sama,
  baik saat induknya disimpan (form selalu mengirim balik harga induk basi dari
  kolom yang disembunyikannya) maupun saat harga sebuah VARIATION diubah
  langsung. Untuk kasus kedua, cache halaman induknya (`product-<slug induk>`,
  `product-<wooId induk>-variations`) juga ikut dibuang. Sebelumnya harga
  varian yang diubah langsung baru tampil di halaman produk setelah cache-nya
  habis.
- `updateProductPriceAction` menolak induk VARIABLE dengan pesan. Kalau
  diizinkan menulis, angkanya langsung tertimpa sinkronisasi: "berhasil" dan
  tercatat di log, padahal harganya tidak berubah.
- Induk tanpa satu pun varian berharga dibiarkan, karena kolomnya adalah
  satu-satunya harga produk itu.

Data lama disamakan sekali lewat `scripts/sinkron-harga-induk-variable.mts`
(uji kering bawaan, `--tulis` untuk menulis, berkas pemulihan di `backup/`). Di
database lokal Docker saat diuji: 146 dari 850 induk berbeda, 100 di antaranya
membawa obral sisa impor. Tidak ada harga yang dilihat pelanggan
yang berubah karena skrip ini; yang bergeser hanya posisi produk bervarian di
sort/filter harga `/shop`.

### `revalidatePath` setelah rakitan disimpan

`saveBuildAction`, `deleteSavedBuildAction`, dan `refreshBuildPricesAction`
(`features/builder/actions-save.ts`) kini memanggil `revalidatePath("/profile")`
dan `revalidatePath("/profile/rakitan/[id]", "page")` setelah perubahan yang
berhasil; `SaveBuildDialog` melengkapinya dengan `router.refresh()` di sisi
klien. Tanpa itu, rakitan yang baru disimpan tidak muncul di "Rakitan
Tersimpan" — daftarnya dirender di server dan masih dilayani dari salinan lama,
yang dari sisi pelanggan tidak bisa dibedakan dari "simpannya gagal".

---

## 21. `GET /api/media/download` — unduh & salin foto produk (16 September 2026)

Galeri produk punya tombol **salin** dan **unduh** untuk foto yang sedang tampil
di kanvas utama (`features/product/components/image-actions.tsx`). Keduanya
menembak satu endpoint:

| Endpoint | Query | Balasan |
|---|---|---|
| `GET /api/media/download` | `src` (URL gambar, wajib), `name` (nama berkas tanpa ekstensi, opsional) | Isi berkas apa adanya + `Content-Disposition: attachment` |

Tanpa autentikasi — fotonya memang sudah publik di halaman produk.

### Kenapa lewat server, bukan langsung ke host gambar

Tiga alasan, dan ketiganya membuat tautan langsung ke `media.hnsitcenter.com`
tidak cukup:

1. `<a download>` hanya dipatuhi peramban untuk alamat **same-origin**. Menunjuk
   langsung ke host media cuma membuka gambarnya di tab baru.
2. Penyalinan ke clipboard perlu `fetch` isi berkasnya, dan itu menuntut header
   CORS yang tidak dijamin ada di host media.
3. Nama berkasnya bisa dibuat terbaca (`asus-vivobook-14-a1407qa.webp`) alih-alih
   nama acak hasil unggahan — atau, kalau menempuh `/_next/image`, seluruh query
   optimizer sebagai nama berkas berformat WebP.

### Pemeriksaan di `lib/api/media-file.ts`

Seluruh penjagaannya ada di satu berkas, bukan tersebar ke route handler:

- **Daftar izin host.** `isAllowedImageHost()` di `lib/utils/media-download.ts` —
  domain HNS (lewat `isTrustedHnsHostname`) plus `images.unsplash.com` untuk data
  contoh saat pengembangan. Tanpa ini endpointnya jadi open proxy: siapa pun bisa
  menyuruh server kita menembak alamat mana pun, termasuk alamat internal yang
  tidak terjangkau dari luar (SSRF).
- **`redirect: "manual"`.** Redirect ke host lain akan melewati daftar izin di
  atas, jadi ia tidak diikuti sama sekali.
- **Wajib `image/*`.** Host yang diizinkan pun tidak bisa dipakai menyalurkan
  HTML atau berkas lain.
- **Batas 25MB dan batas waktu 15 detik.**
- **Nama berkas di-slug ulang di server.** Nilai dari klien masuk ke header
  `Content-Disposition`; nama yang memuat kutip atau baris baru bisa menyisipkan
  header lain.

Berkasnya **tidak** disimpan di data cache Next (`cache: "no-store"`): cache itu
menolak isi di atas 2MB — yang sering dilewati foto beresolusi penuh — dan untuk
mencobanya Next harus menampung seluruh berkas di memori dulu, sehingga alirannya
ke pembeli tidak lagi mengalir. Cache-nya ditangani header `Cache-Control` di
jawaban kita (`max-age=3600, s-maxage=86400`).

### Clipboard: PNG, dan promise-nya dibangun sebelum `await`

`lib/services/image-clipboard.ts` mengubah apa pun yang bukan PNG lewat kanvas
sebelum menulis ke clipboard — WebP dan AVIF (format yang justru paling banyak
dipakai katalog) ditolak diam-diam oleh sebagian peramban.

`ClipboardItem` sengaja dibangun dari promise yang **belum** selesai, sebelum
`await` mana pun. Safari hanya mengizinkan penulisan clipboard selama gestur
pengguna yang sama; menunggu gambarnya selesai diunduh dulu membuat gesturnya
kedaluwarsa dan penulisannya ditolak.

### Bilah `NextTopLoader` harus dimatikan sendiri oleh tombol unduh

`NextTopLoader` (`app/layout.tsx`) memasang satu pendengar klik di `document`
dan menyalakan bilah biru untuk **setiap** tautan same-origin yang ditekan; yang
mematikannya adalah perpindahan rute yang menyusul. Tautan unduhan tidak pernah
memindahkan rute — peramban menyimpan berkasnya, halaman tetap di tempatnya —
jadi bilahnya merayap terus seolah ada proses yang tidak selesai.

Daftar pengecualian pustakanya hanya melihat protokol (`tel:`, `mailto:`,
`sms:`, `blob:`), bukan atribut `download`, jadi tautannya tidak bisa
dikecualikan di sana. `ImageActions` memanggil `useTopLoader().done()` sendiri —
di dalam `setTimeout`, karena pendengar kita dan pendengar pustaka itu sama-sama
duduk di `document` dan yang kita pasang berjalan lebih dulu: tanpa penundaan,
bilahnya dimatikan sebelum dinyalakan dan tetap merayap.

Berlaku untuk tautan unduhan mana pun yang ditambahkan nanti, bukan cuma yang
ini.

## 22. `getFooterStores()` — alamat toko di footer (17 September 2026)

> **22 Oktober 2026: dipakai hanya di footer mode "cabang".** Footer punya dua
> versi bagian bawah yang dipilih staff di `/admin/toko` — lihat §36. Di mode
> "identitas" (bawaan) fungsi ini tidak dipanggil sama sekali.

Footer menampilkan nama, alamat, dan tautan Google Maps tiap cabang. Datanya dari
tabel `stores` lewat `getFooterStores()` di `lib/api/stores.ts`, bukan konstanta —
supaya footer, `/stores`, dan `/contact` membaca sumber yang sama dan staff cukup
mengubahnya di `/admin/toko`.

### Kenapa fungsi terpisah dari `getActiveStores()`

Footer dirender di **setiap** halaman. `getActiveStores()` tidak di-cache (halaman
pemakainya sudah ISR), jadi memakainya di footer berarti satu query tambahan per
render di halaman dinamis. `getFooterStores()` dibungkus `unstable_cache` dengan
tag `STORES_CACHE_TAG` (`"stores"`) dan `revalidate: 3600` sebagai jaring pengaman.

Kolom yang dipilih hanya `id`, `name`, `address`, `mapsUrl`: hasil `unstable_cache`
diserialisasi ke JSON, dan `latitude`/`longitude` (Decimal) tidak selamat melewatinya.

### Pembuangan cache

`revalidateStorePages()` di `app/admin/(panel)/toko/actions.ts` sekarang juga
memanggil `revalidateTag(STORES_CACHE_TAG, "max")`. Halaman ISR yang merender
footer ikut segar lewat tag itu — tidak perlu (dan tidak mungkin) mendaftar
`revalidatePath` untuk setiap halaman. Aksi baru yang mengubah tabel `stores`
wajib lewat fungsi itu juga.

---

## 23. Quotation rakitan PC: penerbitan pindah dari GET ke server action (21 September 2026)

> Aturan lengkapnya — peran, kepemilikan, revisi, privasi — ada di
> [`17-quotation-sales.md`](./17-quotation-sales.md). Bagian ini hanya mencatat
> yang menyangkut pola pengambilan data.

**Yang berubah, dan ini yang paling penting untuk diingat:** `/build-pc/print`
dulu MENULIS ke database saat GET. Membuka halaman itu menerbitkan quotation.
Sekarang ia **hanya membaca** `?kode=` yang sudah tersimpan.

Selama halaman cetak menulis saat GET, setiap refresh tab PDF, setiap
pra-render, dan setiap bot yang menelusuri tautan ikut menulis. Itu bisa
ditolerir saat kodenya hash — paling banter baris duplikat — tapi tidak lagi
sejak kodenya nomor urut: refresh akan memakan nomor.

**Jangan menulis dari sebuah GET.** Kalau sebuah halaman terasa "perlu"
mencatat sesuatu saat dibuka, yang sebenarnya dibutuhkan adalah aksi yang
memanggilnya sebelum halaman itu dibuka.

### Jalur baru

| Jalur | Fungsi | Catatan |
|---|---|---|
| Terbitkan | `issueQuotationAction` → `issueQuotation()` | Harga dari `priceCartFromCatalog(…, "id")`; klien tidak pernah mengirim rupiah |
| Revisi | `reviseQuotationAction` → `reviseQuotation()` | Klien mengirim BOOLEAN `useLatestPrices`, bukan harga |
| Cetak | `/build-pc/print?kode=` | Read-only, dari snapshot `pc_build_quotes.items` |
| Tandai terjual | `markQuotationClosedAction` | `requirePermission("verify", "edit")` di dalam action |
| Batalkan terjual | `reopenQuotationAction` | `requirePermission("quotation", "edit")` + alasan wajib |
| Operan belum dibaca | `GET /api/quotation/operan-baru` | `no-store`; polling 60 dtk |

Halaman cetak sekaligus berhenti memanggil `getPrisma()` langsung di komponen
(CLAUDE.md §2.5) — seluruh aksesnya kini lewat `lib/api/pc-build-quotes.ts`.

### Dua celah yang ikut tertutup

Halaman cetak dulu membaca produk dengan kuerinya sendiri, dan kueri itu:

- **tidak menyaring `status: PUBLISHED`** — komponen yang sudah ditarik staf
  dari etalase tetap bisa masuk quotation oleh siapa pun yang menyimpan id-nya;
- **tidak memeriksa `saleEndDate`** — harga obral yang sudah kedaluwarsa ikut
  tercetak, dan dokumen itulah yang dibawa pelanggan ke kasir.

Keduanya hilang begitu penerbitan memakai `priceCartFromCatalog`, fungsi yang
sama yang dipakai checkout dan Konsultasi WA.

### `fetchBuilderProductsByIds` bukan penentu ketersediaan

Ia **tidak** menyaring `status` dan **tidak** memeriksa `saleEndDate` — tugasnya
menampilkan pilihan, bukan memutuskan apa yang boleh dijual. Jalur mana pun yang
perlu tahu "barang ini masih bisa ditawarkan?" wajib bertanya ke
`priceCartFromCatalog`.

Ini pernah menggigit saat membangun Mode Revisi: komponen yang sudah PRIVATE
tetap termuat ke panel, terlihat normal, lalu baru ditolak saat Simpan — tanpa
keterangan yang mana.

### `cache()` yang sudah dibuang, dan kenapa jangan dipasang lagi

`recordPcBuildQuote` dulu dibungkus `cache()` untuk menahan render ganda React
selagi halaman cetak masih menulis pada GET. Sejak penerbitan pindah ke server
action, tidak ada lagi render yang menulis — dan memasangnya kembali justru
berbahaya: ia akan diam-diam menyatukan dua penerbitan berbeda yang isinya
kebetulan sama di dalam satu request.

### `revalidatePath` setelah perubahan status

Menandai/membatalkan terjual mengubah arti **empat** halaman sekaligus, jadi
empat-empatnya disegarkan: `/verify`, `/verify/[code]`, `/profile/quotation`
(+ detailnya, karena badge dan rekap bulanannya ikut berubah), dan
`/admin/quotation`.

### Notifikasi operan TIDAK dipasang di root layout

`src/app/layout.tsx` sengaja tidak menyentuh `cookies()` supaya halaman toko
bisa tetap statis/ISR. `HandoverToast` karena itu dipasang di `/build-pc` dan
`/profile/quotation` — halaman yang memang dipakai sales dan sudah dinamis.
Membaca sesi di root layout demi satu komponen akan membuat SELURUH storefront
dirender per permintaan.

---

---

## 24. Halaman kebijakan: daftar halamannya ikut data (21 September 2026)

`/kebijakan/*` dulu empat folder route statis, masing-masing dengan `metadata`
yang ditulis harfiah, sementara **isinya** sudah lama datang dari tabel
`policy_pages`. Yang tertinggal di kode hanya daftar alamatnya — dan daftar itulah
yang membuat staff tidak bisa menambah kebijakan baru tanpa deploy.

Sekarang satu route dinamis `app/kebijakan/[slug]/page.tsx` melayani semuanya, dan
panel `/admin/kebijakan` punya Tambah/Edit/Hapus penuh.

### Fungsi di `lib/api/policy.ts`

| Fungsi | Untuk | Fallback ke `POLICY_PAGES`? |
|---|---|---|
| `getPolicyPage(slug)` | Halaman publik `/kebijakan/[slug]` | Ya — kecuali baris itu memang dihapus |
| `getPolicyPages()` | Daftar `/kebijakan` + peta situs | Ya, saat tabel kosong atau query gagal |
| `getAdminPolicyPages()` | Daftar di panel admin | **Tidak** |
| `getAdminPolicyPage(slug)` | Formulir sunting | **Tidak** |
| `createPolicyPage(input)` | Server action Tambah | — |
| `savePolicyPage(input)` | Server action Simpan | — |
| `softDeletePolicyPage(slug, by)` | Server action Hapus | — |

Panel admin sengaja tanpa fallback: panel yang menampilkan konten bawaan membuat
staff menyunting baris yang tidak ada. Alasan yang sama dengan `getAdminFaqItems()`.

### Halaman yang dihapus TIDAK jatuh ke konten bawaan

`getPolicyPage()` membedakan "belum pernah di-seed" dari "sudah dihapus" lewat satu
`count()` tambahan, dan itu hanya jalan pada kasus nol hasil. Tanpa pembedaan itu,
kebijakan yang dihapus staff akan terbit kembali dari konstanta di alamatnya sendiri
— hilang dari panel, tetap terbaca pelanggan.

### Kolom baru di `policy_pages`

`description` (ringkasan kartu **dan** `metadata.description` — satu kolom, bukan
dua, supaya tidak ada yang dikosongkan), `sort_order`, `is_system`, serta
`deleted_at`/`deleted_by`. Halaman bertanda `is_system` tidak bisa dihapus: alamat
keempatnya ditaut dari kode yang tidak tahu apa-apa soal isi tabel. Penjaganya ada
di `softDeletePolicyPage()` (`where: { isSystem: false }`), bukan cuma di UI.

### Pembuangan cache

`revalidatePolicyPages()` di `app/admin/(panel)/kebijakan/actions.ts` memakai
`revalidatePath("/kebijakan/[slug]", "page")` — menyegarkan seluruh halaman di route
dinamis itu, berapa pun jumlahnya — plus `/kebijakan`, `/faq`, dan `/sitemap.xml`.
Mendaftar path satu per satu seperti dulu berarti halaman yang baru dibuat tidak
pernah ikut disegarkan.

### Slug tidak bisa diubah setelah dibuat

Formulir sunting menampilkannya sebagai teks, dan `updatePolicyPage` mengambil slug
dari medan tersembunyi alih-alih menurunkannya ulang dari judul. Staff yang
memperbaiki judul tidak sedang meminta alamat halamannya berpindah — kalau ia
berpindah, setiap tautan yang sudah beredar mati tanpa ada yang memberi tahu.
Slug `baru` dan `faq` ditolak: keduanya sudah jadi segmen statis di `/admin/kebijakan/`.

---

## 25. Cap izin panel: `GET /api/admin/permission-version` (22 September 2026)

Satu endpoint baru di `/api/admin/*` yang TIDAK memanggil AI, jadi ia tidak ikut
tabel di §10.3.

| Endpoint | Guna | Balasan |
|---|---|---|
| `GET /api/admin/permission-version` | "Apakah hak akses saya masih sama seperti saat halaman ini dimuat?" | `{ version: string \| null }` |

Dibaca berkala oleh `PermissionWatcher` di `app/admin/(panel)/layout.tsx`. Cap
itu dibuat `getPermissionVersion()` di `lib/api/admin-users.ts` dan hanya
menyangkut akun yang sedang masuk — tidak ada parameter `userId`, supaya tidak
ada cara memakainya mengintip kapan akses orang lain berubah.

### Masalah yang diselesaikan bukan masalah server

Izin dibaca ulang dari database pada SETIAP permintaan (`getCurrentUser` +
`muatIzinUser`); tidak ada peran yang ikut ditandatangani di cookie sesi. Yang
basi adalah **Router Cache peramban**: menu sidebar dirender di layout panel,
dan selama orangnya cuma berpindah halaman di dalam panel, layout itu tidak
pernah diambil ulang. Itu sebabnya dulu perlu logout — logout kebetulan memaksa
muat ulang penuh. Yang dibutuhkan hanya muat ulang itu.

### Route Handler, bukan server action

Server action berjalan di dalam mesin RSC dan berpotensi ikut merender ulang
pohon halaman yang sedang terbuka. Untuk sesuatu yang ditanyakan tiap 30 detik
oleh setiap panel yang terbuka, ongkos itu jauh melebihi pekerjaannya — yang cuma
satu query kunci primer. Pemantaunya berhenti total saat tab tidak terlihat, dan
bertanya sekali lagi begitu tabnya kembali dibuka.

### `users.updatedAt` sengaja tidak masuk cap

Kolom itu bergerak untuk setiap penulisan ke baris user, termasuk staff yang
mengubah nama tampilan sales miliknya sendiri — dan orang itu akan melihat toast
"Peran diperbarui" beserta muat ulang padahal tidak satu pun izinnya berubah.
Cap yang berbohong sesekali akan diabaikan, dan sesudah itu tidak lagi berguna
saat benar-benar penting. Yang dipakai: `role`, `roleId`, dan `roles.updated_at`.

## 26. `listCustomers`: pengurutan lewat URL (22 September 2026)

`listCustomers()` (`lib/api/customers.ts`) menerima `sort` (`name` | `email` |
`createdAt` | `role`) dan `dir` (`asc` | `desc`), dipakai header tabel di
`/admin/pelanggan` dan tab Pelanggan di `/admin/manajemen-user`. Nilainya datang
dari query string, jadi divalidasi lewat `isCustomerSortField` /
`isSortDirection` sebelum menyentuh query — string karangan jatuh ke urutan
bawaan (`createdAt desc`), bukan ke halaman error.

Dua hal yang perlu diketahui sebelum menambah kolom urut:

- **`id` selalu jadi kunci kedua.** Tanpa itu, baris dengan nilai urut yang sama
  bisa berpindah susunan antar query, dan pada daftar berhalaman satu baris bisa
  tampil di dua halaman sementara baris lain tidak pernah tampil.
- **Kolom "Rakitan" tidak bisa diurutkan, dan itu disengaja.**
  `savedBuildCount` dihitung di aplikasi lewat `groupBy` untuk satu halaman
  saja, jadi mengurutkannya hanya akan menyusun ulang 25 baris yang kebetulan
  terbuka sambil terlihat seperti menyusun seluruh pelanggan.

Peran pelanggan (`roleId`/`roleName`) kini ikut dibaca `listCustomers` lewat
relasi `roleRef`. Sebelumnya `manajemen-user/page.tsx` memanggil `getPrisma()`
sendiri untuk itu — melanggar CLAUDE.md §2.5, dan sekaligus membuat pengurutan
per peran mustahil karena yang mengurutkan tidak tahu kolomnya ada.

## 27. Status login di klien: `SessionProvider` & `GET /api/auth/me` (22 September 2026)

`/api/auth/me` bukan endpoint baru, tapi dua hal berubah: isinya bertambah satu
medan, dan yang memanggilnya sekarang satu provider, bukan hook yang menyala
sekali lalu diam.

| Endpoint | Guna | Balasan |
|---|---|---|
| `GET /api/auth/me` | "Siapa yang sedang masuk di peramban ini, dan apakah aksesnya masih sama?" | `{ customer: CurrentCustomer \| null }` |

`CurrentCustomer` kini membawa `permissionVersion` — cap izin sesi ADMIN di
peramban itu, `null` untuk pelanggan biasa. Rumusnya satu dengan cap di §25
(`capIzin()` di `lib/auth/permissions.ts`), dan dihitung tanpa query tambahan:
`roleRef.updatedAt` ikut diambil di `ACCOUNT_SELECT` yang memang sudah membaca
baris itu.

Pemanggilnya lewat `fetchSession()` di `lib/api/session.ts` — bukan `fetch()`
mentah di dalam komponen (CLAUDE.md §2.5). Berkas itu satu-satunya di
`lib/api/` yang berjalan di peramban; ia tidak menyentuh Prisma.

### Yang diperbaiki: tiga keluhan, satu sebab

Status login dulu dibaca sekali saat komponen mount (`hooks/use-customer.ts`,
kini dihapus) lalu disimpan di `useState` dan tidak pernah ditanyakan lagi.
Akibatnya:

1. **Keluar tidak terlihat sampai pindah halaman.** Aksi keluar mengantar ke
   beranda — kerap halaman yang sedang dibuka — jadi tidak ada komponen yang
   unmount dan header tetap menampilkan nama orang yang sudah keluar.
2. **Tab lain masih terlihat masuk.** Tidak ada jalur yang memberi tahu tab
   sebelah.
3. **Perubahan peran "harus relog".** `PermissionWatcher` (§25) hanya hidup di
   dalam panel admin. Di luar sana — menu akun, `/verify`,
   `/profile/quotation` — tidak ada yang memantau izin.

`SessionProvider` (`components/providers/session-provider.tsx`) dipasang di root
layout dan menanyakan ulang pada setiap momen di mana status MUNGKIN sudah
berubah: tab kembali terlihat (`visibilitychange`/`focus`), halaman kembali dari
bfcache (`pageshow` + `persisted`), tab lain memberi aba-aba
(`BroadcastChannel`), dan saat aplikasi sendiri baru mengubahnya (keluar). Kalau
sidiknya berbeda dari yang terakhir diketahui, ia memanggil `router.refresh()`
supaya komponen server ikut dihitung ulang dengan izin yang baru.

**Tidak ada polling berkala di sini**, berbeda dari §25. Situs toko dibuka ribuan
pengunjung, dan peristiwanya terjadi beberapa kali sehari; timer berarti ribuan
permintaan untuk menunggu sesuatu yang nyaris tidak pernah terjadi. Di dalam
`/admin` provider ini juga sengaja TIDAK memanggil `router.refresh()` —
`PermissionWatcher` yang mengurus panel, dan ia memunculkan toast lebih dulu
supaya halaman tidak berkedip tanpa keterangan.

### Aba-aba antar tab tidak membawa status

Pesan `BroadcastChannel` kosong; artinya "tanyakan ulang", bukan "kamu sudah
keluar". Tab penerima bertanya sendiri ke server, jadi aba-aba yang salah kirim
pun tidak bisa membuat tab lain salah menampilkan status. Peramban tanpa
`BroadcastChannel` tidak kehilangan perbaikannya, hanya kecepatannya — ia
menyusul lewat `visibilitychange`.

### Dua aksi keluar, dan itu disengaja

`app/profile/actions.ts` mengekspor dua fungsi di atas satu helper `cabutSesi()`:

- `customerLogoutAction()` — ber-`redirect("/")`, untuk `<form action={...}>` di
  `/profile` yang tidak punya kode klien sesudahnya.
- `customerLogoutActionForClient()` — **tanpa** `redirect()`, untuk menu akun di
  header. `redirect()` bekerja dengan melempar, jadi apa yang terjadi pada kode
  klien sesudah `await` bergantung pada cara Next menangani lemparan itu —
  padahal tiga langkah sesudahnya (segarkan tab ini, beri aba-aba ke tab lain,
  pindah halaman) terlalu penting untuk digantungkan pada perilaku yang tidak
  dijanjikan.

### Status login tetap tidak menyentuh harga

Ia hanya menentukan nama di header dan tautan mana yang tampil. CLAUDE.md §2.7
berlaku penuh: tidak ada harga yang berubah karena seseorang masuk.

---

## 18. Quotation: jalur baca publik & dua aksi baru (23 September 2026)

Rinciannya — beserta alasan tiap keputusannya — ada di `docs/17-quotation-sales.md`
§12–§14. Yang dicatat di sini hanya bentuk jalur datanya.

### Jalur baca baru: `getQuoteByPublicToken(token)`

Untuk halaman `/q/[token]`, satu-satunya halaman quotation yang bisa dibuka
**tanpa sesi apa pun**. Ia dicari lewat `public_token` acak, bukan lewat `code`
yang berurutan.

Seperti `getQuoteStatusForCashier()`, yang menjaga batas privasinya adalah
**daftar `select`-nya**, bukan komponen yang kebetulan tidak menampilkan
kolomnya: `customer_phone` dan `internal_note` tidak pernah ikut terbaca, dan
relasi `submissions` tetap haram di-`include`.

Tidak ada `unstable_cache` di jalur ini. Halamannya `force-dynamic`, dan
harganya harus selalu yang tersimpan hari ini — halaman quotation yang
menyajikan angka basi melanggar CLAUDE.md §2.7 dengan cara yang paling mahal:
pelanggan memegang bukti layar yang tidak bisa dipenuhi kasir.

`publicTokenMatchesCode(code, token)` adalah penjaga `/build-pc/print` untuk
pembaca tanpa sesi staff. Perbandingannya dilakukan di server, atas nilai yang
tidak pernah dikirim ke klien.

### Dua aksi tulis baru di `features/quotation/actions.ts`

| Aksi | Menulis | Catatan |
|---|---|---|
| `setQuotationDpAction` | `dp_at`, `dp_by_user_id` | TIDAK menyentuh `status`, tidak menulis log status |
| `refreshQuotationPricesAction` | revisi baru | Memanggil ulang `reviseQuotation(..., useLatestPrices: true)` |

Keduanya memeriksa izin `quotation-terbit: edit` **di dalam action** — server
action adalah endpoint HTTP tersendiri yang bisa dipanggil tanpa pernah memuat
halamannya. Syarat "ini milik Anda" ditegakkan terpisah, di lapisan data, lewat
`owner_user_id` yang ikut di WHERE.

`previewLatestPricesAction` menemani yang kedua: ia **hanya membaca**, dipanggil
saat dialog konfirmasi dibuka, dan menghitung total barunya lewat
`priceCartFromCatalog` — fungsi yang sama yang dipakai saat menyimpan. Angka di
dialog dan angka yang tersimpan karena itu mustahil berbeda, dan tidak ada satu
pun perkalian yang terjadi di klien (CLAUDE.md §2.7).

### `issueQuotation()` / `reviseQuotation()` mengembalikan `token`

`IssueQuotationResult` yang `ok` sekarang membawa `{ code, token }`. Pemanggil di
builder memerlukannya untuk membuka `/build-pc/print?kode=…&t=…`: sejak halaman
cetak menolak `?kode=` telanjang dari non-staff, **pengunjung anonim tanpa token
tidak bisa membuka dokumen yang baru saja ia terbitkan sendiri**.

### Susulan 23 September 2026 — profil staff & identitas pelanggan

`lib/api/staff-profile.ts` berdiri sendiri di samping `admin-users.ts`, dan
bedanya bukan kerapian: berkas itu berisi fungsi yang dipakai OWNER untuk
mengelola akun ORANG LAIN, sedangkan yang di sini selalu bekerja atas `userId`
dari sesi yang sedang berjalan. Mencampurnya berarti suatu hari ada pemanggil
yang mengoper id dari klien ke fungsi yang dikira "punya sendiri".

| Aksi (`features/account/actions.ts`) | Menulis |
|---|---|
| `updateStaffProfileAction` | `image`, `sales_display_name`, `phone_number` |
| `updateUsernameAction` | `username` (unik; bentrok dijaga dua lapis) |
| `changePasswordAction` | `password_hash`, `password_changed_at`, `sessions_revoked_at` + terbitkan ulang sesi panel |

#### Pemulihan password (23 September 2026)

`getStaffProfile()` sekarang mengembalikan `hasPassword: boolean` — hasil
`passwordHash !== null`, **bukan** hash-nya. Nilainya menyeberang ke komponen
klien dan ikut terbaca di payload RSC, jadi yang dikirim cukup jawaban
ada/tidak. Pemakainya: `/profile` dan `/admin/akun`, untuk memilih KATA-KATA —
"Pasang Password" untuk akun Google yang belum punya, "Ganti Password" untuk
yang sudah. Formulirnya sendiri sama dan tampil untuk keduanya.

`findAccountForPasswordReset()` (`lib/auth/customer-password.ts`) baru: mencari
akun by email **tanpa** syarat peran, khusus jalur "Lupa password".
`findCustomerByEmail()` yang lama tetap ada dan tetap menyaring
`role = "pelanggan"` — ia melayani "kirim ulang verifikasi", dan
`emailVerifiedAt` hanya punya arti untuk akun pendaftaran mandiri. Latar
belakang lengkapnya di `docs/09-google-oauth-setup.md` §11.

`changePasswordAction` **tidak lagi membaca `currentPassword`**, dan menerima
akun tanpa `passwordHash` — untuk akun Google ia MEMASANG password pertama
(`googleSub` tidak disentuh, login Google tetap jalan). Dua penanda
pencabutan diisi bersamaan di sini maupun di `resetPasswordAction`
(`app/login/actions.ts`): `password_changed_at` untuk cookie panel,
`sessions_revoked_at` untuk cookie toko. Staff memegang keduanya, jadi mengisi
satu saja menyisakan sesi yang lain tetap sah sampai kedaluwarsa sendiri.

`updateQuotationCustomerAction` (`features/quotation/actions.ts`) menulis
`customer_name`, `customer_phone`, dan `internal_note` pada baris quotation —
**tanpa** menyentuh `pc_build_quote_revisions`. Ia menerima `FormData` langsung,
bukan lewat `useActionState`: yang terjadi setelah tersimpan (menutup dialog,
`router.refresh()`) mengikuti satu PERBUATAN, bukan perubahan keadaan, dan
menuliskannya sebagai efek atas `state.ok` ditolak `react-hooks/set-state-in-effect`.

---

## 28. Rakitan tersimpan: Mode Edit lewat `?build=` (23 September 2026)

"Lanjutkan di Builder" di `/profile/rakitan/[id]` dulu memuat isinya lewat
server action lalu mendorongnya ke store Zustand, dan `/build-pc` tidak pernah
tahu rakitan MANA yang sedang dibuka. Satu-satunya jalan simpan adalah
`createSavedBuild`, jadi mengedit rakitan sendiri selalu melahirkan salinan dan
kuota 20 rakitan per akun habis oleh rakitan yang itu-itu juga.

Sekarang identitasnya ikut di URL, pola yang sama dengan `?preset=` dan
`?quotation=`:

| Jalur | Dipakai untuk |
|---|---|
| `GET /build-pc?build=<id>` | Membuka rakitan tersimpan di builder (Mode Edit) |
| `updateSavedBuildAction(id, name, items)` | "Simpan Perubahan" — menimpa baris itu |
| `saveBuildAction(name, items)` | "Simpan sebagai Rakitan Baru" — tetap membuat baris baru |

- `getSavedBuildForBuilder` (`lib/api/saved-pc-builds.ts`) sekarang mengembalikan
  `{ id, name, selections, skipped }`, bukan lagi `selections` saja — builder
  butuh `id` untuk punya sasaran simpan dan `name` untuk bar "Mengedit rakitan
  tersimpan". `loadSavedBuildForBuilderAction` **dihapus**; tidak ada lagi
  pemanggilnya.
- Kepemilikan tetap diperiksa di server (`where: { id, customerId }`), baik saat
  memuat maupun saat menimpa (`updateSavedBuild` memakai `updateMany` dengan
  `customerId` ikut di `where`, bukan `update({ where: { id } })`). Id milik
  orang lain pulang sebagai `null` dan halaman terbuka seperti rakitan biasa.
- `updateSavedBuild` **tidak** memeriksa `MAX_SAVED_BUILDS_PER_CUSTOMER` — tidak
  ada baris baru yang lahir di sana. Itu justru gunanya.
- Harga acuan (`SavedBuildItemRef.price`) ditulis ULANG dari katalog saat
  menimpa, sama seperti `refreshBuildPrices`: pelanggan yang menekan Simpan
  sedang melihat harga katalog hari ini di panel, jadi titik banding
  "naik/turun sejak disimpan" yang bermakna adalah saat itu. Klien tetap hanya
  mengirim id, kuantitas, dan label langkah — tidak ada harga yang berangkat
  dari sana (CLAUDE.md §2.7).
- Kedua aksi mengembalikan `name` yang BENAR-BENAR tersimpan, karena kolom nama
  yang dikosongkan diisi server dengan `Rakitan {tanggal}`.
- Mode Edit dilepas begitu isi panel bukan rakitan itu lagi: Reset, "Mulai
  Rakitan Baru", dan memuat paket PC Prebuild semuanya memanggil
  `lepasBuildAsal`, yang juga membuang `?build=` dari URL. Setelah "Simpan
  sebagai Rakitan Baru", Mode Edit **berpindah** ke baris yang baru lahir
  (termasuk URL-nya) supaya tekanan Simpan berikutnya tidak menimpa rakitan lama.
- `?build=` diabaikan kalau `?quotation=` atau `?preset=` sedang aktif: satu
  halaman tidak boleh punya dua asal simpan sekaligus.
- Rakitan yang SELURUH komponennya sudah ditarik dari katalog tidak masuk Mode
  Edit sama sekali (hanya toast pemberitahuan). Memaksakannya berarti panel
  menampilkan rakitan lain yang tertinggal di localStorage sambil mengaku
  sedang mengedit rakitan ini — dan "Simpan Perubahan" akan menimpanya dengan
  isi yang tidak ada hubungannya.

---

## 29. Penyusun komponen PC Prebuild: urutan, filter atribut, dan peringkat harga bersama (25 September 2026)

Dibuat bersama perombakan bagian "Komponen" di `/admin/pc-prebuild/[id]` —
rinciannya di [`docs/11-pc-prebuild.md` §14](./11-pc-prebuild.md).

### `searchPrebuildProducts` menerima `sort` dan `attributeValueGroups`

`lib/pc-prebuild/products.ts`:

| Parameter baru | Isi |
|---|---|
| `sort` | `"default" \| "name_asc" \| "name_desc" \| "price_asc" \| "price_desc"` — sama persis dengan `fetchBuilderProducts` |
| `attributeValueGroups` | Filter atribut pilihan staff, satu kelompok per atribut |

`attributeValueGroups` **menambah** syarat, tidak pernah menggantikan
`requiredAttributeValueGroups`. Keduanya digabung sebelum masuk `where.AND`,
jadi aturannya tetap satu: DAN antar kelompok, ATAU di dalam kelompok. Aturan
kompatibilitas PC Builder bukan preferensi yang boleh dimatikan dari panel —
kalau bisa, staff akan menyusun paket yang komponennya tidak bisa dipasang
bersama, dan itu baru ketahuan di meja teknisi.

### Peringkat harga kini satu berkas untuk dua pemakai

Rutin "urutkan menurut harga kartu" yang dijelaskan di §20 dulu hanya ada di
`fetchBuilderProducts`. Ia sekarang tinggal di
[`lib/pc-builder/price-sort.ts`](../src/lib/pc-builder/price-sort.ts)
(`pageIdsByCardPrice` + `reorderByIds`) dan dipakai wizard pelanggan **dan**
panel admin.

Yang **tidak** ikut dibagi adalah rumus harganya. `priceOf` diserahkan
pemanggil, karena aturan stoknya berbeda: wizard menghormati sakelar tampilan
stok di `/admin/produk` (`StockDisplayMode`), panel admin tidak — dan stok ikut
menentukan varian mana yang sah dipakai sebagai harga kartu induk VARIABLE.

### `PrebuildPickerProduct` bertambah empat bidang

`cardPrice`, `cardStock`, `regularPrice`, `salePrice`.

`cardPrice` **sengaja dipisah** dari `price`. `price` tetap harga induk apa
adanya, dan untuk induk VARIABLE ia sering nol — di tempat ia dipakai
(menghitung subtotal barang yang belum punya `variationId`) nol adalah jawaban
yang BENAR, yaitu penanda bahwa variannya belum dipilih. Kalau `price` sendiri
diam-diam diisi harga varian termurah, barang setengah jadi akan ikut total
paket dengan angka yang bukan angka siapa pun.

`regularPrice`/`salePrice` dibutuhkan kartu untuk harga coret, dan `salePrice`
sudah nol kalau obralnya kedaluwarsa (aturan `saleEndDate` di §20).

### Server action baru: `prebuildAttributeFacetsAction`

`app/admin/(panel)/pc-prebuild/actions.ts`, berizin `pc-prebuild:edit`.
Mengembalikan `{ facets }` — atribut beserta nilai dan jumlah produknya untuk
kategori satu langkah, isi modal "Filter Atribut".

Dihitung dari kandidat yang sama dengan grid (kategori langkah + syarat
kompatibilitas), **tanpa** ikut menyertakan kata kunci maupun filter yang sedang
aktif. Kalau filter yang aktif ikut mempersempit, nilai yang baru dicentang
staff akan membuat nilai lain dari atribut yang sama menghilang dari modal — dan
menambah pilihan kedua ("AM4 atau AM5") jadi mustahil.

Satu kueri atas `productAttribute`, bukan satu kueri per atribut: satu kategori
bisa punya belasan atribut, dan membuka modal ini tidak boleh berarti belasan
perjalanan ke database.

### Pencariannya satu hook untuk dua grid

`_components/use-product-search.ts` memegang kata kunci, urutan, filter, dan
paginasi — dipakai grid utama penyusun komponen DAN grid di dalam dialog
pilihan tukar. Keduanya mencari di kategori dan di bawah syarat kompatibilitas
yang sama; kalau logikanya disalin, cepat atau lambat salah satunya menyaring
berbeda dan staff menemukan produk yang "ada di satu layar tapi tidak ada di
layar lain".

`enabled: false` menahan pemanggilan untuk dialog yang belum pernah dibuka —
dialognya tetap harus ter-mount (`useBackToClose`), tapi tidak boleh menembak
server karenanya.

### `performanceDescription` di `PC_PREBUILD_CONFIG`

Bidang baru di preset, dibaca `parsePrebuildConfig` dan dipotong di
`MAX_PERFORMANCE_DESCRIPTION` (8000 karakter HTML — ia penjaga, bukan target
menulis). Alasannya berada di luar objek `performance` ada di
[`docs/11-pc-prebuild.md` §15](./11-pc-prebuild.md).

Sejak 25 September 2026 ia **dibaca lembar PDF** `/pc-prebuild/[id]/print`,
menggantikan blok Estimasi Performa yang tidak dicetak lagi. Halaman itu tidak
lagi memanggil `getPcPrebuildGames()`; datanya kini hanya konfigurasi paket,
langkah PC Builder, mode tampilan stok, dan katalog lewat
`resolvePrebuildPresets` — semuanya seperti sebelumnya.

---

## 30. `PUT /api/admin/products`: ubah produk bervariasi jadi produk biasa (8 Oktober 2026)

Payload kini menerima **`remove_variations: true`**. Bersama `type: "simple"` pada
produk yang tersimpan sebagai `VARIABLE`, `updateProduct` menghapus seluruh varian
(baris `parent_id = induk`, beserta gambar & atributnya lewat cascade) **di dalam
transaksi yang sama** dengan perubahan tipe.

| Kiriman | Hasil |
|---|---|
| `type: "simple"` saja, varian masih ada | Ditolak 400 (`ProductVariationError`), tidak ada yang berubah |
| `type: "simple"` + `remove_variations: true` | Tipe jadi `SIMPLE`, varian terhapus, harga/stok induk dipakai |

**Kenapa penanda eksplisit, bukan otomatis dari `type`.** Sebelumnya alur ini
buntu dari dua sisi: server menolak "hapus varian dulu", sementara form menolak
produk bervariasi tanpa varian. Menghapus otomatis setiap kali `type: "simple"`
datang akan membuat pemanggil lain (skrip, jalur harga) bisa menghapus varian
tanpa sengaja. Penanda ini hanya dikirim form produk setelah staff melihat daftar
varian yang akan hilang di dialog konfirmasi.

Log produk mencatat `type: "variable (N varian)" → "simple, varian dihapus"` —
setelah ini barisnya sudah tidak ada, jadi log itulah jejak satu-satunya.

Uji: `scripts/uji-varian-ke-simple.mts` (menulis, hanya di Docker lokal).

### Balasan non-JSON di form admin

Form produk dan Quick Edit membaca balasan lewat `readJsonResponse(res,
pesanCadangan)` (`lib/utils/read-json-response.ts`, dibuat Tyo 2 Oktober untuk
unggah foto). Route `/api/admin/*` selalu membalas JSON; HTML datang dari CDN
Hostinger (403 firewall, 413 berkas kebesaran, 502/503/504 saat restart). Staff
melihat pesan per status, bukan `Unexpected token '<'`. Quick Edit produk
bervariasi **mengunci tombol Simpan** selama varian belum termuat, dan
menyediakan tombol "Coba lagi".

---

## 31. Quotation PC Prebuild (8 Oktober 2026)

- **Server action baru** `issuePrebuildQuotationAction({ presetId, selection,
  customerName, customerPhone?, internalNote?, salesUserId? })` di
  `features/builder/actions-quotation.ts`. Khusus `quotation-terbit`; tanpa medan
  harga. Memanggil `issuePrebuildQuotation()` di `lib/api/pc-build-quotes.ts`.
- `recordPcBuildQuote(items, owner?, prebuild?)` — parameter ketiga menulis `kind`,
  `prebuildId`, `prebuildName`, `discount`.
- `reviseQuotation(..., jalur = "builder" | "refresh")` — quotation paket ditolak
  di jalur builder.
- `listQuotationsForAdmin({ jenis })`, `listQuotationsForUser(userId, { jenis })`;
  `QuotationHistoryRow` dan `PublicQuote` kini membawa `prebuildName` & `discount`.
- `summarizeBuildSavings(lines, total, packageDiscount = 0)` — parameter ketiga.
- `getQuotationIssuer()` (`lib/api/quotation-issuer.ts`) menggantikan blok izin di
  `/build-pc/page.tsx`; dipakai juga `/pc-prebuild/[id]`.
- `printHref()` pindah ke `features/builder/quotation-print-href.ts`.

Rincian keputusan dan alasannya: docs/17 §18.

---

## 32. Sinkron stok & HPP Accurate (9 Oktober 2026)

- **Klien API baru** `lib/api/hns-data/client.ts` — `getHnsStatus()`,
  `fetchAllHnsItems()` (status=all, 500/halaman, tunggu `Retry-After` pada 429).
  Server-only; token membuka HPP.
- **Layanan** `lib/api/accurate/stock-sync.ts` — `syncAccurateItems()`,
  `syncAccurateStockFull()`, `listRecentSyncRuns()`, `listUnlinkedWithStock()`,
  `getAccurateInfoForProduct(wooId, bolehLihatModal)`.
- **Route baru** `POST /api/hns-webhook` (publik, HMAC). **Server action**
  `sinkronStokAccurateAction()` di `admin/(panel)/harga-accurate/actions.ts`.
- **Tabel** `accurate_items`, `accurate_sync_runs`; kolom `products.stock_synced_at`
  (migrasi `20261008170317_accurate_stock_sync`).

Rincian & keputusan: docs/13 §10. Env: docs/07 §2.12.

---

## 33. Tautan Accurate otomatis dari SKU (19 Oktober 2026)

- **Fungsi baru** `tautkanDariSku(wooId, oleh)` di `lib/api/accurate/price-table.ts`
  — menautkan produk & semua variannya yang SKU-nya kode Accurate tapi
  `accurate_code`-nya kosong. Bermuara ke `tautkanKode`. Tidak pernah melempar
  galat; kegagalannya dikembalikan lewat `galat`.
- **`POST` & `PUT /api/admin/products`** kini membalas produk + **`tautanOtomatis`**
  (`{ ditautkan, dilewati, galat? }`). Pemanggil lama yang hanya membaca `id`
  tidak terpengaruh.
- **`updateProductSkuAction`** (isian SKU di tabel produk) membalas
  `tautanOtomatis` yang sama.
- Formulir produk, Quick Edit, dan isian SKU mengumumkannya lewat
  `umumkanTautanOtomatis()` (`admin/(panel)/produk/umumkan-tautan-otomatis.ts`).

Aturan apa yang ditautkan & yang sengaja tidak: docs/13 §5. Uji:
`scripts/uji-tautan-dari-sku.mts` (menulis, hanya ke database lokal Docker).

---

## 34. Sinkron stok terjadwal (19 Oktober 2026)

- **Route baru** `POST /api/cron/sinkron-stok` — publik (di luar proxy `/admin`),
  dijaga `Authorization: Bearer <CRON_SECRET>` dan jeda minimal 5 menit sejak
  sinkron terakhir. Dipanggil cron hPanel.
- `syncAccurateStockFull(userName, trigger = "manual")` — parameter kedua
  `"manual" | "jadwal"`. Penarikan API yang gagal kini dicatat sebagai baris
  `accurate_sync_runs` bergalat sebelum galatnya dilempar ulang.
- **Fungsi baru** `waktuSinkronTerakhir()` di `lib/api/accurate/stock-sync.ts`.
- `SyncTrigger` bertambah `"jadwal"`; halaman Update Harga menampilkannya
  "Terjadwal". Kolom `trigger` memang teks — nol migrasi.

Rincian & cara memasang cron: docs/13 §10 "Sinkron terjadwal". Env: docs/07 §2.12.

---

## 35. Penautan induk ditolak & izin `/api/admin/products` (20 Oktober 2026)

- **`tautkanKode(wooId, kode)`** menolak `kode` bukan-null untuk produk
  `VARIABLE` (`ok: false`, alasan mengarah ke SKU varian). `kode: null`
  (melepas) tetap diterima. Berlaku untuk semua pemanggil: dialog Update Harga,
  Quick Edit, formulir produk, `tautkanDariSku`, skrip operasi.
- **`POST` & `PUT /api/admin/products`** kini menuntut izin **`produk: edit`**
  (`requirePermission`), bukan sekadar sudah masuk. Akun tanpa izin itu dibalas
  **403** dengan pesan "Akun Anda tidak punya izin…"; yang belum masuk tetap 401.
  `GET /api/admin/products/variations` (baca saja) tidak berubah.
- `AccurateCodeField` mendapat prop `indukBervarian`.

Rincian: docs/13 §5 "Induk produk bervarian tidak ditautkan".

## 17. Jumlah stok di halaman produk: `GET /api/products/stock` (20 Oktober 2026)

Tampilan stok di halaman produk dibedakan per izin (Kasir sama seperti pelanggan: izinnya tidak dicentang):

| Pengunjung | Yang tampil |
|---|---|
| Tamu dan pelanggan login | "Tersedia" / "Stok Habis", tanpa angka |
| Akun dengan izin `stok-lihat` | "Tersedia (Sisa N)" |

- **Angka stok tidak pernah ada di HTML halaman.** `product/[slug]/page.tsx` dan
  `GET /api/products/variations` (publik) selalu mengirim `stock_quantity: null`. Yang tetap
  dikirim hanya status `instock`/`outofstock`, karena tombol keranjang dan structured data
  membutuhkannya.
- Angkanya datang dari `GET /api/products/stock?id=<id>` (`lib/api/product-stock.ts` di sisi
  klien). Endpoint ini memeriksa izin `stok-lihat` di SERVER pada setiap permintaan dan
  membalas **403** untuk selain itu. `canViewStock` di `/api/auth/me` hanya menentukan perlu
  tidaknya klien bertanya — bukan boleh tidaknya.
- `stok-lihat` adalah izin satu-tombol (`view-only`) di Manajemen User → Peran, dan opt-in
  untuk staff (owner mendapatkannya lewat fallback).
- Tamu dan pelanggan biasa tidak memicu permintaan tambahan apa pun.

---

## 36. Mode footer: identitas (verifikasi) ⇄ cabang (22 Oktober 2026)

Bagian bawah footer punya dua versi, dipilih lewat sakelar "Tampilan footer situs"
di `/admin/toko`:

| Mode | Isi | Sumber |
|---|---|---|
| `identitas` | Nama PT, "Alamat :" empat baris, "No Telepon : +62…", "Email :" | `COMPANY_ADDRESS_LINES`, `FOOTER_WHATSAPP_NUMBER`, `CS_EMAIL` di `lib/constants/contact.ts` |
| `cabang` (bawaan sejak 27 Okt) | Footer sebelum 22 Okt, persis commit ae80d55: blok "Kontak" (WA nomor CS dari env & email) di kolom kanan + daftar cabang, tanpa nama PT di footer & copyright | `NEXT_PUBLIC_WHATSAPP_CS_NUMBER`, `CS_EMAIL`, tabel `stores` lewat `getFooterStores()` (§22) |

Format `identitas` diminta pihak luar untuk verifikasi usaha (Meta). Verifikasi
selesai 27 Oktober 2026, jadi bawaan dikembalikan ke `cabang`; `identitas` tetap
bisa dipilih lewat sakelar tanpa deploy.

- **Lapisan data** `lib/api/footer-mode.ts` — `getFooterMode()` (`unstable_cache`,
  tag `footer-mode`, revalidate 300), `saveFooterMode()`, `isFooterMode()`. Baris
  `settings.key = 'FOOTER_MODE'`, nilai `{ mode }`. Nol migrasi. Nilai asing atau
  baris tidak ada → `cabang`.
- **Server action** `updateFooterModeAction(mode)` di `admin/(panel)/toko/actions.ts`
  — izin `toko: edit`, lalu `updateTag("footer-mode")` + `revalidatePath("/", "layout")`.
- Pola sama dengan sakelar tampilan stok (`lib/api/stock-display.ts`).

---

## 37. Stok GRIYA dibuang di pintu masuk Data Accurate (26 Oktober 2026)

- **Fungsi baru** `buangStokGriya(item)` dan konstanta `GUDANG_GRIYA` (350) di
  `lib/api/hns-data/client.ts`. `fetchAllHnsItems()` kini mengembalikan barang
  tanpa baris GRIYA; bila baris itu ada, `stock.total` dikurangi stok Griya dan
  `stock.availableToSell` jadi `null`.
- **`POST /api/hns-webhook`** menerapkan `buangStokGriya` ke `items` sebelum
  `syncAccurateItems`.
- **`getAccurateInfoForProduct`** tidak pernah mengembalikan gudang GRIYA,
  termasuk dari salinan yang disimpan sebelum tanggal ini.
- Bentuk balasan semua fungsi tidak berubah.

Rincian & alasannya: docs/13 §10 bagian GRIYA. Uji:
`scripts/uji-sinkron-stok-accurate.mts`.

---

## 38. Kabar tautan & harga web ke Data Accurate (26 Oktober 2026)

Arah keluar pertama web → data.hnsitcenter.id: `POST {HNS_API_URL}/web-links`
dengan token client yang sama (`Authorization: Bearer`). Alur & kontrak
lengkap: docs/18-kabar-tautan-web-data.md; keputusan: docs/13 §11.

- **Modul baru** `lib/api/hns-data/kabar-tautan.ts` (server-only):
  `kabariWebData(kode[])` (sesudah balasan lewat `after`, digabung per proses,
  tidak pernah melempar), `kirimKeadaan(kode[])`, `kirimSalinanTautan()`,
  `kirimPing()`, `kodeAccurateProdukDanVarian(produkIdInternal)`,
  `periksaTujuan()`, `tujuanKirim()`; jalur baca tanpa kirim
  `keadaanTautan(kode[])` dan `semuaKeadaanTautan()` (dipakai skrip
  `kirim-kabar-web-data.mts --lihat`).
- **Pemicu** dipasang di lapisan data, bukan di pemanggil: `tautkanKode`,
  `abaikanKode(Massal)`, `batalkanAbaikan(Massal)` (`price-table.ts`),
  `updateProduct` & `deleteProduct` (`products.ts` — kode diambil SEBELUM
  transaksi, karena varian yang terhapus membawa kodenya pergi).
- **`POST /api/cron/sinkron-stok`** kini juga mengirim salinan utuh; body
  balasannya bertambah `kabarWebData` (`{ ok, kode, bagian }`,
  `{ ok: false, dilewati }`, atau `{ ok: false, galat, bagianTerkirim }`).
  Gagalnya tidak mengubah status HTTP.
- **Env baru** `HNS_WEB_LINKS_ENABLED` (bawaan false, docs/07 §2.12); URL &
  token memakai `HNS_API_URL`/`HNS_API_TOKEN` yang sudah ada. Nol migrasi.
- Setiap kiriman membawa `readAt` (kapan data dibaca dari database) supaya
  penerima bisa menolak data yang lebih tua dari yang sudah ia simpan.

Uji: `scripts/uji-kabar-tautan.mts`.

## 39. SKU varian diperiksa sebelum disimpan & P2002 di Prisma 7 (30 Oktober 2026)

`POST`/`PUT /api/admin/products` untuk produk bervarian dulu hanya memeriksa
SKU **induk**, padahal induk bervarian memang tanpa SKU. SKU varian yang sudah
dipegang produk lain (atau kembar antar varian di formulir yang sama) baru
ditolak constraint unik database, lalu sampai ke staff sebagai 500 "Gagal
membuat produk". Kasusnya: FAN CASING LIAN LI UNI FAN SL-INF FLEX hanya bisa
disimpan setelah seluruh SKU variannya dikosongkan.

- `assertSkuVarianBelumDipakai()` (`lib/api/woocommerce/products.ts`)
  berjalan sebelum transaksi di `createProduct` dan `updateProduct`. Galatnya
  `ProductSkuError` → **400**, dengan pesan yang menyebut setiap SKU yang
  bentrok beserta pemiliknya, sekaligus. Saat menyunting, induk dan varian
  milik produk itu sendiri tidak dihitung.
- Jaring pengaman P2002 di route (balasan **409**) dulu membaca
  `error.meta.target`, yang **tidak terisi** di Prisma 7 dengan
  `@prisma/adapter-mariadb`. Nama constraint ada di
  `meta.driverAdapterError.cause.constraint.index` (mis. `products_sku_key`).
  Pakai `isUniqueViolationOn(error, kolom)` dari `lib/prisma/errors.ts`, jangan
  membaca `meta.target` langsung. Pendaftaran pelanggan
  (`lib/auth/customer-password.ts`) ikut dipindah: bentrok username dulu
  selalu dilaporkan sebagai bentrok email.

**Susulan 2 November 2026 — SKU induk pindah ke varian.** Produk simple yang
diubah jadi bervarian membawa SKU lamanya di baris induk, padahal kolom SKU
induk disembunyikan formulir dan nilainya tetap terkirim. Kalau sebuah varian
diisi SKU yang sama, produknya macet ("dipakai 2 kali di produk ini") dan staff
tidak bisa mengosongkannya. Sekarang SKU induk yang sama dengan SKU sebuah
varian dianggap **pindah**: `assertSkuVarianBelumDipakai` mengembalikan
`skuIndukPindahKeVarian`, dan `createProduct`/`updateProduct` mengosongkan SKU
induk di transaksi yang sama, sebelum varian ditulis. SKU induk yang tidak
dipakai varian mana pun dibiarkan. Kembar antar varian tetap ditolak, dengan
pesan "dipakai N varian". Catatan: log produk tidak mencatat pengosongan SKU
induk ini, karena `diffProductChanges` membandingkan dengan `input.sku`.

**Susulan 2 November 2026 — menukar & memindahkan SKU.**

- **Tukar di dalam satu produk** (varian A ↔ varian B) cukup sekali simpan.
  `syncProductVariations` melepas dulu SKU varian lama yang berubah atau
  dibuang, baru menulis varian satu per satu. Tanpa itu langkah pertama
  ditolak constraint unik, karena B masih memegang SKU-nya saat A menulis.
  Kode Accurate ikut tertukar (putih ↔ hitam yang tertukar): varian yang
  menerima SKU lama saudaranya dan kodenya sama dengan SKU lamanya dilepas
  tautannya, lalu `tautkanDariSku` menautkan ulang sesuai SKU barunya.
  Mengganti SKU ke nilai yang bukan milik produk ini (mis. kode pabrikan)
  sengaja TIDAK memutus tautan.
- **Pindah antar produk**: galat 400 SKU bentrok kini membawa
  `bentrokSku: SkuConflict[]` (`{ sku, pemilik, varian, kodeAccurateIkut }`).
  Formulir penuh dan Quick Edit menampilkan tombol **Pindahkan SKU ke produk
  ini** (`produk/pindah-sku.tsx`). Setelah dikonfirmasi, muatan yang sama
  dikirim ulang dengan `ambil_alih_sku: true`, tanpa mengunggah gambar lagi.
  Server (`periksaSku` → `lepasSkuPemegang` → `selesaikanAmbilAlihSku`)
  mengosongkan SKU pemegang lama di awal transaksi, lalu mencatat
  `EDIT_PRODUCT`/`sku` di log produk pemegang lama.
- **Kode Accurate ikut SKU** (keputusan user): pemegang lama yang Kode
  Accurate-nya sama dengan SKU yang diambil dilepas tautannya. Baris penerima
  yang Kode Accurate-nya sama dengan SKU LAMA-nya juga dilepas. Keduanya lewat
  `tautkanKode(…, null)`, jadi jejak audit dan kabar ke web Data (docs/18)
  ikut. Kode barunya ditautkan `tautkanDariSku` di route sesudahnya.
- Tukar penuh dua produk = dua kali simpan: di X ambil SKU milik Y (Pindahkan),
  lalu di Y isi SKU lama X yang kini bebas.
- SKU yang kembar di formulir sendiri tidak pernah ditawari pindah.
- Belum: edit SKU langsung dari daftar produk (`updateProductSkuAction`) dan
  kolom Kode Accurate. Keduanya masih hanya menampilkan pesan bentrok.

## 40. Login staff lewat HNS SSO: `/api/auth/sso/*` (15 November 2026)

Dua route handler baru, keduanya publik (di luar matcher `proxy.ts`) dan **tidak
pernah mengembalikan JSON**. Keduanya selalu redirect, baik ke SSO, ke halaman sesuai
izin, maupun ke `/login/error?reason=sso_*`.

| Route | Isi |
|---|---|
| `GET /api/auth/sso/login` | Membuat `state`/`nonce`/PKCE, memasang cookie `hns_sso_flow` (Path `/api/auth/sso`, 10 menit), lalu redirect ke authorize SSO |
| `GET /api/auth/sso/callback` | Cek `state` dan `iss`, tukar code, verifikasi id_token, cocokkan akun lewat `users.sso_sub`, lalu buat sesi admin **12 jam** |

- Panggilan keluar ke `auth.hnsitcenter.id` (discovery, token, JWKS) ada di
  `lib/auth/sso.ts`, dengan `cache: "no-store"` dan batas waktu 10 detik. Dokumen
  discovery di-cache 5 menit di memori proses.
- `createSession(user, maxAgeSeconds?)` kini menerima umur sesi. Pemanggil lama tidak
  berubah (7 hari).
- Rincian, keputusan, dan uji: docs/19-sso-staff.md.

**Susulan 16 November 2026: satu tombol Google.** Tombol SSO dihapus dari `/login`.
`GET /api/auth/google/callback` kini menanyakan `POST {SSO}/api/clients/access-check`
(`checkSsoAccess`, batas 5 detik, tanpa cache), **hanya untuk akun staff**. Kalau jawabannya
"diberi akses", staff dialihkan ke `GET /api/auth/sso/login?login_hint=<email>`. Kalau
tidak, atau SSO tak terjangkau, ia mendapat sesi langsung seperti dulu (masa peralihan).
`/api/auth/sso/login` menerima `login_hint` yang sudah disaring. Rinciannya di docs/19 §2.1.

## 41. API untuk Ticketing: `GET /api/integrations/ticketing/pc-build-quotes/{code}` (16 November 2026)

Endpoint server-ke-server pertama yang dibuka ecommerce untuk aplikasi lain. Penjaganya
token `TICKETING_INTEGRATION_TOKEN` (Bearer, atau header cadangan `X-Ticketing-Token`).
Endpoint ini hanya membaca dan selalu `Cache-Control: no-store`. Lapisan datanya
`lib/api/ticketing-quotes.ts`, dengan kolom yang dipilih satu per satu. Kontrak respons,
daftar kolom yang dilarang, dan alasannya ada di docs/17 §20.

**Susulan 17 Nov 2026:**
- Ada rute kedua, `GET …/pc-build-quotes/by-token/{token}`, yang mencari lewat token
  tautan `/q/<token>`. Responsnya sama.
- Respons kini juga membawa `sales: { email, ssoSub } | null` dari akun pemilik quotation,
  dan `items[].stepKind`. `stepKind` dibaca langsung dari setting `PC_BUILDER_CONFIG`
  lewat `parsePcBuilderSteps` (`lib/pc-builder/config.ts`), bukan lewat
  `getPcBuilderConfig()` yang ber-cache. Konstanta jenisnya ada di
  `lib/pc-builder/step-kind.ts`, modul murni yang bisa diimpor komponen klien admin.
- Pemeriksaan token dipindah ke `lib/api/ticketing-auth.ts`, supaya dua rute itu tidak
  bisa berbeda penjagaannya.

**Susulan 17 Nov 2026 (arah sebaliknya):** `lib/api/ticketing-builds.ts` menarik
dokumentasi rakitan dari Ticketing (`GET {HNS_TICKETING_URL}/api/integrations/ecommerce/pc-builds/{kode}`)
untuk halaman `/dokumentasi-rakitan/[code]`.
- Panggilan berjalan di server saja, dengan `no-store` dan timeout 8 detik, memakai
  `TICKETING_INTEGRATION_TOKEN` yang sama.
- Jawaban divalidasi zod. Foto yang URL-nya bukan http(s) dibuang, dan jawaban untuk
  `quoteCode` lain ditolak.
- Rinciannya ada di docs/17 §21.
- Susulan 18 Nov 2026: `lib/api/ticketing-build-downloads.ts` menambah unduhan foto
  untuk route `/api/dokumentasi-rakitan/<kode>/foto/<nomor>` dan `/zip`. Foto diambil
  server lewat `fetchImageFromUrl()` di `lib/api/media-file.ts`, yang dipisahkan dari
  `fetchRemoteImage()`; pemeriksaan host tetap di pemanggil. Klien hanya mengirim nomor
  dan sidik foto, tidak pernah URL-nya.
- Susulan 18 Nov 2026: `getBuildStatuses(codes)` di `lib/api/ticketing-builds.ts` mengambil
  status tiket rakitan untuk banyak quotation sekaligus (`?codes=`, maksimal 100 kode per
  permintaan, batas waktu 4 detik). Fungsi ini tidak pernah melempar; kalau gagal,
  hasilnya peta kosong. Halaman TIDAK menunggunya: penanda dialirkan lewat Suspense. Lihat
  docs/17 §22.
- Susulan 21 Nov 2026: `GET /api/integrations/ticketing/products/prices?codes=` lewat
  `getTicketingPrices()` di `lib/api/ticketing-prices.ts` — harga web per kode Accurate
  (1–100 kode, satu `findMany`, tanpa cache). Harga dihitung `resolveCatalogPrice()`,
  yang kini diekspor dari `lib/api/woocommerce/cart-pricing.ts` dan dipakai juga oleh
  keranjang, supaya harga tiket dan keranjang tidak bisa berbeda. Lihat docs/17 §23.

---

## 42. Halaman promo: `lib/api/promos.ts` (19 November 2026)

Rinciannya di [`docs/20-halaman-promo.md`](./20-halaman-promo.md). Yang menyentuh
lapisan data:

| Fungsi | Cache | Catatan |
|---|---|---|
| `getPromoBySlug(slug)` | `unstable_cache`, tag `promos`, 300 dtk | hanya promo aktif & belum dihapus; status jadwal dihitung di luar cache |
| `getLivePromos()` | `unstable_cache`, tag `promos`, 300 dtk | disaring `promoPhase === "live"` di luar cache |
| `getPublishedProductsByIds(ids)` (di `woocommerce/products.ts`) | `unstable_cache`, tag `products` | id baris Prisma, urutan dipertahankan, draft/private/varian dibuang |
| `getAllPromos`, `getPromoForEdit`, `searchPromoPickerProducts`, `getPromoOptions` | tanpa cache | panel admin |

- `getActiveBanners()` sekarang mengembalikan `ActiveBanner` (`href` +
  `linksToPromo`), dan meng-`include` promo penautnya (slug, aktif, terhapus).
- Aksi banner membersihkan tag `promos`; aksi promo membersihkan `promos` dan
  `promo-banners`.
- `parseDateInput` pindah dari `admin/(panel)/banner/actions.ts` ke
  `lib/utils/banner.ts`, dipakai bersama banner, kampanye, dan promo.

## 43. Urutan pilihan varian per produk (7 Desember 2026)

`PUT/POST /api/admin/products` menerima field opsional baru:

```ts
variation_value_order?: Record<string, string[]>
// { "kapasitas": ["128GB", "256GB", "512GB", "1TB", "2TB"] }
```

Kuncinya nama atribut pembeda dalam huruf kecil, isinya nilai berurutan. Ia
menentukan `product_attributes.position` baris atribut pembeda milik INDUK —
kolom yang sudah dibaca halaman produk lewat `productInclude`
(`orderBy: position`). **Tidak ada kolom atau migrasi baru.**

- Diatur staff dengan menyeret chip mendatar di kartu "2. Daftar varian"
  (`admin/(panel)/produk/variation-value-order.tsx`; keyboard: panah
  kiri/kanan). Urutannya
  **per produk**, bukan global per atribut — keputusan 7 Desember 2026.
- Aturan penggabungannya satu tempat, dipakai klien DAN server:
  `lib/utils/variation-value-order.ts`. Nilai yang belum pernah diurutkan
  (varian baru) menyusul di ujung; nilai yang tidak lagi dipakai varian
  diabaikan; pencocokan tanpa membedakan huruf besar/kecil.
- Body route ini hanya di-cast ke `ProductInput`, tidak divalidasi skema — jadi
  `syncProductVariations` menyaringnya sendiri lewat `parseVariationValueOrder`
  (bentuk asing dibuang, daftar dipotong ke batas wajar).
- Tanpa field ini (pemanggil lama, skrip) perilakunya tetap seperti
  sebelumnya: urutan = kemunculan pertama di daftar varian.
- **Quick Edit ikut mengirimnya sejak 8 Desember 2026.** Sebelumnya tidak, dan
  akibatnya menyimpan produk bervariasi dari Quick Edit (mis. hanya mengubah
  harga satu varian) diam-diam menyusun ulang pilihan menurut urutan baris
  varian — urutan yang diatur di form penuh hilang. Kini Quick Edit memuat
  urutan tersimpan dengan cara yang sama seperti halaman edit, menampilkan
  deretan chip yang sama, dan mengirim `variation_value_order` setiap kali
  variannya ikut terkirim.
- Halaman edit dan Quick Edit membuka daftar seret dengan urutan yang SEKARANG
  tersimpan di induk (`product.attributes[].options`), bukan urutan baris varian
  — keduanya bisa berbeda untuk produk hasil import CSV.

## 44. Penahan brute force login: `lib/auth/login-throttle.ts` (7 Desember 2026)

Sampai tanggal ini `/login` dan `admin/login` tidak membatasi percobaan sama
sekali — hanya "lupa password" yang dibatasi (di memori). Sekarang keduanya
memanggil modul yang sama, dengan hitungan di tabel `login_attempts`
(migrasi `20261207155507_add_login_attempts`).

| Kunci | Batas | Menahan |
|---|---|---|
| identitas yang diketik (huruf kecil, tanpa spasi tepi) | 5 gagal / 15 menit | menebak password satu akun |
| IP pengirim | 30 gagal / 15 menit | mencoba banyak akun dari satu mesin |

Aturan yang tidak boleh dilonggarkan:

- **Diperiksa SEBELUM akun dicari dan password diverifikasi**, dan untuk
  identitas yang tidak terdaftar juga. Kalau hanya akun yang ada yang bisa
  terkunci, perilaku "terkunci" membocorkan email mana yang terdaftar.
- **Yang disimpan sha256**, bukan email/username/IP mentah. Baris > 24 jam
  dibuang di jalur gagal (tanpa cron). Tabelnya ikut STRUKTUR saja di
  `scripts/tarik-data-produksi.mts`.
- **Login berhasil menghapus catatan gagal identitasnya**, bukan catatan IP-nya.
- **IP yang tidak terbaca melewati batas IP.** Semua pengunjung tanpa IP akan
  berbagi satu kunci `unknown`, dan 30 salah ketik dari siapa saja akan
  mengunci login seluruh situs.
- **Satu kueri** untuk memeriksa kedua batas (kuota koneksi Hostinger).

Batas IP membaca `x-forwarded-for` lewat `clientIpFrom` — nilai pertamanya
bisa diisi pengirim sendiri, jadi batas IP hanya pelengkap. Batas identitas
yang utama, dan ia tidak bisa diakali dengan memalsukan header.

Harga yang diterima: pemilik akun yang identitasnya sedang ditebaki orang lain
ikut menunggu sampai 15 menit. Staff tetap bisa masuk lewat HNS SSO, yang
tidak melewati modul ini.

## 45. Harga keranjang & rakitan PC tidak disimpan di browser (7 Desember 2026)

Sampai tanggal ini `cart-storage` dan `pc-builder-storage` (localStorage)
menyimpan harga, dan tampilan memakainya selagi katalog belum terbaca. Angka
itu bisa berumur berminggu-minggu dan bisa disunting lewat devtools — tetap
tampil walau halaman dimuat ulang. Server memang selalu menghitung ulang
sebelum pesanan berangkat, tapi pelanggan sempat MELIHAT angka itu.

Sekarang:

| Bagian | Yang disimpan | Harga datang dari |
|---|---|---|
| Keranjang (`store/cart.ts`, v1) | id, kuantitas, nama, gambar, keterangan paket | `useCatalogPricing` → `prepareCheckoutWhatsApp` |
| Rakitan PC (`store/new-builder.ts`, v2) | produk tanpa angka harga, bertanda `unpriced` | `useBuilderCatalogPricing` → `prepareBuildWhatsApp`; objek produk dibaca ulang lewat `fetchBuilderProductsByIds` |

Isi lama dibersihkan lewat `migrate`, bukan dibuang — keranjang dan rakitan
pelanggan tetap utuh, hanya angkanya yang dibaca ulang.

Aturan tampilan:

- **Harga yang belum datang = `<PricePending/>`, bukan angka lain.** Tidak ada
  fallback ke harga lama, nol, atau total sebagian. `createCartPricer`
  (`lib/cart/grouping.ts`) mengembalikan `undefined` untuk keadaan itu, dan
  total keranjang `undefined` selama SATU baris pun belum diketahui. Di
  builder aturan yang sama ada di `unitPriceOf`/`displayedTotal`.
- **"Harga berubah" dibandingkan dengan angka server terakhir yang dilihat di
  sesi ini** (ref di memori), bukan dengan apa pun di localStorage.
- **`displayedUnitPrice` di `prepareCheckoutWhatsApp` kini opsional** — hanya
  dikirim untuk baris yang angkanya sudah pernah tampil, dan tetap hanya untuk
  mendeteksi perubahan, tidak pernah untuk menghitung.

Kapan server ditanya:

| Tempat | Saat |
|---|---|
| `/cart`, `/checkout` | dibuka; ada barang yang belum pernah ditanya; kembali ke tab (maks. 1×/menit) |
| panel keranjang di header | panel dibuka, kalau isi berubah atau pembacaan terakhir > 1 menit lalu |
| `/build-pc` | dibuka (2 kueri: harga + objek produk pulihan); kembali ke tab (maks. 1×/menit) |

Mengubah kuantitas atau mengganti komponen TIDAK memicu kueri. "Kembali ke tab"
memakai `hooks/use-on-tab-return.ts` (`visibilitychange`), sengaja bukan
polling: kuota koneksi Hostinger (500/jam) dipakai juga oleh setiap halaman
toko, dan tab yang tidak dilihat siapa pun tidak perlu harga terbaru.

## 46. Isi halaman Tentang Kami: `lib/api/about-page.ts` (9 Desember 2026)

Halaman `/about` sekarang dibaca dari satu baris di tabel `settings`
(kunci `ABOUT_PAGE_CONTENT`), disunting staff di `/admin/tentang-kami`
(izin baru `tentang-kami`). Tanpa migrasi, dengan pola yang sama seperti
`lib/api/footer-mode.ts`.

- **Tata letak tetap, isi bisa diganti.** Kode menentukan urutan dan gaya
  section. Yang disimpan hanya teks, foto, dan daftar di dalamnya, plus sakelar
  "Tampilkan" per section. Section tanpa isi tidak dirender.
- **Skema satu tempat:** `lib/about/content.ts` (Zod). Dipakai editor di browser
  untuk pesan cepat dan diulang di server action `saveAboutContentAction`;
  yang tersimpan hanya yang lolos.
- **Dibaca per section.** `parseAboutContent` memeriksa tiap section sendiri.
  Section yang rusak jatuh ke `DEFAULT_ABOUT_CONTENT`; section lain tetap memakai
  isi simpanan staff.
- **Isi bawaan hanya fakta.** Cerita, visi misi, dan momen tidak punya isi
  bawaan (tersembunyi) karena satu-satunya cara mengisinya tanpa staff adalah
  mengarang.
- **Tidak diatur dari sini:** nama PT, alamat resmi, rekening, kontak, dan media
  sosial (`lib/constants/contact.ts`), serta alamat, jam, koordinat, dan foto
  cabang (`stores`, `/admin/toko`). Satu sumber, supaya tidak ada dua versi yang
  berselisih.
- **Cache:** `unstable_cache` bertag `about-page`, dibuang dengan `updateTag` di
  action. Tag ini juga terdaftar di `POST /api/revalidate` untuk menyegarkan
  setelah database diubah di luar panel.

### Ulasan Google disalin manual

Rating, jumlah ulasan, tanggal pengecekan, dan maksimal 6 ulasan pilihan per
cabang diisi staff dari Google Maps. Tidak ada API Google atau scraper:

- Halaman menulis "Angka per <tanggal>" di bawah rating, karena angka salinan
  menua diam-diam. Skema menolak rating/jumlah tanpa tanggal.
- Waktu ulasan disimpan sebagai bulan + tahun, bukan teks relatif seperti
  "2 bulan lalu" yang sudah salah sebulan kemudian.
- Tombol "Lihat semua" dan "Tulis ulasan" dibangun dari `stores.googlePlaceId`
  (`search.google.com/local/reviews|writereview?placeid=`).
- **Tidak pernah masuk `aggregateRating`** di structured data. Pedoman Google
  menolak ulasan dari platform lain dipakai sebagai rating milik situs sendiri.

