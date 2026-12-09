"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Image from "next/image"
import { ChevronLeft, ChevronRight } from "lucide-react"

import type { AboutSlide } from "@/lib/about/content"
import { cn } from "@/lib/utils"

const AUTOPLAY_MS = 5000

/**
 * Slideshow "Momen di HNS".
 *
 * Gulir horizontal dengan scroll-snap, bukan transform: di ponsel slide bisa
 * digeser jari tanpa pustaka tambahan, dan semua slide tetap ada di HTML.
 * Berganti otomatis tiap 5 detik, berhenti selamanya begitu pengunjung
 * menyentuh kontrolnya atau mengarahkan kursor/fokus ke dalamnya, dan tidak
 * pernah berjalan bila `prefers-reduced-motion` aktif.
 */
export function MomentsSlideshow({ slides }: { slides: AboutSlide[] }) {
  const track = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(0)
  const [autoplay, setAutoplay] = useState(true)

  const goTo = useCallback(
    (index: number) => {
      const el = track.current
      if (!el) return
      const target = (index + slides.length) % slides.length
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      el.scrollTo({ left: target * el.clientWidth, behavior: reduce ? "auto" : "smooth" })
      setCurrent(target)
    },
    [slides.length],
  )

  useEffect(() => {
    if (!autoplay || slides.length < 2) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const timer = window.setInterval(() => goTo(current + 1), AUTOPLAY_MS)
    return () => window.clearInterval(timer)
  }, [autoplay, current, goTo, slides.length])

  function handleScroll() {
    const el = track.current
    if (!el || el.clientWidth === 0) return
    const index = Math.round(el.scrollLeft / el.clientWidth)
    if (index !== current) setCurrent(index)
  }

  function stopAndGo(index: number) {
    setAutoplay(false)
    goTo(index)
  }

  return (
    <div
      className="mt-6"
      aria-roledescription="carousel"
      aria-label="Momen di HNS"
      onMouseEnter={() => setAutoplay(false)}
      onFocusCapture={() => setAutoplay(false)}
      onTouchStart={() => setAutoplay(false)}
    >
      <div
        ref={track}
        onScroll={handleScroll}
        className="flex snap-x snap-mandatory overflow-x-auto rounded-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((slide, i) => (
          <figure
            key={`${slide.imageUrl}-${i}`}
            aria-roledescription="slide"
            aria-label={`${i + 1} dari ${slides.length}`}
            className="relative m-0 aspect-4/5 w-full shrink-0 snap-start bg-muted sm:aspect-video"
          >
            <Image
              src={slide.imageUrl}
              alt={slide.title}
              fill
              sizes="(min-width: 1120px) 1088px, 100vw"
              className="object-cover"
              priority={i === 0}
            />
            <figcaption className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 to-transparent px-5 pt-12 pb-5 text-white sm:px-6">
              {slide.kind && (
                <span className="inline-block rounded bg-sale-red px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider">
                  {slide.kind}
                </span>
              )}
              <h3 className="mt-2 text-lg font-extrabold leading-tight sm:text-2xl">{slide.title}</h3>
              {slide.caption && <p className="mt-1 max-w-[60ch] text-sm text-white/80">{slide.caption}</p>}
            </figcaption>
          </figure>
        ))}
      </div>

      {slides.length > 1 && (
        <div className="mt-3.5 flex items-center justify-between gap-3">
          <div className="flex gap-1.5" role="group" aria-label="Pilih slide">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Slide ${i + 1}`}
                aria-current={i === current}
                onClick={() => stopAndGo(i)}
                className={cn(
                  "h-2 rounded-full transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sale-red",
                  i === current ? "w-6 bg-sale-red" : "w-2 bg-muted-foreground/30",
                )}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="mr-1 text-sm tabular-nums text-muted-foreground">
              {current + 1} / {slides.length}
            </span>
            <button
              type="button"
              aria-label="Slide sebelumnya"
              onClick={() => stopAndGo(current - 1)}
              className="grid size-11 place-items-center rounded-full border border-input bg-background hover:border-foreground"
            >
              <ChevronLeft className="size-4.5" />
            </button>
            <button
              type="button"
              aria-label="Slide berikutnya"
              onClick={() => stopAndGo(current + 1)}
              className="grid size-11 place-items-center rounded-full border border-input bg-background hover:border-foreground"
            >
              <ChevronRight className="size-4.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
