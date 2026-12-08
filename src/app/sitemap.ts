import type { MetadataRoute } from "next";
import { getProductsForSitemap } from "@/lib/api/woocommerce/products";
import { getCategories } from "@/lib/api/woocommerce/categories";
import { getPcPrebuildConfig, publishedPresets } from "@/lib/pc-prebuild/config";
import { getPolicyPages } from "@/lib/api/policy";
import { getLivePromos } from "@/lib/api/promos";
import { resolveSiteUrl } from "@/lib/utils/site-url";
import { isIndexableRequest } from "@/lib/utils/indexable-host";

/**
 * Peta situs untuk mesin pencari.
 *
 * Dibangun ulang berkala, bukan sekali saat build: katalog berubah tiap hari
 * dan peta yang dibekukan saat deploy akan menua diam-diam — produk baru tidak
 * pernah masuk sampai deploy berikutnya kebetulan terjadi.
 */
export const revalidate = 3600;

/**
 * Batas jumlah produk yang dipetakan.
 *
 * Protokol sitemap membatasi 50.000 URL per berkas. Katalog ini sekitar 2.800
 * produk, jadi masih jauh — angka ini ada sebagai rem kalau katalog tumbuh
 * berlipat, supaya berkasnya tidak diam-diam melewati batas dan ditolak utuh
 * oleh Google. Kalau suatu saat benar-benar mendekati, pecah jadi beberapa
 * berkas lewat `generateSitemaps`, jangan sekadar naikkan angkanya.
 */
const MAX_PRODUCTS = 5000;

/**
 * Halaman yang isinya ditulis tangan dan jarang berubah.
 *
 * `priority` di sini adalah bobot RELATIF antar halaman situs ini sendiri —
 * bukan janji peringkat, dan tidak berpengaruh terhadap situs lain. Beranda dan
 * katalog dapat porsi terbesar karena dari sanalah sebagian besar penjelajahan
 * dimulai; halaman kebijakan paling kecil karena tidak dimaksudkan menarik
 * pengunjung dari pencarian.
 *
 * Yang sengaja TIDAK dimasukkan:
 * - `/admin` — sudah ditutup di robots.ts, dan belum berpelindung login.
 * - `/search` — hasil pencarian sudah `robots: { index: false }` di halamannya.
 * - `/cart`, `/checkout`, `/account`, `/login`, `/register` — khusus satu
 *   pengguna, tidak ada gunanya di hasil pencarian.
 * - `/build-pc/print` — keluaran cetak, bukan halaman untuk dibaca.
 */
const STATIC_ROUTES: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}> = [
  { path: "", changeFrequency: "daily", priority: 1 },
  { path: "/shop", changeFrequency: "daily", priority: 0.9 },
  { path: "/build-pc", changeFrequency: "weekly", priority: 0.9 },
  { path: "/tools", changeFrequency: "monthly", priority: 0.8 },
  { path: "/stores", changeFrequency: "monthly", priority: 0.8 },
  // `/blog` dibuang sementara: halamannya dinonaktifkan karena WordPress
  // sumbernya sudah tidak terjangkau (lihat src/app/blog/_nonaktif/README.md).
  // Mengumumkan alamat yang menjawab 404 ke mesin pencari hanya mengundang
  // perayapan sia-sia. Kembalikan baris ini saat blog dihidupkan lagi.
  { path: "/about", changeFrequency: "monthly", priority: 0.6 },
  { path: "/contact", changeFrequency: "monthly", priority: 0.6 },
  { path: "/support", changeFrequency: "monthly", priority: 0.5 },
  { path: "/faq", changeFrequency: "monthly", priority: 0.5 },
  // Halaman induk kebijakan. Keempat anaknya sudah lama ada di sini sementara
  // induknya tidak — padahal itulah alamat yang ditaut dari footer setiap
  // halaman, dan satu-satunya yang menampilkan keempat kebijakan sekaligus.
  { path: "/kebijakan", changeFrequency: "yearly", priority: 0.4 },
  // Halaman kebijakannya sendiri TIDAK di sini lagi: sejak staff bisa menambah
  // dan menghapus kebijakan lewat panel admin, daftar yang ditulis di kode akan
  // salah dua arah sekaligus — halaman baru tidak pernah diumumkan, dan halaman
  // yang sudah dihapus terus diumumkan sampai ada yang ingat menyuntingnya.
  // Lihat `policyEntries` di bawah.
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  /**
   * Lingkungan yang tidak boleh diindeks TIDAK menghasilkan peta situs sama
   * sekali — bukan peta berisi alamat staging.
   *
   * `robots.txt` di sana memang sudah `Disallow: /`, tapi keduanya bekerja
   * lewat jalur berbeda: robots melarang crawler yang PATUH, sedangkan peta
   * situs adalah undangan aktif yang bisa ditemukan lewat jalan lain — orang
   * mengirimkannya sendiri ke Search Console, alat SEO pihak ketiga
   * mengambilnya, atau crawler yang tidak patuh membacanya langsung. Menutup
   * satu pintu sambil membiarkan yang lain terbuka bukan penutupan.
   *
   * Peta kosong, BUKAN 404: crawler yang meminta alamat ini mendapat jawaban
   * sah yang menyatakan "tidak ada yang perlu diindeks", bukan galat yang
   * mengundang percobaan ulang.
   */
  if (!(await isIndexableRequest())) {
    return [];
  }

  // Dari host request (lewat daftar izin di `resolveSiteUrl`), BUKAN dari
  // `NEXT_PUBLIC_SITE_URL`.
  //
  // Env itu terbukti masih `http://localhost:3000` di deployment produksi pada
  // 13 Agustus 2026, dan akibatnya SELURUH 2.886 URL di peta ini menunjuk
  // `localhost` — daftar alamat yang tidak bisa dijangkau siapa pun, disajikan
  // atas nama domain HNS. Peta situs yang salah alamat lebih buruk daripada
  // tidak punya peta sama sekali.
  const baseUrl = await resolveSiteUrl();
  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${baseUrl}${route.path}`,
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  // Database bisa saja tidak terjangkau saat peta ini dibangun ulang. Kalau itu
  // terjadi, kirim halaman statis apa adanya alih-alih melempar error: peta
  // yang sebagian jauh lebih berguna bagi crawler daripada balasan 500 yang
  // membuat SELURUH peta hilang, termasuk halaman yang sebetulnya baik-baik saja.
  let productEntries: MetadataRoute.Sitemap = [];
  let categoryEntries: MetadataRoute.Sitemap = [];
  let prebuildEntries: MetadataRoute.Sitemap = [];
  let policyEntries: MetadataRoute.Sitemap = [];
  let promoEntries: MetadataRoute.Sitemap = [];

  try {
    const [products, categories, prebuild, policies, promos] = await Promise.all([
      getProductsForSitemap(MAX_PRODUCTS),
      getCategories({ hideEmpty: true, perPage: 500 }),
      getPcPrebuildConfig(),
      getPolicyPages(),
      getLivePromos(),
    ]);

    /**
     * Hanya promo yang SEDANG berlangsung. Promo yang sudah lewat tetap bisa
     * dibuka tapi bertanda `noindex` (app/promo/[slug]/page.tsx) — mengumumkan
     * alamat yang sekaligus menolak diindeks adalah sinyal yang bertentangan.
     * `/promo` sendiri ikut hanya kalau ada isinya.
     */
    promoEntries =
      promos.length === 0
        ? []
        : [
            { url: `${baseUrl}/promo`, lastModified: now, changeFrequency: "daily" as const, priority: 0.7 },
            ...promos.map((promo) => ({
              url: `${baseUrl}/promo/${promo.slug}`,
              lastModified: now,
              changeFrequency: "daily" as const,
              priority: 0.7,
            })),
          ];

    /**
     * Kebijakan yang sedang tayang, apa pun jumlahnya.
     *
     * `getPolicyPages()` punya fallback ke konten bawaan saat database tidak
     * terjangkau, jadi keempat alamat lama tetap terpeta walau query-nya gagal
     * — bukan berarti blok ini boleh keluar dari `try`, karena kegagalan lain
     * di atasnya tetap melompat ke `catch`.
     */
    policyEntries = policies.map((policy) => ({
      url: `${baseUrl}/kebijakan/${policy.slug}`,
      lastModified: now,
      changeFrequency: "yearly" as const,
      priority: 0.3,
    }));

    productEntries = products.map((product) => ({
      url: `${baseUrl}/product/${product.slug}`,
      // Tanggal perubahan produk yang sebenarnya. Memakai "sekarang" untuk
      // semua produk akan memberi tahu crawler bahwa 2.800 halaman berubah tiap
      // jam, dan sinyal yang jelas keliru begitu justru membuat tanggalnya
      // diabaikan sama sekali.
      lastModified: product.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }));

    categoryEntries = categories.map((category) => ({
      url: `${baseUrl}/category/${category.slug}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    }));

    /**
     * PC Prebuild ikut peta situs HANYA saat fiturnya menyala.
     *
     * Ini bukan kehati-hatian berlebih: saat `enabled` mati, `/pc-prebuild`
     * dan setiap halaman paketnya me-redirect ke `/build-pc`
     * (lihat app/pc-prebuild/page.tsx). Mengumumkan alamat yang selalu
     * melempar ke tempat lain membuat crawler menilai isinya duplikat
     * `/build-pc`, dan itu merugikan halaman yang dituju, bukan cuma yang
     * mengalihkan.
     *
     * Karena itu pula ia ada di sini, bukan di `STATIC_ROUTES`: daftar itu
     * dikirim apa adanya bahkan ketika database tidak terjangkau, sedangkan
     * yang satu ini butuh jawaban dari database untuk tahu ia boleh tampil.
     */
    if (prebuild.enabled) {
      prebuildEntries = [
        {
          url: `${baseUrl}/pc-prebuild`,
          lastModified: now,
          changeFrequency: "weekly" as const,
          priority: 0.9,
        },
        // Draf tidak diumumkan: alamatnya 404 bagi Googlebot (docs/11 §19).
        ...publishedPresets(prebuild).map((preset) => ({
          url: `${baseUrl}/pc-prebuild/${encodeURIComponent(preset.id)}`,
          lastModified: now,
          changeFrequency: "weekly" as const,
          priority: 0.8,
        })),
      ];
    }
  } catch (error) {
    console.error("Sitemap: gagal memuat produk/kategori/prebuild/promo", error);
  }

  return [
    ...staticEntries,
    ...policyEntries,
    ...promoEntries,
    ...prebuildEntries,
    ...categoryEntries,
    ...productEntries,
  ];
}
