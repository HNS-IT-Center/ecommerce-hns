import {
  COMPANY_LEGAL_NAME,
  CS_EMAIL,
  SOCIAL_LINKS,
} from "@/lib/constants/contact";

/**
 * Structured data (schema.org) tingkat situs: identitas badan usaha dan FAQ.
 *
 * Dipisah dari JSX supaya bentuknya bisa diperiksa tanpa merender halaman, dan
 * supaya `@id` organisasi punya SATU sumber. Structured data per cabang ada di
 * `features/stores/lib/structured-data.ts` dan menunjuk ke `@id` yang sama.
 *
 * Aturan yang berlaku untuk seluruh berkas ini: hanya fakta yang sudah pasti.
 * Mesin pencari dan jawaban AI mengulang isi structured data ke pelanggan
 * sebagai pernyataan HNS, jadi angka atau janji yang dikarang di sini sama
 * akibatnya dengan menulisnya di halaman (semangat CLAUDE.md §2.7).
 */

/**
 * `@id` organisasi induk. Tiap cabang menunjuk ke sini lewat
 * `parentOrganization`; tanpa jangkar yang sama persis, dua toko terbaca sebagai
 * dua badan usaha yang tidak berhubungan.
 */
export function organizationId(siteUrl: string): string {
  return `${siteUrl}/#organization`;
}

type OrganizationInput = {
  siteUrl: string;
  name: string;
  /** Nomor CS dari env, bentuk internasional. */
  telephone: string;
};

/**
 * Bidang yang dikuasai HNS, untuk `knowsAbout`. Diambil dari lini bisnis yang
 * tercatat (CLAUDE.md §1 dan logo), bukan daftar kata kunci SEO.
 */
const KNOWS_ABOUT = [
  "PC gaming",
  "Rakit PC",
  "Komponen PC",
  "Gaming gear",
  "Laptop",
  "Printer",
  "Jaringan komputer",
  "Servis laptop dan PC",
  "Upgrade hardware",
] as const;

/**
 * Keterangan badan usaha untuk mesin pencari dan jawaban AI.
 *
 * Menggantikan slogan "Pusat IT & Gaming terpercaya di Batam. Harga terbaik,
 * garansi resmi, ..." (9 Desember 2026). Slogan itu boleh hidup di materi
 * promosi, tapi di sini ia dibaca sebagai fakta dan dikutip ulang ke pelanggan:
 * "terpercaya" dan "harga terbaik" tidak bisa dibuktikan, dan "garansi resmi"
 * tidak berlaku sama untuk semua produk. Isinya hanya apa yang dijual dan
 * dikerjakan HNS.
 */
const ORGANIZATION_DESCRIPTION =
  "Toko komputer di Batam yang dikelola PT. Sentral Berkat Teknologi. Menjual PC gaming, komponen PC, laptop, dan gaming gear, serta melayani rakit PC dan servis laptop/PC.";

export function buildOrganizationJsonLd({
  siteUrl,
  name,
  telephone,
}: OrganizationInput): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": organizationId(siteUrl),
    name,
    legalName: COMPANY_LEGAL_NAME,
    url: siteUrl,
    /**
     * Logo persegi dari ikon PWA (512×512, tanda "HNS" saja). Google meminta
     * minimal 112×112 dan menampilkannya di kotak persegi; logo lebar
     * `Logo HNS IT Center.png` akan terpotong atau mengecil tak terbaca.
     */
    logo: `${siteUrl}/icons/icon-512.png`,
    image: `${siteUrl}/og-image.png`,
    description: ORGANIZATION_DESCRIPTION,
    email: CS_EMAIL,
    telephone,
    /**
     * Alamat sengaja hanya sampai kota. Alamat jalan lengkap ada di tiap cabang
     * (`ComputerStore`), dan alamat resmi usaha di footer masih berselisih kode
     * pos dengan data cabang Gateway (29443 vs 29444). Menulis salah satunya di
     * sini sebelum dipastikan hanya menambah satu sumber lagi yang bisa keliru.
     */
    address: {
      "@type": "PostalAddress",
      addressLocality: "Batam",
      addressRegion: "Kepulauan Riau",
      addressCountry: "ID",
    },
    areaServed: { "@type": "City", name: "Batam" },
    knowsAbout: [...KNOWS_ABOUT],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      telephone,
      email: CS_EMAIL,
      areaServed: "ID",
      availableLanguage: ["id"],
    },
    /**
     * Akun resmi saja. Halaman Google Maps tiap cabang tidak di sini, melainkan
     * di `hasMap` milik cabangnya: ia milik tempat, bukan badan usaha.
     */
    sameAs: Object.values(SOCIAL_LINKS),
  };
}

type AboutPageInput = {
  siteUrl: string;
  /** Path halaman, mis. "/about". Harus sama dengan canonical halamannya. */
  path: string;
  name: string;
  description: string;
};

/**
 * `AboutPage` untuk /about: menandai halaman ini sebagai profil resmi badan
 * usaha. `about` dan `mainEntity` menunjuk `@id` organisasi di root layout,
 * bukan menyalin isinya, supaya data perusahaan tetap punya satu sumber dan
 * mesin pencari menggabungkan keduanya sebagai satu entitas.
 */
export function buildAboutPageJsonLd({
  siteUrl,
  path,
  name,
  description,
}: AboutPageInput): Record<string, unknown> {
  const url = `${siteUrl}${path}`;
  return {
    "@context": "https://schema.org",
    "@type": "AboutPage",
    "@id": `${url}#webpage`,
    url,
    name,
    description,
    inLanguage: "id-ID",
    about: { "@id": organizationId(siteUrl) },
    mainEntity: { "@id": organizationId(siteUrl) },
  };
}

type FaqEntry = { question: string; answer: string };

/**
 * `FAQPage` dari isi FAQ yang benar-benar tampil di halaman.
 *
 * Google mensyaratkan tanya-jawab di markup sama dengan yang terlihat
 * pengunjung, jadi masukannya harus daftar yang sama dengan yang dirender, bukan
 * daftar terpisah.
 *
 * Catatan harapan: sejak Agustus 2023 Google hanya menampilkan rich result FAQ
 * untuk situs pemerintah dan kesehatan. Markup ini tetap dipasang karena mesin
 * AI membaca tanya-jawab yang terstruktur jauh lebih andal daripada akordeon
 * HTML, bukan karena akan muncul tampilan khusus di Google.
 */
export function buildFaqPageJsonLd(
  items: readonly FaqEntry[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}
