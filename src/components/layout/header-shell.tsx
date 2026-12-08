"use client"

import { useEffect, useState } from "react"

import { useTransparentHeader } from "./transparent-header-provider"
import { cn } from "@/lib/utils"

/**
 * Ambang gulungan sebelum hiasan yang menggantung di bawah header (lampu
 * Natal) ditarik naik, dalam piksel.
 *
 * Lampu menjuntai ±40px di bawah garis header — tepat di tempat bilah sticky
 * `top-16` (tab beranda, kategori promo, deck PC Prebuild, tab halaman produk)
 * menempel. Selama halaman masih di puncak, bilah itu belum menempel dan lampu
 * aman; begitu digulung, lampu harus menyingkir supaya tidak menimpanya.
 */
const DECOR_RETRACT_THRESHOLD = 60

/**
 * `true` setelah halaman tergulung melewati `DECOR_RETRACT_THRESHOLD`.
 *
 * Dibaca lewat rAF (paling banyak sekali per frame) — pola yang sama dengan
 * `TransparentHeaderProvider`. State hanya berubah saat ambang terlewati,
 * jadi menggulir di satu sisi ambang tidak memicu render ulang.
 */
function useScrolledPast(threshold: number) {
  const [isScrolled, setIsScrolled] = useState(false)

  useEffect(() => {
    let frame = 0

    const readScroll = () => {
      frame = 0
      setIsScrolled(window.scrollY > threshold)
    }

    const handleScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(readScroll)
    }

    // Halaman yang dimuat sudah tergulung (tombol Back, tautan ber-anchor)
    // langsung mendapat keadaan yang benar.
    readScroll()

    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", handleScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [threshold])

  return isScrolled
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
  const isScrolled = useScrolledPast(DECOR_RETRACT_THRESHOLD)

  return (
    <header
      // Dibaca globals.css untuk menyembunyikan lampu Natal saat header
      // melayang di atas galeri produk.
      data-transparent={isTransparent}
      // Dibaca globals.css untuk menarik lampu Natal ke balik header begitu
      // halaman digulung — lihat `DECOR_RETRACT_THRESHOLD`.
      data-scrolled={isScrolled}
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
