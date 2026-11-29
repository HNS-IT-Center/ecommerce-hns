/**
 * Kategori paket PC Prebuild — daftar tertutup yang dipilih staff per paket.
 *
 * Berkas ini SENGAJA tidak mengimpor apa pun, supaya editor admin dan halaman
 * pelanggan (keduanya bisa Client Component) memakainya tanpa menyeret Prisma
 * ke bundle browser — jebakan yang sama dengan `performance.ts`
 * (docs/11-pc-prebuild.md §7).
 *
 * ## Dipilih staff, tidak pernah ditebak
 *
 * Kategori TIDAK diturunkan dari nama paket ("Office" di nama) ataupun dari
 * hasil analisis AI (`resolutionTier: "office"`). Nama bisa diganti kapan saja
 * dan analisis bisa belum ada atau belum tayang; kalau kategori menumpang
 * keduanya, paket bisa pindah bagian di halaman pelanggan tanpa ada yang
 * mengubah kategorinya. Yang menentukan hanya bidang `category` di preset.
 *
 * Paket lama yang belum punya kategori tetap SAH — parser membiarkannya kosong
 * dan halaman pelanggan hanya menampilkannya di tab "Semua". Yang mewajibkan
 * kategori hanya penyimpanan dari panel admin (`savePcPrebuildPreset`), supaya
 * paket yang disimpan sejak fitur ini ada tidak bisa lupa diberi kategori,
 * tanpa membuat paket lama hilang dari halaman.
 *
 * Kategori bukan harga — ia hanya menentukan di bagian mana paket tampil.
 */

export const PREBUILD_CATEGORIES = [
  {
    id: "gaming",
    label: "PC Gaming",
    shortLabel: "Gaming",
    description: "Untuk main game, streaming, dan editing.",
  },
  {
    id: "office",
    label: "PC Office",
    shortLabel: "Office",
    description: "Untuk kerja kantor, sekolah, kasir, dan administrasi harian.",
  },
] as const

export type PrebuildCategoryId = (typeof PREBUILD_CATEGORIES)[number]["id"]

export type PrebuildCategory = (typeof PREBUILD_CATEGORIES)[number]

const CATEGORY_IDS = new Set<string>(PREBUILD_CATEGORIES.map((c) => c.id))

/** Nilai mentah → id kategori yang dikenal, atau `undefined`. Id asing DIBUANG. */
export function parsePrebuildCategory(value: unknown): PrebuildCategoryId | undefined {
  if (typeof value !== "string") return undefined
  return CATEGORY_IDS.has(value) ? (value as PrebuildCategoryId) : undefined
}
