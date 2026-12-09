import { cn } from "@/lib/utils"

/**
 * Latar doodle perangkat gaming (gamepad, headset, WASD, joystick, …) untuk
 * beberapa section halaman Tentang Kami — sengaja tidak semua, supaya tetap
 * terasa sebagai aksen dan bukan wallpaper.
 *
 * Hanya ikon gambar sendiri (`public/images/about/doodle-gaming.svg`), tanpa
 * logo game: logo milik penerbitnya, dan memajangnya di halaman profil
 * perusahaan terbaca seperti kemitraan resmi yang tidak ada.
 *
 * Induknya wajib `relative isolate`.
 */
export function DoodleBackdrop({
  tone = "light",
  fade = "none",
}: {
  tone?: "light" | "dark"
  /** `right`: pekat di kanan, memudar ke kiri (di ponsel: memudar ke atas). */
  fade?: "none" | "right"
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 bg-[url(/images/about/doodle-gaming.svg)] bg-size-[420px_420px] bg-repeat",
        tone === "dark" ? "opacity-[0.09] invert" : "opacity-[0.07]",
        fade === "right" &&
          "mask-[linear-gradient(to_bottom,transparent,#000_60%)] lg:mask-[linear-gradient(to_left,#000_0,#000_25%,transparent_75%)]",
      )}
    />
  )
}
