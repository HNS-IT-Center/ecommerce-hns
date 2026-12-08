import { hashString } from "./random"

/** Jumlah variasi tumpukan salju — kartu bersebelahan jarang mendapat bentuk sama. */
export const SNOW_CAP_VARIANTS = 5

/**
 * Bingkai Natal kartu produk: tumpukan salju di tepi atas + setangkai holly.
 *
 * GERBANGNYA DUA LAPIS, keduanya tanpa logika tema di React:
 *   1. `opacity: var(--card-decor, 0)` di globals.css — `--card-decor` hanya
 *      diset tema KARTU Natal di dalam scope `.theme-card`.
 *   2. `<use>` menunjuk simbol di `ChristmasSprites`, yang hanya dirender saat
 *      tema Natal aktif. Tanpa simbolnya, `<use>` tidak menggambar apa pun.
 * Kartu ini dipakai di belasan tempat; mengoper prop tema ke semuanya berarti
 * belasan jalur yang bisa lupa diperbarui.
 *
 * TIDAK MENUTUPI FOTO ATAU HARGA. Saljunya hanya menjuntai ±12px ke dalam tepi
 * atas kartu (di atas latar putih kotak foto), dan holly duduk di pojok kanan
 * atas. Di ponsel holly digeser ke kiri tombol Quickview yang menempati pojok
 * kanan atas kartu.
 *
 * `z-[35]`: di atas foto dan tautan kartu, di bawah badge dan tombol Quickview
 * (`z-[40]`). `pointer-events-none` supaya kliknya tetap jatuh ke kartu.
 */
export function ChristmasCardFrame({ seed }: { seed: string }) {
  const variant = hashString(seed) % SNOW_CAP_VARIANTS

  return (
    <span aria-hidden="true" className="xmas-card-frame pointer-events-none absolute inset-x-0 top-0 z-[35] block select-none">
      <svg className="absolute -left-1 -top-[9px] h-[26px] w-[calc(100%+8px)] overflow-visible" focusable="false">
        <use href={`#xmas-cap-${variant}`} />
      </svg>
      <svg
        viewBox="0 0 46 34"
        className="absolute -top-[13px] right-11 h-[28px] w-[38px] overflow-visible md:-top-[15px] md:right-1 md:h-[32px] md:w-[44px]"
        focusable="false"
      >
        <use href="#xmas-holly" />
      </svg>
    </span>
  )
}
