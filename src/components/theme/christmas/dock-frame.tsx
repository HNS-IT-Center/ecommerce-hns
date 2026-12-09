/**
 * Tumpukan salju di tepi atas dock bawah (ponsel), plus setangkai holly.
 *
 * Bentuknya dipinjam dari bingkai kartu produk (`#xmas-cap-*` dan
 * `#xmas-holly` di `ChristmasSprites`), jadi dock dan kartu terlihat satu
 * keluarga tanpa gambar baru.
 *
 * SATU POTONG, DIREGANGKAN. Simbol salju dirancang ±270px dan di dock
 * diregangkan ±1,4–1,6× — sebanding dengan kartu ponsel yang justru
 * memampatkannya ±0,6×, jadi bentuknya masih terbaca sama. Dua potong
 * berdampingan sempat dicoba: ujung garis tepi potongan kedua tampak sebagai
 * sambungan di tengah dock.
 *
 * AMAN DIPASANG DI DOCK walau dock dirender root layout (yang tidak dirender
 * ulang saat berpindah halaman): komponen ini tidak membawa logika tema sama
 * sekali. Gerbangnya `opacity: var(--chrome-decor, 0)` di globals.css, dan
 * `<use>` menunjuk simbol yang hanya ada saat tema Natal aktif. Keduanya
 * dikirim `Header` di setiap halaman, jadi mematikan tema ikut menghapus
 * hiasan ini pada perpindahan halaman berikutnya.
 *
 * `pointer-events-none`: ketukan tetap jatuh ke tombol dock di bawahnya.
 */
export function ChristmasDockFrame() {
  return (
    <span aria-hidden="true" className="xmas-dock-frame pointer-events-none absolute inset-x-0 top-0 block select-none">
      <svg className="absolute -left-1 -top-[10px] h-[24px] w-[calc(100%+8px)] overflow-visible" focusable="false">
        <use href="#xmas-cap-1" />
      </svg>
      <svg viewBox="0 0 46 34" className="absolute -top-[16px] left-1.5 h-[28px] w-[38px] overflow-visible" focusable="false">
        <use href="#xmas-holly" />
      </svg>
    </span>
  )
}
