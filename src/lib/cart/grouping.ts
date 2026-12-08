import { applicablePrebuildDiscount } from "@/lib/pc-prebuild/discount"
import type { CartItem } from "@/store/cart"

/**
 * Mengelompokkan isi keranjang jadi blok yang bisa dirender.
 *
 * Komponen paket PC Prebuild disimpan sebagai baris keranjang biasa (lihat
 * `CartBundleRef` di store/cart.ts) supaya jalur harganya tidak bercabang.
 * Berkas inilah yang mengembalikan bentuk "satu kesatuan" itu ke layar —
 * dan ia SATU tempat, dipakai `/cart`, panel keranjang, dan `/checkout`.
 *
 * Kalau tiap halaman mengelompokkan sendiri, cepat atau lambat ada satu yang
 * menampilkan tujuh komponen berserakan sementara dua halaman lain
 * menampilkannya sebagai paket — dan pelanggan tidak punya cara tahu mana yang
 * benar.
 *
 * Tidak mengimpor apa pun selain tipe, jadi aman dipakai Server maupun Client
 * Component.
 */

export type CartGroup =
  | { kind: "item"; key: string; item: CartItem }
  | {
      kind: "bundle"
      key: string
      presetId: string
      name: string
      /** Jumlah paket. Kuantitas tiap baris sudah dikali angka ini. */
      quantity: number
      lines: CartItem[]
    }

/**
 * Potongan per paket yang dipakai menghitung — SELALU dari server
 * (`bundleDiscountByKey`). Keranjang tidak lagi menyimpan potongan maupun harga
 * (7 Desember 2026), jadi tidak ada nilai bawaan yang bisa dipakai diam-diam.
 */
export type BundleDiscountOf = (group: Extract<CartGroup, { kind: "bundle" }>) => number

/**
 * Urutannya mengikuti KEMUNCULAN PERTAMA tiap kelompok, bukan mengumpulkan
 * semua paket di atas. Barang yang baru dimasukkan pelanggan harus muncul di
 * tempat yang ia harapkan; daftar yang menyusun ulang dirinya sendiri membuat
 * orang mengira barangnya tidak jadi masuk.
 */
export function groupCartItems(items: CartItem[]): CartGroup[] {
  const groups: CartGroup[] = []
  const indeksBundle = new Map<string, number>()

  for (const item of items) {
    const bundle = item.bundle
    if (!bundle) {
      groups.push({ kind: "item", key: item.id, item })
      continue
    }

    const sudahAda = indeksBundle.get(bundle.key)
    if (sudahAda === undefined) {
      indeksBundle.set(bundle.key, groups.length)
      groups.push({
        kind: "bundle",
        key: bundle.key,
        presetId: bundle.presetId,
        name: bundle.name,
        quantity: bundle.quantity,
        lines: [item],
      })
      continue
    }

    const group = groups[sudahAda]
    if (group.kind === "bundle") group.lines.push(item)
  }

  return groups
}

/**
 * Total satu kelompok menurut harga satuan yang diberikan pemanggil.
 *
 * `unitPriceOf` sengaja dioper dari luar: di `/cart` dan `/checkout` harga
 * satuannya berasal dari katalog (hasil `useCatalogPricing`), bukan dari angka
 * yang mengendap di localStorage. Menjumlahkan harga satuan katalog boleh —
 * yang dilarang CLAUDE.md §2.7 adalah menurunkan harga baru dari rumus.
 */
export function groupTotal(
  group: CartGroup,
  unitPriceOf: (item: CartItem) => number,
  discountOf: BundleDiscountOf
): number {
  return groupNormalTotal(group, unitPriceOf) - groupDiscount(group, unitPriceOf, discountOf)
}

/** Total sebelum potongan paket — untuk harga coret. */
export function groupNormalTotal(
  group: CartGroup,
  unitPriceOf: (item: CartItem) => number
): number {
  if (group.kind === "item") return unitPriceOf(group.item) * group.item.quantity
  return group.lines.reduce((total, line) => total + unitPriceOf(line) * line.quantity, 0)
}

/**
 * Potongan paket yang berlaku untuk SELURUH jumlah paket di kelompok ini.
 *
 * Penjaganya dinilai per SATU paket — potongan yang menyamai total satu paket
 * tidak berlaku — lalu dikali jumlah paket. Rumusnya sama persis dengan yang
 * dijalankan server saat memesan (`prepareCheckoutWhatsApp`).
 */
export function groupDiscount(
  group: CartGroup,
  unitPriceOf: (item: CartItem) => number,
  discountOf: BundleDiscountOf
): number {
  if (group.kind === "item") return 0
  const jumlahPaket = Math.max(1, group.quantity)
  const normalPerPaket = groupNormalTotal(group, unitPriceOf) / jumlahPaket
  return applicablePrebuildDiscount(discountOf(group), normalPerPaket) * jumlahPaket
}

/** Seluruh baris keranjang di dalam sebuah kelompok. */
export function groupLines(group: CartGroup): CartItem[] {
  return group.kind === "item" ? [group.item] : group.lines
}

/**
 * Paket yang salah satu komponennya sudah ditarik dari katalog.
 *
 * Dilaporkan di level PAKET, bukan per komponen: PC yang kehilangan
 * motherboard-nya bukan pesanan yang lebih murah, ia pesanan yang tidak bisa
 * dipenuhi. Pelanggan yang memutuskan mau mengeluarkan paketnya atau tidak —
 * dan sampai itu diputuskan, paketnya tidak ikut ke pesan CS
 * (`prepareCheckoutWhatsApp` yang menegakkannya di server).
 */
export function isGroupBlocked(group: CartGroup, unavailableCartItemIds: string[]): boolean {
  if (unavailableCartItemIds.length === 0) return false
  return groupLines(group).some((line) => unavailableCartItemIds.includes(line.id))
}

/**
 * Total yang BOLEH ditampilkan sebagai "Total Belanja".
 *
 * Ia dijumlahkan dari kelompok yang sama persis dengan yang sedang dirender,
 * memakai `unitPriceOf` yang sama pula — jadi angka besar di ringkasan tidak
 * bisa lagi berbeda dari penjumlahan baris yang dilihat pelanggan.
 *
 * JANGAN kembali menampilkan `pricing.total` dari server apa adanya. Angka itu
 * adalah POTRET keranjang pada detik katalog dibaca (sekali per kunjungan,
 * lihat `useCatalogPricing`). Begitu pelanggan menambah barang atau mengubah
 * kuantitas sesudahnya, potret itu tidak ikut berubah sementara baris-barisnya
 * berubah — dan totalnya membeku di angka lama tanpa penanda apa pun. Persis
 * itu yang terjadi di `/cart` dan panel `/build-pc`.
 *
 * Potret dari server tetap dipakai untuk hal yang memang statis: harga satuan
 * per baris (`unitPriceOf`), daftar barang yang hilang, dan daftar perubahan
 * harga. Yang tidak boleh diambil darinya hanyalah TOTAL — satu-satunya angka
 * yang berubah setiap kali keranjang disentuh.
 *
 * Paket yang ditahan tidak ikut dihitung, sama seperti ia tidak ikut dikirim ke
 * CS — lihat `isGroupBlocked`.
 */
export function groupsTotal(
  groups: CartGroup[],
  unitPriceOf: (item: CartItem) => number,
  unavailableCartItemIds: string[] = [],
  discountOf: BundleDiscountOf
): number {
  return groups
    .filter((group) => !isGroupBlocked(group, unavailableCartItemIds))
    .reduce((total, group) => total + groupTotal(group, unitPriceOf, discountOf), 0)
}

/* ------------------------------------------------------------------------- *
 * Harga dari server — satu-satunya sumber angka di keranjang
 * ------------------------------------------------------------------------- */

/** Hasil pembacaan katalog yang dibutuhkan untuk menampilkan harga keranjang. */
export type CartCatalogPrices = {
  unitPriceByCartItemId: Record<string, number>
  unavailableCartItemIds: string[]
  bundleDiscountByKey: Record<string, number>
}

/**
 * Harga keranjang untuk DITAMPILKAN — dipakai panel keranjang, `/cart`, dan
 * `/checkout`, supaya ketiganya tidak pernah punya aturan sendiri.
 *
 * Sejak 7 Desember 2026 keranjang TIDAK menyimpan harga (lihat `store/cart.ts`).
 * Akibatnya ada keadaan yang dulu tidak ada: harga BELUM DIKETAHUI — server
 * belum menjawab, atau barangnya baru masuk setelah pembacaan terakhir. Untuk
 * keadaan itu setiap fungsi di sini mengembalikan `undefined`, dan tampilan
 * menggambar placeholder. Yang tidak boleh terjadi adalah angka pengganti:
 * total yang dijumlahkan dari sebagian baris terlihat sah padahal kurang.
 *
 * Barang yang terbukti tidak tersedia dihitung DIKETAHUI (bernilai 0 dan
 * ditandai), karena jawabannya memang sudah datang dari server.
 */
export type CartPricer = {
  unitPriceOf: (item: CartItem) => number | undefined
  isUnavailable: (item: { id: string }) => boolean
  discountOf: BundleDiscountOf
  unavailableCartItemIds: string[]
  /** Harga barang ini sudah datang dari server (atau ia terbukti tak tersedia). */
  isKnown: (item: CartItem) => boolean
  groupTotal: (group: CartGroup) => number | undefined
  groupNormalTotal: (group: CartGroup) => number | undefined
  groupDiscount: (group: CartGroup) => number | undefined
  /** Total "Total Belanja" — `undefined` selama SATU baris pun belum diketahui. */
  groupsTotal: (groups: CartGroup[]) => number | undefined
}

export function createCartPricer(prices: CartCatalogPrices | null): CartPricer {
  const unavailableCartItemIds = prices?.unavailableCartItemIds ?? []
  const isUnavailable = (item: { id: string }) => unavailableCartItemIds.includes(item.id)
  const isKnown = (item: CartItem) =>
    prices !== null && (prices.unitPriceByCartItemId[item.id] !== undefined || isUnavailable(item))
  const unitPriceOf = (item: CartItem) => prices?.unitPriceByCartItemId[item.id]
  const discountOf: BundleDiscountOf = (group) => prices?.bundleDiscountByKey[group.key] ?? 0

  // Hanya dipanggil setelah `isKnown` dipastikan untuk semua baris kelompok.
  const pasti = (item: CartItem) => unitPriceOf(item) ?? 0
  const kelompokDiketahui = (group: CartGroup) => groupLines(group).every(isKnown)

  return {
    unitPriceOf,
    isUnavailable,
    discountOf,
    unavailableCartItemIds,
    isKnown,
    groupTotal: (group) => (kelompokDiketahui(group) ? groupTotal(group, pasti, discountOf) : undefined),
    groupNormalTotal: (group) => (kelompokDiketahui(group) ? groupNormalTotal(group, pasti) : undefined),
    groupDiscount: (group) =>
      kelompokDiketahui(group) ? groupDiscount(group, pasti, discountOf) : undefined,
    groupsTotal: (groups) =>
      groups.every(kelompokDiketahui)
        ? groupsTotal(groups, pasti, unavailableCartItemIds, discountOf)
        : undefined,
  }
}
