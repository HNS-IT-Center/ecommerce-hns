/**
 * Urutan nilai atribut pembeda varian ("128GB, 256GB, 512GB, 1TB, 2TB") — per
 * PRODUK, diatur staff dengan drag & drop di editor varian.
 *
 * Disimpan sebagai `product_attributes.position` milik induk, yang sudah
 * dibaca halaman produk (`productInclude` → `orderBy: position`). Tidak ada
 * kolom baru: yang berubah hanya angka posisi yang ditulis saat menyimpan.
 *
 * Dipakai di DUA sisi dengan aturan yang sama — editor (untuk menampilkan
 * daftar yang diseret) dan `syncProductVariations` (untuk menulis posisinya) —
 * supaya urutan yang dilihat staff persis urutan yang tersimpan.
 *
 * Kuncinya nama atribut dalam huruf kecil (`variationValueOrderKey`), sama
 * seperti perlakuan nama atribut di tempat lain: "WARNA" dan "Warna" satu
 * atribut. Nilai dicocokkan tanpa membedakan huruf besar/kecil, karena
 * server pun menggabungkan "Black" dan "BLACK" jadi satu pilihan.
 */

/** Urutan per atribut, dikunci `variationValueOrderKey(namaAtribut)`. */
export type VariationValueOrder = Record<string, string[]>

/** Batas wajar supaya payload asing tidak bisa memaksa server memproses daftar raksasa. */
const MAX_ATTRIBUTES = 20
const MAX_VALUES_PER_ATTRIBUTE = 500

export function variationValueOrderKey(attributeName: string): string {
  return attributeName.trim().toLowerCase()
}

/**
 * Nilai unik satu atribut di seluruh varian, menurut kemunculan PERTAMA.
 * Ejaan yang menang adalah yang pertama muncul — sama dengan server.
 */
export function distinctVariationValues(
  variations: { attributes: Record<string, string | undefined> }[],
  attributeName: string,
): string[] {
  const hasil: string[] = []
  const sudah = new Set<string>()
  for (const variation of variations) {
    const value = variation.attributes[attributeName]?.trim()
    if (!value) continue
    const kunci = value.toLowerCase()
    if (sudah.has(kunci)) continue
    sudah.add(kunci)
    hasil.push(value)
  }
  return hasil
}

/**
 * Susun `values` menurut `preferred`.
 *
 * - Nilai yang ada di `preferred` tampil lebih dulu, sesuai urutannya.
 * - Nilai yang BELUM pernah diurutkan (mis. varian yang baru ditambah) menyusul
 *   di belakang dengan urutan kemunculannya — bukan hilang, bukan diselipkan.
 * - Nilai di `preferred` yang sudah tidak dipakai varian mana pun diabaikan.
 *
 * Ejaan yang dikembalikan selalu dari `values`, bukan dari `preferred`.
 */
export function orderVariationValues(values: string[], preferred: string[] | undefined): string[] {
  if (!preferred || preferred.length === 0) return values

  const sisa = new Map(values.map((v) => [v.toLowerCase(), v]))
  const hasil: string[] = []

  for (const p of preferred) {
    const kunci = p.trim().toLowerCase()
    const value = sisa.get(kunci)
    if (value === undefined) continue
    hasil.push(value)
    sisa.delete(kunci)
  }

  // `Map` mempertahankan urutan sisipan, jadi sisanya tetap urut kemunculan.
  return [...hasil, ...sisa.values()]
}

/**
 * Bersihkan kiriman klien. Field ini datang dari body JSON yang tidak
 * divalidasi skema mana pun (`api/admin/products/route.ts` hanya meng-cast),
 * jadi bentuk apa pun yang tidak dikenal dibuang — bukan dipercaya.
 */
export function parseVariationValueOrder(raw: unknown): VariationValueOrder {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {}

  const hasil: VariationValueOrder = {}
  for (const [nama, daftar] of Object.entries(raw).slice(0, MAX_ATTRIBUTES)) {
    if (!Array.isArray(daftar)) continue
    const nilai = daftar
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .slice(0, MAX_VALUES_PER_ATTRIBUTE)
    if (nilai.length > 0) hasil[variationValueOrderKey(nama)] = nilai
  }
  return hasil
}

/**
 * Urutkan daftar VARIAN (bukan nilai) menurut urutan nilai atribut induknya —
 * aturan yang sama dengan chip di halaman produk.
 *
 * Halaman produk menampilkan satu deret chip per atribut, diurutkan menurut
 * `position` baris atribut induk. Layar yang menampilkan varian sebagai daftar
 * datar (PC Builder) memakai fungsi ini supaya urutannya sama: dibandingkan
 * menurut atribut pertama induk, lalu atribut kedua, dan seterusnya. Nilai yang
 * tidak ada di induk menyusul di belakang; seri mempertahankan urutan masuk.
 *
 * @param parentRows Baris atribut induk, SUDAH terurut `position` naik.
 * @param attributesOf Pasangan nama–nilai atribut milik satu varian.
 */
export function sortVariationsByParentOrder<T>(
  variations: T[],
  parentRows: { name: string; value: string }[],
  attributesOf: (variation: T) => { name: string; value: string }[],
): T[] {
  if (variations.length < 2 || parentRows.length === 0) return variations

  // Peringkat nilai per atribut, dan urutan atribut menurut kemunculan pertama.
  const peringkat = new Map<string, Map<string, number>>()
  for (const row of parentRows) {
    const kunci = variationValueOrderKey(row.name)
    let nilai = peringkat.get(kunci)
    if (!nilai) {
      nilai = new Map()
      peringkat.set(kunci, nilai)
    }
    const v = row.value.trim().toLowerCase()
    if (!nilai.has(v)) nilai.set(v, nilai.size)
  }
  const urutanAtribut = [...peringkat.keys()]

  const kunciVarian = (variation: T): number[] => {
    const milik = new Map(
      attributesOf(variation).map((a) => [variationValueOrderKey(a.name), a.value.trim().toLowerCase()]),
    )
    return urutanAtribut.map((attr) => {
      const v = milik.get(attr)
      const r = v === undefined ? undefined : peringkat.get(attr)?.get(v)
      return r ?? Number.MAX_SAFE_INTEGER
    })
  }

  return variations
    .map((variation, index) => ({ variation, index, kunci: kunciVarian(variation) }))
    .sort((a, b) => {
      for (let i = 0; i < a.kunci.length; i++) {
        if (a.kunci[i] !== b.kunci[i]) return a.kunci[i] - b.kunci[i]
      }
      return a.index - b.index
    })
    .map((x) => x.variation)
}
