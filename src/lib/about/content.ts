/**
 * Isi halaman Tentang Kami (`/about`) yang disunting staff di
 * `/admin/tentang-kami` (9 Desember 2026).
 *
 * TATA LETAK TETAP, ISI BISA DIGANTI. Urutan dan gaya section ditentukan kode;
 * yang disimpan hanya teks, foto, dan daftar di dalamnya. Page builder bebas
 * sengaja tidak dipilih: untuk satu halaman profil, kebebasan menyusun blok
 * hanya menambah cara membuat halamannya berantakan.
 *
 * Yang SENGAJA tidak ada di sini, karena sudah punya satu sumber:
 * - nama PT, alamat resmi, rekening, kontak, media sosial → `lib/constants/contact.ts`
 *   (dipakai juga footer dan structured data);
 * - alamat, jam, koordinat, dan foto cabang → tabel `stores` (`/admin/toko`).
 * Salinan kedua di sini cepat atau lambat akan berselisih dengan aslinya.
 *
 * Berkas ini murni (tanpa Prisma) supaya skema yang sama bisa dipakai editor
 * di browser dan server action yang menyimpannya.
 */
import { z } from "zod"

export const ABOUT_LIMITS = {
  title: 80,
  shortText: 160,
  paragraph: 1200,
  paragraphs: 6,
  services: 8,
  principles: 4,
  missions: 6,
  slides: 12,
  reviewsPerStore: 6,
  reviewText: 600,
  author: 60,
} as const

/**
 * Foto hasil unggah ke R2 (`/api/admin/media`), atau kosong.
 *
 * Hanya `https://`: nilainya dirender sebagai `src` gambar di halaman publik,
 * dan skema lain (`javascript:`, `data:`) tidak punya urusan di sana.
 */
const photoUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || v.startsWith("https://"), "Alamat foto harus diawali https://")

const text = (max: number) => z.string().trim().max(max)

const introSchema = z.object({
  title: text(ABOUT_LIMITS.title).min(1, "Judul halaman wajib diisi"),
  tagline: text(ABOUT_LIMITS.shortText),
  lead: text(ABOUT_LIMITS.paragraph),
  imageUrl: photoUrl,
  /** Tahun berdiri sebagai teks ("2015"); kosong = baris "Berdiri" disembunyikan. */
  foundedYear: z
    .string()
    .trim()
    .refine((v) => v === "" || /^(19|20)\d{2}$/.test(v), "Tahun berdiri harus 4 angka, mis. 2015"),
})

const storySchema = z.object({
  visible: z.boolean(),
  paragraphs: z.array(text(ABOUT_LIMITS.paragraph)).max(ABOUT_LIMITS.paragraphs),
})

const serviceSchema = z.object({
  title: text(ABOUT_LIMITS.title).min(1, "Judul bidang usaha wajib diisi"),
  description: text(ABOUT_LIMITS.shortText * 2),
  highlight: z.boolean(),
})

const servicesSchema = z.object({
  visible: z.boolean(),
  subtitle: text(ABOUT_LIMITS.shortText),
  items: z.array(serviceSchema).max(ABOUT_LIMITS.services),
})

const principleSchema = z.object({
  title: text(ABOUT_LIMITS.title).min(1, "Judul prinsip wajib diisi"),
  description: text(ABOUT_LIMITS.shortText * 2),
})

const principlesSchema = z.object({
  visible: z.boolean(),
  subtitle: text(ABOUT_LIMITS.shortText),
  items: z.array(principleSchema).max(ABOUT_LIMITS.principles),
})

const visionMissionSchema = z.object({
  visible: z.boolean(),
  vision: text(ABOUT_LIMITS.shortText * 2),
  missions: z.array(text(ABOUT_LIMITS.shortText * 2)).max(ABOUT_LIMITS.missions),
})

const slideSchema = z.object({
  imageUrl: photoUrl.refine((v) => v !== "", "Setiap slide wajib punya foto"),
  kind: text(24),
  title: text(ABOUT_LIMITS.title).min(1, "Judul slide wajib diisi"),
  caption: text(ABOUT_LIMITS.shortText * 2),
})

const momentsSchema = z.object({
  visible: z.boolean(),
  subtitle: text(ABOUT_LIMITS.shortText),
  slides: z.array(slideSchema).max(ABOUT_LIMITS.slides),
})

/**
 * Satu ulasan Google yang disalin staff.
 *
 * Waktunya bulan + tahun ("2026-11"), BUKAN teks relatif seperti di Google
 * ("2 bulan lalu"): teks relatif yang disalin sekali sudah salah sebulan
 * kemudian, dan tidak ada yang akan memperbaruinya.
 */
const reviewSchema = z.object({
  author: text(ABOUT_LIMITS.author).min(1, "Nama pengulas wajib diisi"),
  stars: z.number().int().min(1).max(5),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Bulan ulasan wajib diisi"),
  text: text(ABOUT_LIMITS.reviewText).min(1, "Isi ulasan wajib diisi"),
})

/**
 * Ringkasan Google satu cabang. Rating & jumlah ulasan disalin manual dari
 * Google Maps, jadi `checkedAt` wajib menyertainya: halaman menulis "Angka per
 * <tanggal>" supaya angka lama tidak terbaca sebagai angka hari ini.
 */
const storeReviewsSchema = z
  .object({
    rating: z.number().min(1).max(5).nullable(),
    reviewCount: z.number().int().min(0).max(1_000_000).nullable(),
    checkedAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    items: z.array(reviewSchema).max(ABOUT_LIMITS.reviewsPerStore),
  })
  .refine(
    (v) => (v.rating === null && v.reviewCount === null) || v.checkedAt !== null,
    { message: "Isi tanggal dicek untuk rating dan jumlah ulasan", path: ["checkedAt"] },
  )

const reviewsSchema = z.object({
  visible: z.boolean(),
  /** Kunci = `stores.id`. Cabang yang sudah dihapus disaring saat dirender. */
  stores: z.record(z.string().max(191), storeReviewsSchema),
})

export const aboutContentSchema = z.object({
  intro: introSchema,
  story: storySchema,
  services: servicesSchema,
  principles: principlesSchema,
  visionMission: visionMissionSchema,
  moments: momentsSchema,
  reviews: reviewsSchema,
})

export type AboutContent = z.infer<typeof aboutContentSchema>
export type AboutStoreReviews = z.infer<typeof storeReviewsSchema>
export type AboutReview = z.infer<typeof reviewSchema>
export type AboutSlide = z.infer<typeof slideSchema>

export const EMPTY_STORE_REVIEWS: AboutStoreReviews = {
  rating: null,
  reviewCount: null,
  checkedAt: null,
  items: [],
}

/**
 * Isi bawaan, dipakai sampai staff menyimpan versinya sendiri dan untuk section
 * yang datanya rusak.
 *
 * HANYA fakta yang sudah tercatat di project. Cerita awal, visi misi, dan momen
 * tidak punya isi bawaan (section-nya tersembunyi) karena satu-satunya cara
 * mengisinya tanpa staff adalah mengarang. Prinsip kerja hanya memuat tiga yang
 * benar-benar dijamin kode: harga dari katalog (CLAUDE.md §2.7), quotation yang
 * bisa diverifikasi (`/verify`), dan rekening atas nama PT (`BANK_ACCOUNTS`).
 */
export const DEFAULT_ABOUT_CONTENT: AboutContent = {
  intro: {
    title: "Tentang HNS IT Center",
    tagline: "Toko komputer di Batam, spesialis PC gaming.",
    lead:
      "HNS IT Center adalah toko komputer di Batam yang dikelola PT. Sentral Berkat Teknologi. Fokus kami adalah PC gaming: merakit PC, menyediakan komponen dan perlengkapan gaming, serta merawat dan meng-upgrade perangkat pelanggan.",
    imageUrl: "",
    foundedYear: "",
  },
  story: { visible: false, paragraphs: [] },
  services: {
    visible: true,
    subtitle: "Gaming adalah fokus utama, tapi bukan satu-satunya.",
    items: [
      {
        title: "Rakit PC gaming",
        description: "Menyusun dan merakit PC sesuai kebutuhan dan anggaran pelanggan.",
        highlight: true,
      },
      {
        title: "Komponen & perlengkapan gaming",
        description:
          "VGA, prosesor, motherboard, pendingin, casing, monitor, keyboard, mouse, dan headset.",
        highlight: false,
      },
      {
        title: "Laptop, printer & jaringan",
        description: "Laptop gaming dan kerja, printer, serta perangkat jaringan.",
        highlight: false,
      },
      {
        title: "Servis & upgrade",
        description: "Perbaikan laptop dan PC, serta upgrade RAM, SSD, VGA, atau prosesor.",
        highlight: false,
      },
      {
        title: "Kebutuhan kantor & instansi",
        description:
          "Pengadaan PC kerja, laptop, printer, dan jaringan untuk perusahaan, UKM, dan instansi di Batam.",
        highlight: false,
      },
    ],
  },
  principles: {
    visible: true,
    subtitle: "Berlaku untuk semua layanan: penjualan, rakit PC, servis, dan pengadaan kantor.",
    items: [
      {
        title: "Harga jelas sejak awal",
        description: "Harga barang mengikuti katalog di situs ini.",
      },
      {
        title: "Penawaran tertulis",
        description: "Quotation dari HNS bernomor dan bisa dicek keasliannya.",
      },
      {
        title: "Bayar ke rekening perusahaan",
        description:
          "Hanya ke rekening atas nama PT. Sentral Berkat Teknologi, tidak pernah ke rekening pribadi.",
      },
    ],
  },
  visionMission: { visible: false, vision: "", missions: [] },
  moments: { visible: false, subtitle: "Showcase rakitan, suasana toko, dan kegiatan kami.", slides: [] },
  reviews: { visible: true, stores: {} },
}

/**
 * Baca isi mentah dari tabel `settings` SECTION PER SECTION.
 *
 * Kolomnya JSON bebas. Kalau satu section rusak (mis. disunting tangan di
 * database), hanya section itu yang jatuh ke bawaan — sisa halaman tetap
 * menampilkan isi yang disimpan staff, bukan seluruhnya kembali ke awal.
 */
export function parseAboutContent(raw: unknown): AboutContent {
  const value = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  const pick = <K extends keyof AboutContent>(key: K): AboutContent[K] => {
    const parsed = aboutContentSchema.shape[key].safeParse(value[key])
    return parsed.success ? (parsed.data as AboutContent[K]) : DEFAULT_ABOUT_CONTENT[key]
  }

  return {
    intro: pick("intro"),
    story: pick("story"),
    services: pick("services"),
    principles: pick("principles"),
    visionMission: pick("visionMission"),
    moments: pick("moments"),
    reviews: pick("reviews"),
  }
}

/** Pesan galat pertama yang bisa dibaca staff, dari hasil validasi yang gagal. */
export function firstIssueMessage(error: z.ZodError): string {
  const issue = error.issues[0]
  return issue?.message ?? "Isi halaman tidak valid."
}
