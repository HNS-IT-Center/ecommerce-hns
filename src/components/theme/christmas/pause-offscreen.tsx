"use client"

import { useEffect, useRef } from "react"

/**
 * Menjeda animasi Natal di dalam induknya selama induk itu di luar layar.
 *
 * Dipasang di footer. Salju footer dan kedip lampunya adalah animasi CSS tanpa
 * akhir, dan browser terus menghitungnya walau footer jauh di bawah layar —
 * di /build-pc footer hampir tidak pernah terlihat, tapi 27 keping saljunya
 * tetap jatuh. Di HP lemah kerja sia-sia itu ikut membuat tema terasa berat.
 *
 * Caranya hanya satu atribut: `data-xmas-paused` di induk, yang dibaca
 * globals.css untuk menyetel `animation-play-state: paused`. Animasinya
 * dijeda, bukan dilepas, jadi saat footer kembali terlihat salju melanjutkan
 * dari posisinya, tidak melompat ke awal.
 *
 * `rootMargin` 200px: animasi sudah jalan lagi sedikit sebelum footer masuk
 * layar, jadi pengunjung tidak pernah melihat salju yang membeku.
 */
export function ChristmasPauseOffscreen() {
  const anchorRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const target = anchorRef.current?.parentElement
    if (!target || typeof IntersectionObserver === "undefined") return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) delete target.dataset.xmasPaused
        else target.dataset.xmasPaused = ""
      },
      { rootMargin: "200px 0px" },
    )
    observer.observe(target)

    return () => {
      observer.disconnect()
      delete target.dataset.xmasPaused
    }
  }, [])

  return <span ref={anchorRef} hidden />
}
