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
 * - `rest`    — di puncak sejak halaman dimuat; diam, tanpa animasi masuk.
 * - `hidden`  — halaman dimuat sudah tergulung (tombol Back, tautan anchor);
 *               langsung tersembunyi, tanpa animasi tarik.
 * - `lifted`  — baru digulung turun; animasi tarik masuk ke header.
 * - `dropped` — kembali ke puncak; animasi jatuh dan berayun.
 * `rest` dan `hidden` sengaja dipisah dari `dropped` dan `lifted` supaya
 * animasinya hanya berjalan sebagai jawaban atas gulungan, bukan setiap kali
 * halaman dibuka.
 */
type DecorState = "rest" | "hidden" | "lifted" | "dropped"

/**
 * Dibaca lewat rAF (paling banyak sekali per frame) — pola yang sama dengan
 * `TransparentHeaderProvider`. State hanya berubah saat ambang terlewati,
 * jadi menggulir di satu sisi ambang tidak memicu render ulang.
 */
function useDecorState(): DecorState {
  const [state, setState] = useState<DecorState>("rest")

  useEffect(() => {
    let frame = 0

    const readScroll = () => {
      frame = 0
      const y = window.scrollY
      setState((prev) => {
        const isUp = prev === "lifted" || prev === "hidden"
        if (!isUp && y > DECOR_LIFT_AT) return "lifted"
        if (isUp && y < DECOR_DROP_AT) return "dropped"
        return prev
      })
    }

    const handleScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(readScroll)
    }

    // Halaman yang dimuat sudah tergulung langsung tersembunyi, tanpa animasi.
    // Lewat rAF, bukan setState langsung di badan effect.
    frame = requestAnimationFrame(() => {
      frame = 0
      if (window.scrollY > DECOR_LIFT_AT) setState("hidden")
    })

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
export function HeaderSpacer({ children }: { children?: React.ReactNode }) {
  const { isTransparent } = useTransparentHeader()

  return (
    <div
      data-transparent={isTransparent}
      className={cn("relative w-full", isTransparent ? "h-0 md:h-16" : "h-16")}
    >
      {children}
    </div>
  )
}
