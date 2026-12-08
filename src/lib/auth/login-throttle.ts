import "server-only"

import { createHash } from "node:crypto"

import { getPrisma } from "@/lib/prisma/client"

/**
 * Penahan brute force untuk login password — `/login` (pintu terpadu) dan
 * `admin/login` (halamannya meneruskan ke `/login`, tapi action-nya masih bisa
 * dipanggil langsung, jadi ikut dijaga).
 *
 * ## Dua batas, dua jenis serangan
 *
 * | Kunci | Batas | Menahan |
 * |---|---|---|
 * | identitas yang diketik | 5 gagal / 15 menit | menebak password SATU akun |
 * | IP pengirim | 30 gagal / 15 menit | mencoba banyak akun dari satu mesin |
 *
 * Batas identitas yang utama: ia tidak bisa diakali dengan memalsukan header
 * IP. Batas IP pelengkap — header `x-forwarded-for` bisa diisi pengirim
 * sendiri, jadi ia hanya menahan penyerang yang tidak repot memalsukannya.
 *
 * ## Kenapa di database, bukan di memori
 *
 * `registration-rate-limit.ts` menyimpan hitungannya di memori proses —
 * cukup untuk daftar & lupa password, tapi tidak untuk login: hitungannya
 * hilang setiap kali server restart atau deploy, dan tidak terbagi kalau
 * aplikasinya berjalan di lebih dari satu proses.
 *
 * ## Yang dijaga supaya penahan ini tidak jadi kebocoran
 *
 * - **Akun ada atau tidak, perlakuannya sama.** Identitas yang tidak terdaftar
 *   ikut dihitung dan ikut terkunci; kalau tidak, "kenapa email ini tidak
 *   pernah terkunci?" menjawab pertanyaan apakah email itu terdaftar.
 * - **Diperiksa SEBELUM password diverifikasi.** Identitas yang terkunci tidak
 *   menyentuh password sama sekali — termasuk password yang benar — supaya
 *   jawaban "terkunci" tidak berubah jadi "berhasil" di tebakan ke-6.
 * - **Yang disimpan hash**, bukan email/IP mentah (lihat model `LoginAttempt`).
 *
 * Harga yang diterima: pemilik akun yang identitasnya sedang ditebaki orang
 * lain ikut menunggu sampai 15 menit. Staff tetap bisa masuk lewat HNS SSO,
 * yang tidak melewati modul ini.
 */

const WINDOW_MS = 15 * 60_000
const MAX_FAILURES_PER_IDENTIFIER = 5
const MAX_FAILURES_PER_IP = 30
/** Umur maksimum baris — lebih dari cukup untuk jendela 15 menit di atas. */
const RETENTION_MS = 24 * 60 * 60_000

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

/** Identitas dinormalkan sama seperti pencariannya: huruf kecil, tanpa spasi tepi. */
function identifierKey(identifier: string): string {
  return sha256(`id:${identifier.trim().toLowerCase()}`)
}

/**
 * `null` kalau IP tidak terbaca. Batas IP dilewati untuk kasus itu: semua
 * pengunjung tanpa IP akan berbagi SATU kunci "unknown", dan 30 salah ketik
 * dari siapa saja cukup untuk mengunci login seluruh situs.
 */
function ipKey(ip: string): string | null {
  const bersih = ip.trim()
  if (!bersih || bersih === "unknown") return null
  return sha256(`ip:${bersih}`)
}

export type LoginThrottleResult = { ok: true } | { ok: false; retryAfterMinutes: number }

/**
 * Boleh mencoba login sekarang? SATU kueri untuk kedua batas — kuota koneksi
 * Hostinger (500/jam) dipakai juga oleh setiap halaman toko.
 */
export async function checkLoginThrottle(identifier: string, ip: string): Promise<LoginThrottleResult> {
  const idKey = identifierKey(identifier)
  const ipK = ipKey(ip)
  const sejak = new Date(Date.now() - WINDOW_MS)

  const rows = await getPrisma().loginAttempt.findMany({
    where: {
      createdAt: { gte: sejak },
      OR: [{ identifierKey: idKey }, ...(ipK ? [{ ipKey: ipK }] : [])],
    },
    select: { identifierKey: true, ipKey: true, createdAt: true },
    // TERBARU dulu. Yang menentukan kapan kunci dibuka adalah percobaan ke-N
    // dari yang paling baru; mengambil yang tertua akan membuka kunci terlalu
    // cepat begitu barisnya lebih banyak dari `take`.
    orderBy: { createdAt: "desc" },
    // Batas IP paling besar; lebih dari itu tidak mengubah keputusan.
    take: MAX_FAILURES_PER_IP + MAX_FAILURES_PER_IDENTIFIER,
  })

  const perId = rows.filter((r) => r.identifierKey === idKey)
  const perIp = ipK ? rows.filter((r) => r.ipKey === ipK) : []

  // Percobaan ke-N terbaru: begitu ia keluar dari jendela, hitungannya turun
  // di bawah batas dan kuncinya terbuka.
  const terkunci = [
    perId.length >= MAX_FAILURES_PER_IDENTIFIER ? perId[MAX_FAILURES_PER_IDENTIFIER - 1] : null,
    perIp.length >= MAX_FAILURES_PER_IP ? perIp[MAX_FAILURES_PER_IP - 1] : null,
  ].filter((r): r is (typeof rows)[number] => r !== undefined && r !== null)

  if (terkunci.length === 0) return { ok: true }

  const bukaPada = Math.max(...terkunci.map((r) => r.createdAt.getTime() + WINDOW_MS))
  return { ok: false, retryAfterMinutes: Math.max(1, Math.ceil((bukaPada - Date.now()) / 60_000)) }
}

/** Catat satu percobaan gagal, sekalian buang baris yang sudah kedaluwarsa. */
export async function recordLoginFailure(identifier: string, ip: string): Promise<void> {
  const prisma = getPrisma()
  await prisma.loginAttempt.create({
    data: { identifierKey: identifierKey(identifier), ipKey: ipKey(ip) },
  })
  // Pembersihan menumpang di jalur gagal — jalur yang memang jarang dan tidak
  // butuh cepat. Tanpa cron terpisah, tabel tidak pernah tumbuh melewati satu
  // hari percobaan.
  await prisma.loginAttempt.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } },
  })
}

/**
 * Login berhasil → catatan gagal identitas ini dihapus. Pemilik yang salah
 * ketik dua kali lalu berhasil tidak membawa sisa hitungan ke login berikutnya.
 * Catatan per IP sengaja TIDAK ikut dihapus: satu login sah dari sebuah IP
 * tidak boleh mengampuni tebakan ke akun-akun lain dari IP yang sama.
 */
export async function clearLoginFailures(identifier: string): Promise<void> {
  await getPrisma().loginAttempt.deleteMany({ where: { identifierKey: identifierKey(identifier) } })
}

export function loginThrottleMessage(retryAfterMinutes: number): string {
  return `Terlalu banyak percobaan login yang gagal. Coba lagi dalam ${retryAfterMinutes} menit.`
}
