"use client"

import { useEffect, useRef } from "react"

/**
 * Lampu header yang TERSIBAK KURSOR, seperti tirai manik-manik.
 *
 * Bohlam di dekat kursor berayun menjauh ke kiri dan kanan, lalu kembali
 * menggantung dengan ayunan pegas begitu kursor pergi. Kursor yang melintas
 * cepat juga "menyenggol" bohlam searah gerakannya.
 *
 * MURAH, KARENA BANYAK GERBANG. Ini satu-satunya hiasan yang membaca kursor,
 * jadi biayanya dijaga ketat:
 *   - hanya dipasang di perangkat bermouse (`pointer: fine`) dan tidak
 *     dipasang sama sekali saat pengguna meminta `prefers-reduced-motion`;
 *   - setiap gerakan mouse di luar pita tipis di bawah header berakhir pada
 *     satu perbandingan angka — tidak ada perhitungan, tidak ada frame;
 *   - simulasi pegas berjalan lewat rAF HANYA selama kursor di pita itu atau
 *     masih ada bohlam yang berayun, lalu berhenti sendiri;
 *   - tidak ada state React: posisi bohlam ditulis langsung ke properti CSS
 *     `rotate` elemennya.
 * Semua berjalan di browser pengunjung; tidak ada yang dicatat atau dikirim.
 *
 * `rotate` (properti individual), BUKAN `transform`: `transform` bohlam sudah
 * dipakai globals.css untuk animasi tarik/jatuh saat halaman digulung. Kedua
 * properti itu digabungkan browser, jadi ayunan kursor dan tarik-gulir tidak
 * saling menimpa. Porosnya `transform-origin` di fitting bohlam (`lights.tsx`).
 *
 * Hanya bekerja selama lampu menggantung (`data-decor` = `rest`/`dropped` di
 * `HeaderShell`). Saat ditarik masuk karena halaman digulung, bohlam kembali
 * lurus dan pemantauan berhenti.
 */

/** Tinggi pita interaksi di bawah garis header, piksel. Lampu ±46px. */
const BAND_BELOW = 64
/** Jangkauan kursor ke kiri-kanan, piksel. */
const REACH = 64
/** Ayunan terbesar saat tersibak, derajat. */
const MAX_SWING = 36
/** Batas ayunan termasuk dorongan senggolan, derajat. */
const SWING_LIMIT = 55
/** Kekakuan & redaman pegas — makin kecil redamannya makin lama berayun. */
const STIFFNESS = 120
const DAMPING = 6
/** Seberapa kuat kecepatan kursor menyenggol bohlam. */
const BRUSH = 2.4

type BulbState = {
  /** Poros bohlam di layar (header `fixed`, jadi tidak berubah saat digulung). */
  x: number
  y: number
  /** Pendar dan kaca bohlam — berayun bersama. */
  els: SVGGElement[]
  angle: number
  velocity: number
}

export function ChristmasLightsCursor() {
  const anchorRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const header = anchorRef.current?.closest("header")
    if (!header) return
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    let bulbs: BulbState[] = []
    let headerBottom = 0

    const apply = (bulb: BulbState) => {
      const value = bulb.angle === 0 ? "" : `${bulb.angle.toFixed(2)}deg`
      for (const el of bulb.els) el.style.rotate = value
    }

    /**
     * Petakan poros tiap bohlam ke koordinat layar. Kanvas lampu digambar 1:1
     * (lebar SVG = lebar viewBox), jadi cukup ditambah posisi SVG-nya. Hanya
     * kanvas yang sedang tampil (ringkas di ponsel, lebar dari `sm`) yang
     * dipakai, dan bohlam di luar layar diabaikan.
     */
    const measure = () => {
      for (const bulb of bulbs) {
        bulb.angle = 0
        bulb.velocity = 0
        apply(bulb)
      }
      bulbs = []
      headerBottom = header.getBoundingClientRect().bottom

      const svg = Array.from(header.querySelectorAll<SVGSVGElement>(".xmas-lights svg")).find(
        (el) => el.getBoundingClientRect().width > 0,
      )
      if (!svg) return
      const rect = svg.getBoundingClientRect()

      const byIndex = new Map<string, BulbState>()
      for (const el of svg.querySelectorAll<SVGGElement>("g.xmas-bulb")) {
        const key = el.dataset.i ?? ""
        let bulb = byIndex.get(key)
        if (!bulb) {
          bulb = {
            x: rect.left + Number(el.dataset.x),
            y: rect.top + Number(el.dataset.y),
            els: [],
            angle: 0,
            velocity: 0,
          }
          byIndex.set(key, bulb)
        }
        bulb.els.push(el)
      }
      bulbs = Array.from(byIndex.values()).filter(
        (bulb) => bulb.x > -REACH && bulb.x < window.innerWidth + REACH,
      )
    }

    let cursorX = 0
    let cursorY = 0
    let cursorVx = 0
    let lastMoveX = 0
    let lastMoveTime = 0
    let inBand = false
    let frame = 0
    let lastFrameTime = 0

    const isHanging = () => {
      const state = header.dataset.decor
      return state === "rest" || state === "dropped"
    }

    const step = (time: number) => {
      const dt = lastFrameTime ? Math.min((time - lastFrameTime) / 1000, 1 / 30) : 1 / 60
      lastFrameTime = time
      const active = inBand && isHanging()
      let moving = false

      for (const bulb of bulbs) {
        let target = 0

        if (active) {
          const dx = bulb.x - cursorX
          const dy = cursorY - bulb.y
          // Bohlam menjuntai ±30px di bawah porosnya; kursor harus sejajar
          // dengannya, bukan sekadar sekolom.
          if (Math.abs(dx) < REACH && dy > -12 && dy < 44) {
            const nearness = 1 - Math.abs(dx) / REACH
            // Bohlam di KIRI kursor berayun ke kiri: sudut positif (searah
            // jarum jam) membawa ujung bawahnya ke kiri.
            target = (dx < 0 ? 1 : -1) * MAX_SWING * nearness * nearness
            // Senggolan: kursor ke kanan mendorong ujung bohlam ke kanan.
            bulb.velocity -= cursorVx * BRUSH * nearness * dt
          }
        }

        const acceleration = -STIFFNESS * (bulb.angle - target) - DAMPING * bulb.velocity
        bulb.velocity += acceleration * dt
        bulb.angle = Math.max(-SWING_LIMIT, Math.min(SWING_LIMIT, bulb.angle + bulb.velocity * dt))

        if (target === 0 && Math.abs(bulb.angle) < 0.05 && Math.abs(bulb.velocity) < 0.5) {
          if (bulb.angle !== 0) {
            bulb.angle = 0
            bulb.velocity = 0
            apply(bulb)
          }
          continue
        }

        moving = true
        apply(bulb)
      }

      // Kecepatan kursor memudar sendiri saat mouse berhenti.
      cursorVx *= 0.8

      if (moving || active) {
        frame = requestAnimationFrame(step)
      } else {
        frame = 0
        lastFrameTime = 0
      }
    }

    const wake = () => {
      if (!frame) frame = requestAnimationFrame(step)
    }

    const handleMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return

      const wasInBand = inBand
      inBand = event.clientY > headerBottom - 8 && event.clientY < headerBottom + BAND_BELOW
      // Di luar pita — dan sebelumnya pun di luar — tidak ada yang perlu
      // dikerjakan. Inilah jalur yang dilalui hampir semua gerakan mouse.
      if (!inBand && !wasInBand) {
        lastMoveTime = 0
        return
      }

      if (lastMoveTime) {
        const elapsed = Math.max(event.timeStamp - lastMoveTime, 1)
        const velocity = ((event.clientX - lastMoveX) / elapsed) * 1000
        cursorVx = cursorVx * 0.5 + velocity * 0.5
      }
      lastMoveX = event.clientX
      lastMoveTime = event.timeStamp
      cursorX = event.clientX
      cursorY = event.clientY
      wake()
    }

    const handleLeave = () => {
      inBand = false
      lastMoveTime = 0
      wake()
    }

    measure()
    window.addEventListener("pointermove", handleMove, { passive: true })
    document.documentElement.addEventListener("pointerleave", handleLeave)
    window.addEventListener("resize", measure)

    return () => {
      window.removeEventListener("pointermove", handleMove)
      document.documentElement.removeEventListener("pointerleave", handleLeave)
      window.removeEventListener("resize", measure)
      if (frame) cancelAnimationFrame(frame)
      for (const bulb of bulbs) {
        bulb.angle = 0
        apply(bulb)
      }
    }
  }, [])

  return <span ref={anchorRef} hidden />
}
