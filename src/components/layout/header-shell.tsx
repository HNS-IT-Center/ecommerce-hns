"use client"

import { useEffect, useState } from "react"

import { useTransparentHeader } from "./transparent-header-provider"
import { cn } from "@/lib/utils"

/**
 * Ambang gulungan untuk menarik dan menurunkan hiasan yang menggantung di
 * bawah header (lampu Natal), dalam piksel.
 *
 * Lampu menjuntai ±40px di bawah garis header — tepat di tempat bilah sticky
 * `top-16` (tab beranda, kategori promo, deck PC Prebuild, tab halaman produk)
 * menempel. Selama halaman masih di puncak, bilah itu belum menempel dan lampu
 * aman; begitu digulung, lampu harus menyingkir supaya tidak menimpanya.
 *
 * Dua ambang (histeresis), bukan satu: dengan satu ambang, berhenti menggulir
 * tepat di sekitarnya membuat animasi tarik & jatuh bergantian tanpa henti.
 */
const DECOR_LIFT_AT = 60
const DECOR_DROP_AT = 24

/**
 * Keadaan hiasan header, dibaca globals.css lewat `data-decor`:
 * - `intro`   — render server & hidrasi pertama: lampu masih di dalam header,
 *               menunggu dijatuhkan (`dropped`) sesaat setelah halaman hidup.
 * - `rest`    — di puncak, tanpa animasi masuk (pindah halaman lewat tautan;
 *               lampunya sudah dijatuhkan di halaman pertama).
 * - `hidden`  — halaman dimuat sudah tergulung (tombol Back, tautan anchor);
 *               langsung tersembunyi, tanpa animasi tarik.
 * - `lifted`  — baru digulung turun; animasi tarik masuk ke header.
 * - `dropped` — kembali ke puncak; animasi jatuh dan berayun.
 * `rest` dan `hidden` sengaja dipisah dari `dropped` dan `lifted` supaya
 * animasinya hanya berjalan sebagai jawaban atas gulungan, bukan setiap kali
 * halaman dibuka. Gerakannya transisi CSS yang berbalik dari posisi saat
 * itu — gulungan naik-turun beruntun tidak membuat lampu meloncat.
 */
type DecorState = "intro" | "rest" | "hidden" | "lifted" | "dropped"

/**
 * Animasi jatuh pembuka hanya SEKALI per pemuatan dokumen, bukan setiap
 * pindah halaman. Header dirender ulang di tiap halaman (lihat `Header`), jadi
 * tanpa penanda ini lampu akan jatuh lagi setiap kali pengunjung mengklik
 * tautan. Variabel modul hidup selama dokumennya hidup: reload atau tab baru
 * memutar pembukanya lagi — dan memang harus, karena HTML server mengirim
 * lampu dalam keadaan `intro` (tersembunyi).
 */
let introPlayed = false

/**
 * Dibaca lewat rAF (paling banyak sekali per frame) — pola yang sama dengan
 * `TransparentHeaderProvider`. State hanya berubah saat ambang terlewati,
 * jadi menggulir di satu sisi ambang tidak memicu render ulang.
 */
function useDecorState(): DecorState {
  // Server dan hidrasi pertama selalu `intro`. Mount berikutnya dalam dokumen
  // yang sama (pindah halaman lewat tautan) langsung `rest`, tanpa animasi.
  const [state, setState] = useState<DecorState>(() => (introPlayed ? "rest" : "intro"))

  useEffect(() => {
    let frame = 0

    const readScroll = () => {
      frame = 0
      const y = window.scrollY
      setState((prev) => {
        const isUp = prev === "lifted" || prev === "hidden" || prev === "intro"
        if (!isUp && y > DECOR_LIFT_AT) return "lifted"
        if (isUp && y < DECOR_DROP_AT) return "dropped"
        return prev
      })
    }

    const handleScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(readScroll)
    }

    // Keadaan awal setelah halaman hidup. Lewat rAF, bukan setState langsung
    // di badan effect: pada frame itu keadaan `intro` dari HTML server sudah
    // terlukis, jadi transisi jatuhnya punya titik awal.
    // - sudah tergulung (tombol Back, tautan anchor): tersembunyi, tanpa animasi;
    // - masih `intro`: jatuhkan lampunya — animasi pembuka.
    frame = requestAnimationFrame(() => {
      frame = 0
      if (window.scrollY > DECOR_LIFT_AT) setState("hidden")
      else setState((prev) => (prev === "intro" ? "dropped" : prev))
    })
    introPlayed = true

    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", handleScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  return state
}

/**
 * Membungkus `<header>` supaya latarnya bisa menghilang di atas galeri produk.
 *
 * Hanya latar dan garis bawahnya yang dikendalikan di sini — isi headernya
 * tetap dirakit di Server Component supaya kategori dan tema tidak perlu pindah
 * ke klien.
 */
export function HeaderShell({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  const { isTransparent } = useTransparentHeader()
  const decorState = useDecorState()

  return (
    <header
      // Dibaca globals.css untuk menyembunyikan lampu Natal saat header
      // melayang di atas galeri produk.
      data-transparent={isTransparent}
      // Dibaca globals.css untuk menarik lampu Natal ke dalam header begitu
      // halaman digulung, dan menjatuhkannya lagi di puncak — lihat `DecorState`.
      data-decor={decorState}
      className={cn(
        "theme-chrome fixed top-0 z-50 w-full transition-colors duration-300 print:hidden",
        // Wujud melayang hanya berlaku di mobile; dari `md` ke atas header
        // selalu padat seperti sebelumnya.
        isTransparent
          ? "border-b border-transparent bg-transparent md:border-border md:bg-background/95 md:backdrop-blur md:supports-[backdrop-filter]:bg-background/60"
          : "border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60",
        className,
      )}
    >
      {children}
    </header>
  )
}

/**
 * Ganjalan setinggi header, yang mengempis saat header sedang melayang.
 *
 * Header ber-`fixed` dan tidak memakan ruang dokumen; ganjalan inilah yang
 * biasanya mendorong konten ke bawahnya. Di halaman produk mobile justru itu
 * yang tidak diinginkan — galerinya harus naik sampai menyentuh puncak layar —
 * jadi di sana tingginya dinolkan dan headernya melayang di atas foto.
 */
export function HeaderSpacer({
  className,
  children,
}: {
  className?: string
  children?: React.ReactNode
}) {
  const { isTransparent } = useTransparentHeader()

  return (
    <div
      data-transparent={isTransparent}
      className={cn("relative w-full", isTransparent ? "h-0 md:h-16" : "h-16", className)}
    >
      {children}
    </div>
  )
}
