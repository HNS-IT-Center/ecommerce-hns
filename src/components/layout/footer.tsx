import Link from "next/link"
import Image from "next/image"
import { buildWhatsAppUrl } from "@/lib/api/whatsapp"
import {
  COMPANY_ADDRESS_LINES,
  COMPANY_LEGAL_NAME,
  CS_EMAIL,
  FOOTER_WHATSAPP_NUMBER,
  SOCIAL_LINKS,
} from "@/lib/constants/contact"
import { InstagramIcon, TiktokIcon } from "@/components/icons/social-icons"
import { FooterPaymentMethods } from "./footer-payment-methods"
import { FooterStores } from "./footer-stores"
import { getFooterStores } from "@/lib/api/stores"
import { getFooterMode } from "@/lib/api/footer-mode"
import WhatsappIcon from "@/components/icons/whatsapp-icon"
import { env } from "@/config/env"
import { getThemeSettings } from "@/lib/theme/settings"
import { ChristmasLights } from "@/components/theme/christmas/lights"
import { ChristmasFooterSnow } from "@/components/theme/christmas/snow"
import { ChristmasPauseOffscreen } from "@/components/theme/christmas/pause-offscreen"
import { cn } from "@/lib/utils"
import { InstallAppButton } from "@/features/pwa/components/install-app-button"

export async function Footer() {
  // Dua versi bagian bawah footer, dipilih staff di /admin/toko — lihat
  // `lib/api/footer-mode.ts`. Daftar cabang hanya dibaca kalau memang tampil.
  const [theme, footerMode] = await Promise.all([getThemeSettings(), getFooterMode()])
  const stores = footerMode === "cabang" ? await getFooterStores() : []
  const isChristmas = theme.activeChromeThemeId === "christmas"

  // Mode `cabang` = footer persis seperti sebelum verifikasi (ae80d55): nomor CS
  // dari env. Nomor khusus `FOOTER_WHATSAPP_NUMBER` hanya untuk mode `identitas`.
  const waNumber =
    footerMode === "cabang" ? env.NEXT_PUBLIC_WHATSAPP_CS_NUMBER : FOOTER_WHATSAPP_NUMBER
  const waUrl = buildWhatsAppUrl(waNumber, "Halo HNS IT Center, saya ingin bertanya.")

  // Ditulis "+62…" apa adanya, sesuai format yang diminta untuk blok kontak.
  const nomorTelepon = `+${FOOTER_WHATSAPP_NUMBER}`

  // Navy diambil dari `--primary-800` (#0d2959) — nada yang sama dengan
  // sidebar admin, jadi panel staff dan situs pelanggan sewarna.
  //
  // Ditulis sebagai `var(--footer-bg, …)` dengan fallback, BUKAN warna mati.
  // Footer ini ber-scope `theme-chrome`, titik cantol Theme Editor; kalau
  // navy-nya di-hardcode, tema musiman (mis. Natal) berhenti bisa mengubah
  // footer dan situs jadi tampak setengah bertema — header dan dock ikut
  // berubah, footer tidak. Fallback-nya yang menyalakan navy selama tidak ada
  // tema aktif.
  return (
    <footer
      className="theme-chrome relative border-t border-white/15 bg-[var(--footer-bg,#0d2959)] text-[var(--footer-fg,#ffffff)] print:hidden"
    >
      {/* Tema Natal: untaian lampu di tepi atas, salju putih yang turun di
          belakang isi footer, dan barisan cemara bersalju di dasarnya. */}
      {isChristmas && (
        <ChristmasLights placement="footer" idPrefix="ftr" className="top-0 z-20 -mt-[3px]" />
      )}
      {isChristmas && (
        <>
          <ChristmasFooterSnow />
          {/* Menjeda salju & kedip lampu di atas selama footer di luar layar. */}
          <ChristmasPauseOffscreen />
        </>
      )}
      {/* `relative z-10` menaikkan isi footer ke atas lapisan pola di
          belakangnya — tanpa ini teksnya tetap terbaca, tapi berada di lapisan
          yang sama dan urutannya bergantung pada urutan DOM saja. */}
      <div
        className={cn(
          "container relative z-10 mx-auto px-4 md:px-6 py-12 md:py-16",
          // Ruang untuk barisan cemara, supaya baris hak cipta tidak duduk di
          // atas pohon.
          isChristmas && "pb-24 md:pb-24",
        )}
      >
        <div className="grid gap-8 md:grid-cols-4 lg:gap-12">
          
          {/* Col 1 */}
          <div className="space-y-4">
            <Link href="/" className="flex items-center shrink-0">
              {/* Logo dijadikan putih penuh KHUSUS di footer.
                  Logo aslinya merah + biru tua. Merahnya masih terbaca di atas
                  navy, tapi teks birunya ("#1 IT CENTER BATAM" dan baris
                  layanan) hampir sewarna dengan latarnya dan praktis hilang.

                  `brightness(0)` menjadikan semua piksel hitam, `invert(1)`
                  membalikkannya jadi putih — alpha PNG tidak ikut terpengaruh,
                  jadi bentuk logonya tetap utuh tanpa kotak latar.

                  Konsekuensi yang disengaja: merah HNS ikut menjadi putih.
                  Filter CSS berlaku ke seluruh piksel, tidak bisa memilih satu
                  warna saja, jadi pilihannya memang antara logo satu warna yang
                  terbaca penuh atau logo dua warna yang separuhnya hilang.
                  Kalau suatu saat ingin merahnya kembali, jalannya bukan filter
                  di sini melainkan file logo versi terang (teks putih, merah
                  tetap merah) — taruh sebagai aset terpisah dan hapus kelas
                  `brightness-0 invert` ini. */}
              <Image
                src="/images/Logo HNS IT Center.png"
                alt="HNS IT Center Logo"
                width={160}
                height={49}
                className="h-10 w-auto object-contain brightness-0 invert"
              />
            </Link>
            {/* `text-white/70` menggantikan `text-muted-foreground`. Token itu
                bernilai #141414 (nyaris hitam) — dirancang untuk latar terang,
                dan di atas navy kontrasnya jatuh ke ~1.5:1, praktis tak
                terbaca. Putih 70% mencapai ~8:1, lolos WCAG AA dengan lega. */}
            <p className="text-sm text-white/70 leading-relaxed">
              Pusat IT & Gaming terpercaya di Batam. Harga terbaik, garansi resmi, teknisi berpengalaman.
            </p>
            {/*
              Dulu tiga tautan teks — Instagram, Facebook, Twitter — dan
              ketiganya `href="#"`. Yang diklik tidak menuju ke mana pun, dan dua
              di antaranya menyebut kanal yang memang tidak dipakai HNS.

              Sekarang kanal yang benar-benar ada: Instagram, TikTok, WhatsApp.
              `aria-label` mengisi nama kanalnya karena isinya kini lambang, dan
              `title` menampilkannya saat disorot — tanpa keduanya tombol ini
              tak punya nama bagi pembaca layar maupun bagi yang ragu ikonnya apa.

              `target="_blank"` selalu berpasangan dengan `rel="noreferrer"`
              (`noopener` sudah tersirat di peramban modern, ditulis untuk yang
              lama): tanpa itu halaman tujuan bisa menyentuh `window.opener`.
            */}
            <div className="flex gap-3">
              {[
                { nama: "Instagram", href: SOCIAL_LINKS.instagram, Ikon: InstagramIcon },
                { nama: "TikTok", href: SOCIAL_LINKS.tiktok, Ikon: TiktokIcon },
              ].map(({ nama, href, Ikon }) => (
                <a
                  key={nama}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={nama}
                  title={nama}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 text-white/70 transition-colors hover:border-white/40 hover:text-white"
                >
                  <Ikon size={18} />
                </a>
              ))}
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="WhatsApp"
                title="WhatsApp"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 text-white/70 transition-colors hover:border-white/40 hover:text-white"
              >
                {/* Nomornya dari env lewat `waUrl` yang sudah dirakit di atas —
                    tidak disalin ulang, supaya pergantian nomor cukup di satu
                    tempat. */}
                <WhatsappIcon size={18} strokeWidth={2} />
              </a>
            </div>
          </div>

          {/* Col 2 */}
          <div className="space-y-4">
            <h4 className="text-sm font-bold uppercase tracking-wider">Perusahaan</h4>
            <ul className="space-y-2 text-sm text-white/70">
              <li><Link href="/about" className="hover:text-white hover:underline">Tentang Kami</Link></li>
              <li><Link href="/stores" className="hover:text-white hover:underline">Toko Fisik</Link></li>
              <li><Link href="/contact" className="hover:text-white hover:underline">Kontak Kami</Link></li>
              {/* Tautan "Blog" dibuang sementara — halamannya dinonaktifkan
                  karena WordPress sumbernya tidak terjangkau. Lihat
                  src/app/blog/_nonaktif/README.md. Kembalikan baris ini saat
                  blog dihidupkan lagi. */}
            </ul>
          </div>

          {/* Col 3 */}
          <div className="space-y-4">
            <h4 className="text-sm font-bold uppercase tracking-wider">Bantuan</h4>
            <ul className="space-y-2 text-sm text-white/70">
              <li><Link href="/support" className="hover:text-white hover:underline">Pusat Bantuan & Klaim Garansi</Link></li>
              <li><Link href="/faq" className="hover:text-white hover:underline">FAQ</Link></li>
              {/* Footer dirender di setiap halaman, jadi tautan ini sekaligus
                  jalan masuk crawler ke /tools. Sebelumnya halaman itu tidak
                  ditaut dari mana pun — dan halaman tanpa tautan masuk praktis
                  tidak pernah ditelusuri mesin pencari. */}
              <li><Link href="/tools" className="hover:text-white hover:underline">Tes Keyboard, Mouse & Gamepad</Link></li>
              {/* Empat kebijakan dulu berdiri sendiri-sendiri di sini dan memakan
                  separuh kolom. Sekarang satu tautan ke halaman induknya — alamat
                  yang sebelumnya justru 404, padahal keempat anaknya ditaut dari
                  setiap halaman situs. */}
              <li><Link href="/kebijakan" className="hover:text-white hover:underline">Kebijakan Pembelian</Link></li>
              {/* Renders nothing when the browser cannot install the site or
                  it is already installed — see docs/14-pwa.md. */}
              <li><InstallAppButton variant="footer" /></li>
            </ul>
          </div>

          {/* Col 4 */}
          <div className="space-y-4">
            <h4 className="text-sm font-bold uppercase tracking-wider">Metode Pembayaran</h4>
            {/* Dulu `bg-background` (putih). Di atas navy kotak putih itu
                menyala dan menarik mata lebih kuat daripada tautan di
                sebelahnya, padahal ia cuma keterangan. Putih transparan
                membuatnya terbaca sebagai permukaan yang sedikit terangkat
                dari footer, bukan tempelan. */}
            {/* Dirakit dari BANK_ACCOUNTS, bukan ditulis tangan. Daftar ini
                pernah memuat BNI dan QRIS padahal HNS tidak menerima keduanya
                — dan itu bertahan justru karena ia salinan terpisah dari
                rekening yang sebenarnya. Sekarang footer dan halaman checkout
                membaca sumber yang sama, jadi keduanya tidak bisa lagi
                berbeda.

                Komponen klien tersendiri supaya `Footer` tetap server
                component — lihat catatan di berkasnya. */}
            <FooterPaymentMethods />

            {/* Mode `identitas` tidak menampilkan blok ini: nomor dan email
                yang sama sudah ada di blok Alamat / No Telepon / Email di
                bawah, dan dua-duanya tampil berarti muncul dua kali. */}
            {footerMode === "cabang" && (
              <>
                <h4 className="text-sm font-bold uppercase tracking-wider pt-4">Kontak</h4>
                <ul className="space-y-1 text-sm text-white/70">
                  <li>
                    <a href={waUrl} target="_blank" rel="noopener noreferrer" className="hover:text-white hover:underline">
                      WA: {env.NEXT_PUBLIC_WHATSAPP_CS_NUMBER}
                    </a>
                  </li>
                  <li>
                    <a href={`mailto:${CS_EMAIL}`} className="hover:text-white hover:underline">
                      {CS_EMAIL}
                    </a>
                  </li>
                </ul>
              </>
            )}
          </div>

        </div>

        {footerMode === "cabang" ? (
          // Alamat dari tabel `stores` (dikelola di /admin/toko), bukan ditulis
          // di sini — supaya footer, /stores, dan /contact tidak bisa berbeda.
          // Baris selebar footer karena alamatnya terlalu panjang untuk kolom grid.
          <FooterStores stores={stores} />
        ) : (
        /* Blok identitas usaha, PERSIS dalam format yang diminta untuk
           verifikasi (22 Oktober 2026): label "Alamat :", "No Telepon :",
           "Email :" dan alamat empat baris — lihat `COMPANY_ADDRESS_LINES`.
           Baris selebar footer supaya tiap baris alamat tidak terpotong di
           layar lebar. */
        <div className="mt-4 border-t border-white/15 pt-8 text-sm">
          <p className="font-semibold text-white">{COMPANY_LEGAL_NAME}</p>
          <dl className="mt-4 space-y-4">
            <div>
              <dt className="font-semibold text-white">Alamat :</dt>
              <dd className="mt-1 leading-relaxed text-white/70">
                {COMPANY_ADDRESS_LINES.map((baris) => (
                  <span key={baris} className="block">
                    {baris}
                  </span>
                ))}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-white">No Telepon :</dt>
              <dd className="mt-1 text-white/70">
                <a href={`tel:${nomorTelepon}`} className="hover:text-white hover:underline">
                  {nomorTelepon}
                </a>
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-white">Email :</dt>
              <dd className="mt-1 text-white/70">
                <a href={`mailto:${CS_EMAIL}`} className="hover:text-white hover:underline">
                  {CS_EMAIL}
                </a>
              </dd>
            </div>
          </dl>
        </div>
        )}

        <div className="mt-4 border-t border-white/15 pt-8 flex flex-col md:flex-row justify-between items-center gap-4 text-xs text-white/60">
          <p>
            © 2026 HNS IT Center
            {footerMode === "identitas" && <> — {COMPANY_LEGAL_NAME}</>}. All rights reserved.
          </p>
          {isChristmas ? (
            <p className="font-semibold text-[#f6d488]">Selamat Natal &amp; Tahun Baru</p>
          ) : (
            <p>Batam - Kepulauan Riau - Indonesia</p>
          )}
        </div>
      </div>
    </footer>
  )
}
