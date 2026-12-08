"use client"

import * as React from "react"
import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"

/**
 * Bilah atas yang benar-benar menempel di panel admin — SENGAJA tidak memakai
 * `position: sticky`. Dipindah dari editor PC Prebuild (`BilahLengket`) pada
 * 8 Desember 2026 supaya form produk bisa memakainya juga.
 *
 * ## Kenapa `sticky` tidak bisa dipakai di panel admin
 *
 * `position: sticky` terikat pada **leluhur penggulir terdekat**, bukan pada
 * jendela. Di panel admin, `main` di `(panel)/layout.tsx` memakai
 * `overflow-auto` — jadi ia yang jadi leluhur penggulir. Tapi induknya
 * `min-h-dvh`, BUKAN `h-dvh`: tingginya ikut tumbuh mengikuti isi, jadi
 * `main` sendiri tidak pernah menggulir. Yang menggulir jendelanya.
 *
 * Akibatnya bilah `sticky` tidak pernah menempel — ia cuma ikut tergulir pergi,
 * karena wadah tempat ia seharusnya menempel memang tidak bergerak. Gejalanya
 * membingungkan justru karena CSS-nya terlihat benar.
 *
 * Memperbaikinya di `layout.tsx` (`min-h-dvh` → `h-dvh`) memang lebih
 * bersih, tapi itu mengubah cara SELURUH halaman admin menggulir — termasuk
 * halaman yang sudah terlanjur mengandalkan guliran jendela. Perbaikan itu
 * pantas dikerjakan tersendiri, bukan sebagai efek samping satu halaman.
 *
 * ## Yang dipakai sebagai gantinya
 *
 * Penampung tetap di aliran halaman sebagai pengukur. Begitu tepi atasnya
 * melewati puncak layar, bilahnya beralih ke `fixed` dengan `left`/`width` yang
 * DISALIN dari penampung — tanpa itu ia akan melebar menutupi sidebar, karena
 * `fixed` mengukur dari jendela, bukan dari kolom isi.
 *
 * Penampungnya lalu diberi tinggi tetap seukuran bilah. Tanpa itu halaman
 * tersentak ke atas sejauh tinggi bilah tepat saat ia beralih ke `fixed` —
 * dan sentakan itu memicu peralihan balik, jadi bilahnya berkedip.
 *
 * Menempel HANYA di `md` ke atas: di layar sempit tombol simpan halaman yang
 * memakainya tinggal di bilah bawah, tempat ibu jari, dan bilah atas yang
 * menempel justru menutupi navbar admin mobile.
 */
export function StickyTopBar({
  children,
  className,
  stuckClassName,
}: {
  children: React.ReactNode
  /** Kelas bilah, selalu dipakai. */
  className?: string
  /** Kelas tambahan hanya saat bilah sedang menempel di puncak layar. */
  stuckClassName?: string
}) {
  const penampung = useRef<HTMLDivElement>(null)
  const bilah = useRef<HTMLDivElement>(null)
  const [menempel, setMenempel] = useState(false)
  const [ukuran, setUkuran] = useState<{ left: number; width: number; height: number } | null>(null)

  useEffect(() => {
    const layarLebar = window.matchMedia("(min-width: 768px)")

    function periksa() {
      const wadah = penampung.current
      const isi = bilah.current
      if (!wadah || !isi) return

      if (!layarLebar.matches) {
        setMenempel((lama) => (lama ? false : lama))
        return
      }

      const r = wadah.getBoundingClientRect()
      const tinggi = isi.offsetHeight

      // Dibandingkan dulu, baru disetel. Tanpa ini setiap piksel guliran
      // memicu render ulang seluruh halaman pemakainya.
      setUkuran((lama) =>
        lama && lama.left === r.left && lama.width === r.width && lama.height === tinggi
          ? lama
          : { left: r.left, width: r.width, height: tinggi }
      )
      // Tanda kurungnya WAJIB: `lama === r.top <= 0` terurai jadi
      // `(lama === r.top) <= 0`, yang selalu bernilai true dan membuat bilahnya
      // tidak pernah beralih.
      const lewat = r.top <= 0
      setMenempel((lama) => (lama === lewat ? lama : lewat))
    }

    // Ditunda satu bingkai: memanggilnya langsung di badan efek berarti
    // setState serentak di dalam efek, yang memicu render berantai.
    const bingkai = requestAnimationFrame(periksa)

    // Guliran bisa datang dari jendela ATAU dari elemen ber-`overflow` di
    // dalamnya. `capture: true` menangkap keduanya, karena event `scroll`
    // dari elemen tidak menggelembung ke `window`.
    window.addEventListener("scroll", periksa, { passive: true, capture: true })
    window.addEventListener("resize", periksa)
    // Ambang `md` bisa terlampaui tanpa `resize` — memutar tablet, misalnya.
    layarLebar.addEventListener("change", periksa)

    // Menutup/membuka sidebar TIDAK menghasilkan `resize`: jendelanya tidak
    // berubah ukuran, yang berubah cuma lebar kolom isi. Yang diamati
    // penampungnya, karena ia ikut menyempit bersama sidebar — `ResizeObserver`
    // menyala tiap bingkai selama transisi sidebar, jadi bilahnya bergerak
    // mulus bersamanya.
    //
    // Bilahnya sendiri ikut diamati: isinya bisa bertambah tinggi SAAT sedang
    // menempel (mis. banner "kolom perlu diisi" di form produk), dan tinggi
    // penampung yang terkunci harus ikut menyesuaikan.
    const pengamat = new ResizeObserver(periksa)
    if (penampung.current) pengamat.observe(penampung.current)
    if (bilah.current) pengamat.observe(bilah.current)

    return () => {
      cancelAnimationFrame(bingkai)
      window.removeEventListener("scroll", periksa, { capture: true })
      window.removeEventListener("resize", periksa)
      layarLebar.removeEventListener("change", periksa)
      pengamat.disconnect()
    }
  }, [])

  return (
    <div
      ref={penampung}
      // Tinggi dikunci HANYA saat menempel — saat tidak, ia harus bebas
      // mengikuti tinggi bilah yang bisa berubah.
      style={menempel && ukuran ? { height: ukuran.height } : undefined}
    >
      <div
        ref={bilah}
        className={cn("z-40", menempel ? "fixed top-0" : "relative", className, menempel && stuckClassName)}
        style={menempel && ukuran ? { left: ukuran.left, width: ukuran.width } : undefined}
      >
        {children}
      </div>
    </div>
  )
}
