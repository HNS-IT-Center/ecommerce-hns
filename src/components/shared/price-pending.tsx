import { cn } from "@/lib/utils"

/**
 * Tempat angka rupiah selagi harganya belum datang dari server.
 *
 * Sejak keranjang dan rakitan PC tidak lagi menyimpan harga (7 Desember 2026),
 * ada jeda singkat sebelum angka pertama tampil. Jeda itu digambar sebagai
 * placeholder — BUKAN diisi angka lain. Angka pengganti apa pun (harga lama,
 * total sebagian, nol) terlihat sah dan justru itu masalahnya.
 *
 * `<span>`, bukan `Skeleton` (`<div>`), supaya bisa duduk di dalam baris teks
 * seperti "2 x Rp …" tanpa memecah tata letaknya.
 */
export function PricePending({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Memuat harga"
      className={cn(
        "inline-block h-[1em] w-20 animate-pulse rounded bg-muted align-[-0.125em]",
        className,
      )}
    />
  )
}
