"use client"

import { useEffect, useRef } from "react"

/**
 * Jalankan `callback` saat pengunjung KEMBALI ke tab ini — dari WhatsApp, tab
 * lain, atau aplikasi lain — paling sering sekali per `minIntervalMs`.
 *
 * Dipakai untuk membaca ulang harga keranjang dan rakitan PC: tab yang
 * dibiarkan terbuka berjam-jam tidak boleh terus menampilkan harga pagi hari
 * setelah staff mengubahnya siang hari.
 *
 * SENGAJA bukan polling berkala. Hostinger membatasi koneksi database per jam,
 * dan polling tiap beberapa detik dari setiap tab yang terbuka akan
 * menghabiskannya untuk tab yang bahkan tidak sedang dilihat siapa pun.
 * Kembali ke tab adalah saat satu-satunya angka itu benar-benar akan dibaca.
 *
 * Jeda minimum dihitung sejak hook terpasang, jadi membuka halaman lalu
 * langsung berpindah tab dan kembali tidak memicu pembacaan kedua — pembacaan
 * pertama saat halaman dibuka sudah dilakukan pemanggil.
 */
export function useOnTabReturn(callback: () => void, minIntervalMs = 60_000): void {
  const terakhir = useRef<number | null>(null)
  const callbackRef = useRef(callback)

  useEffect(() => {
    callbackRef.current = callback
  }, [callback])

  useEffect(() => {
    terakhir.current = Date.now()

    function onVisibilityChange() {
      if (document.visibilityState !== "visible") return
      const sekarang = Date.now()
      if (terakhir.current !== null && sekarang - terakhir.current < minIntervalMs) return
      terakhir.current = sekarang
      callbackRef.current()
    }

    document.addEventListener("visibilitychange", onVisibilityChange)
    return () => document.removeEventListener("visibilitychange", onVisibilityChange)
  }, [minIntervalMs])
}
