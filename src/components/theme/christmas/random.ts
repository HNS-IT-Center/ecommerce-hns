/**
 * Bilangan acak BERBENIH untuk hiasan Natal.
 *
 * Bukan `Math.random()`: seluruh hiasan dirender di server lalu dihidrasi di
 * klien, dan angka acak yang berbeda di kedua sisi memicu hydration mismatch.
 * Dengan benih yang sama, server dan klien menghasilkan susunan yang identik —
 * dan susunannya juga stabil antar kunjungan, jadi lampu tidak "melompat" tiap
 * halaman dibuka.
 *
 * Generator Park–Miller: cukup acak untuk sebaran hiasan, dan hasil kalinya
 * (maksimal ~3,6 × 10¹³) masih jauh di bawah batas bilangan bulat aman JS.
 */
export function seededRandom(seed: number): () => number {
  let state = Math.abs(Math.floor(seed)) % 2147483647
  if (state === 0) state = 1
  return () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

/** Hash string sederhana (djb2) — untuk memilih varian dari id/slug produk. */
export function hashString(value: string): number {
  let hash = 5381
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

/** Bulatkan ke satu desimal untuk atribut SVG — memangkas ukuran HTML. */
export function r1(n: number): number {
  return Math.round(n * 10) / 10
}
