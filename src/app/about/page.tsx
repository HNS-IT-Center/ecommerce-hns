import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { ShieldCheck, Landmark, FileText, Tag } from "lucide-react"

import { Header } from "@/components/layout/header"
import { Footer } from "@/components/layout/footer"
import { JsonLd } from "@/components/seo/json-ld"
import { env } from "@/config/env"
import { AboutReviews, type AboutReviewStore } from "@/features/about/components/about-reviews"
import { AboutStores, type AboutStoreCard } from "@/features/about/components/about-stores"
import { DoodleBackdrop } from "@/features/about/components/doodle-backdrop"
import { MomentsSlideshow } from "@/features/about/components/moments-slideshow"
import { getDirectionsUrl, getWhatsAppUrl } from "@/features/stores/lib/maps"
import type { AboutStoreReviews } from "@/lib/about/content"
import { getAboutContent } from "@/lib/api/about-page"
import { getActiveStores } from "@/lib/api/stores"
import { buildWhatsAppUrl } from "@/lib/api/whatsapp"
import {
  BANK_ACCOUNTS,
  BANK_ACCOUNT_HOLDER,
  COMPANY_ADDRESS_LINES,
  COMPANY_LEGAL_NAME,
  CS_EMAIL,
  SOCIAL_LINKS,
} from "@/lib/constants/contact"
import { buildAboutPageJsonLd } from "@/lib/seo/structured-data"
import { cn } from "@/lib/utils"

/**
 * Deskripsi lama ("pusat IT terbesar dan terpercaya di Batam") adalah klaim
 * yang tidak bisa dibuktikan siapa pun — diganti keterangan faktual.
 */
const PAGE_DESCRIPTION =
  "Profil HNS IT Center, toko komputer di Batam yang dikelola PT. Sentral Berkat Teknologi dan berfokus pada PC gaming."

export const metadata: Metadata = {
  title: "Tentang Kami",
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/about" },
}

const aboutPageJsonLd = buildAboutPageJsonLd({
  siteUrl: env.NEXT_PUBLIC_SITE_URL,
  path: "/about",
  name: "Tentang HNS IT Center",
  description: PAGE_DESCRIPTION,
})

/**
 * Isi halaman dibaca dari `settings` (cache bertag, dibuang saat staff
 * menyimpan) dan alamat cabang dari `stores`. `revalidate` di sini hanya
 * jaring pengaman; perubahan dari panel tayang lewat `updateTag`.
 */
export const revalidate = 3600

const ICONS = [Tag, FileText, Landmark, ShieldCheck]

function hasReviewData(r: AboutStoreReviews | undefined): r is AboutStoreReviews {
  return Boolean(r && (r.rating !== null || r.items.length > 0))
}

/** "@nama" dari URL profil, supaya nama akun tidak disalin terpisah dari `SOCIAL_LINKS`. */
function socialHandle(url: string): string {
  const last = new URL(url).pathname.split("/").filter(Boolean).pop() ?? ""
  return last.startsWith("@") ? last : `@${last}`
}

function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <>
      <h2 className="text-2xl font-extrabold leading-tight tracking-tight md:text-3xl">{title}</h2>
      {subtitle && <p className="mt-2 text-[15px] text-muted-foreground">{subtitle}</p>}
    </>
  )
}

export default async function AboutPage() {
  const [content, stores] = await Promise.all([getAboutContent(), getActiveStores()])
  const { intro, story, services, principles, visionMission, moments, reviews } = content

  const everyDay =
    stores.length > 0 && stores.every((s) => s.hours.length === 7 && s.hours.every((h) => !h.isClosed))

  const storeCards: AboutStoreCard[] = stores.map((s) => {
    const directionsUrl = getDirectionsUrl(s)
    return {
      id: s.id,
      name: s.name,
      address: s.address,
      phone: s.phone,
      hours: s.hours,
      directionsUrl,
      whatsappUrl: getWhatsAppUrl(s),
      map:
        s.latitude !== null && s.longitude !== null
          ? {
              id: s.id,
              name: s.name,
              latitude: s.latitude,
              longitude: s.longitude,
              hours: s.hours,
              imageUrl: s.imageUrl,
              directionsUrl,
            }
          : null,
    }
  })

  const reviewStores: AboutReviewStore[] = reviews.visible
    ? stores.flatMap((s) => {
        const data = reviews.stores[s.id]
        if (!hasReviewData(data)) return []
        const placeId = s.googlePlaceId?.trim()
        return [
          {
            id: s.id,
            name: s.name,
            reviews: data,
            allReviewsUrl: placeId
              ? `https://search.google.com/local/reviews?placeid=${encodeURIComponent(placeId)}`
              : s.mapsUrl || null,
            writeReviewUrl: placeId
              ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`
              : null,
          },
        ]
      })
    : []

  const storyParagraphs = story.paragraphs.filter((p) => p !== "")
  const missions = visionMission.missions.filter((m) => m !== "")
  const showVisionMission = visionMission.visible && (visionMission.vision !== "" || missions.length > 0)
  const waUrl = buildWhatsAppUrl(env.NEXT_PUBLIC_WHATSAPP_CS_NUMBER, "Halo HNS IT Center, saya ingin bertanya.")

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <Header />
      <JsonLd data={aboutPageJsonLd} />
      <main className="min-h-content flex-1 bg-background">
        {/* ------------------------------------------------ Pembuka */}
        <section className="relative isolate overflow-hidden">
          <DoodleBackdrop fade="right" />
          <div className="container mx-auto px-4 pt-5 pb-12 md:px-6">
            <nav aria-label="Breadcrumb" className="mb-7 text-[13px] text-muted-foreground">
              <Link href="/" className="hover:underline">
                Beranda
              </Link>{" "}
              / Tentang Kami
            </nav>
            <div className={cn("grid gap-8", intro.imageUrl && "lg:grid-cols-2 lg:items-center lg:gap-12")}>
              <div>
                <h1 className="text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl">{intro.title}</h1>
                {intro.tagline && (
                  <p className="mt-2.5 text-lg font-semibold text-sale-red sm:text-xl">{intro.tagline}</p>
                )}
                {intro.lead && (
                  <p className="mt-4 max-w-[56ch] text-[17px] leading-relaxed text-foreground/85">{intro.lead}</p>
                )}
              </div>
              {intro.imageUrl && (
                // Bingkai merah tebal bergeser ke kanan bawah; margin menyediakan ruangnya.
                <div className="mr-2.5 mb-2.5 sm:mr-4 sm:mb-4">
                  <div className="relative aspect-4/3 overflow-hidden rounded-sm bg-muted shadow-[10px_10px_0_var(--color-sale-red)] sm:shadow-[16px_16px_0_var(--color-sale-red)]">
                    <Image
                      src={intro.imageUrl}
                      alt={`Foto ${intro.title}`}
                      fill
                      priority
                      sizes="(min-width: 1024px) 50vw, 100vw"
                      className="object-cover"
                    />
                  </div>
                </div>
              )}
            </div>
            <dl className="mt-9 grid grid-cols-2 border-t border-border bg-background/85 md:grid-cols-4">
              <div className="pt-4 pr-4">
                <dt className="text-[13px] text-muted-foreground">Badan usaha</dt>
                <dd className="mt-0.5 font-bold leading-snug">{COMPANY_LEGAL_NAME}</dd>
              </div>
              {intro.foundedYear && (
                <div className="pt-4 pr-4">
                  <dt className="text-[13px] text-muted-foreground">Berdiri</dt>
                  <dd className="mt-0.5 font-bold leading-snug">{intro.foundedYear}</dd>
                </div>
              )}
              {stores.length > 0 && (
                <div className="pt-4 pr-4">
                  <dt className="text-[13px] text-muted-foreground">Toko</dt>
                  <dd className="mt-0.5 font-bold leading-snug">{stores.length} cabang di Batam</dd>
                </div>
              )}
              {everyDay && (
                <div className="pt-4 pr-4">
                  <dt className="text-[13px] text-muted-foreground">Jam buka</dt>
                  <dd className="mt-0.5 font-bold leading-snug">Setiap hari</dd>
                </div>
              )}
            </dl>
          </div>
        </section>

        {/* ------------------------------------------------ Cerita */}
        {story.visible && storyParagraphs.length > 0 && (
          <section className="border-t border-border py-14">
            <div className="container mx-auto grid gap-5 px-4 md:px-6 lg:grid-cols-[280px_1fr] lg:gap-12">
              <SectionTitle title="Cerita kami" />
              <div className="space-y-3.5">
                {storyParagraphs.map((p, i) => (
                  <p key={i} className="max-w-[64ch] leading-relaxed text-foreground/85">
                    {p}
                  </p>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ------------------------------------------------ Bidang usaha (grid titik halus) */}
        {services.visible && services.items.length > 0 && (
          <section className="border-t border-border bg-[radial-gradient(circle_at_1px_1px,rgb(15_20_24/0.13)_1px,transparent_1.6px)] bg-size-[18px_18px] py-14">
            <div className="container mx-auto grid gap-5 px-4 md:px-6 lg:grid-cols-[280px_1fr] lg:gap-12">
              <div>
                <SectionTitle title="Yang kami kerjakan" subtitle={services.subtitle} />
              </div>
              <div className="grid border-t border-border md:grid-cols-2 md:gap-x-10">
                {services.items.map((item, i) => (
                  <div key={i} className="relative border-b border-border py-5">
                    <span aria-hidden="true" className="absolute -top-px left-0 h-[3px] w-9 bg-sale-red" />
                    <h3 className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[17px] font-bold">
                      {item.title}
                      {item.highlight && (
                        <small className="text-xs font-bold uppercase tracking-wider text-sale-red">Fokus utama</small>
                      )}
                    </h3>
                    {item.description && <p className="mt-1.5 text-[15px] text-muted-foreground">{item.description}</p>}
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ------------------------------------------------ Cara kerja: kartu keycap */}
        {principles.visible && principles.items.length > 0 && (
          <section className="relative isolate overflow-hidden border-t border-border py-14">
            <DoodleBackdrop />
            <div className="container mx-auto px-4 md:px-6">
              <SectionTitle title="Cara kami bekerja" subtitle={principles.subtitle} />
              <div
                className={cn(
                  "mt-7 grid gap-x-4 gap-y-6 sm:grid-cols-2",
                  principles.items.length === 4 && "lg:grid-cols-4",
                  principles.items.length === 3 && "lg:grid-cols-3",
                )}
              >
                {principles.items.map((item, i) => {
                  const Icon = ICONS[i % ICONS.length]
                  const accent = i === 0
                  return (
                    // Keycap: badan berbayangan tebal di bawah, "tertekan" turun saat disentuh kursor.
                    <div
                      key={i}
                      className={cn(
                        "group rounded-[18px] px-2 pt-2 pb-3.5 transition-[transform,box-shadow] duration-150 hover:translate-y-[5px] motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                        accent
                          ? "bg-linear-to-b from-[#c11f22] to-[#a3191b] shadow-[0_8px_0_#7d1315,0_18px_28px_-16px_rgb(0_0_0/0.4)] hover:shadow-[0_3px_0_#7d1315,0_10px_18px_-12px_rgb(0_0_0/0.4)]"
                          : "bg-linear-to-b from-[#e9ecf0] to-[#d9dde3] shadow-[0_8px_0_#b9bfc8,0_18px_28px_-16px_rgb(0_0_0/0.35)] hover:shadow-[0_3px_0_#b9bfc8,0_10px_18px_-12px_rgb(0_0_0/0.35)]",
                      )}
                    >
                      <div
                        className={cn(
                          "h-full rounded-[13px] px-4.5 pt-4.5 pb-5 shadow-[inset_0_-2px_0_rgb(0_0_0/0.05)]",
                          accent ? "bg-linear-to-b from-[#ef3a3d] to-sale-red text-white" : "bg-linear-to-b from-white to-[#f7f8fa]",
                        )}
                      >
                        <div className="mb-3.5 flex items-start justify-between">
                          <span className={cn("text-3xl font-black leading-none tracking-tight", !accent && "text-sale-red")}>
                            {String(i + 1).padStart(2, "0")}
                          </span>
                          <Icon className={cn("size-5.5", accent ? "text-white" : "text-muted-foreground")} aria-hidden="true" />
                        </div>
                        <h3 className="text-[17px] font-extrabold leading-snug">{item.title}</h3>
                        {item.description && (
                          <p className={cn("mt-1.5 text-sm", accent ? "text-white/85" : "text-muted-foreground")}>
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        )}

        {/* ------------------------------------------------ Visi & Misi */}
        {showVisionMission && (
          <section className="relative isolate overflow-hidden bg-[var(--primary-800)] py-16 text-white">
            <DoodleBackdrop tone="dark" />
            <div className="container mx-auto grid gap-9 px-4 md:px-6 lg:grid-cols-2 lg:gap-16">
              {visionMission.vision && (
                <div>
                  <h2 className="text-[13px] font-extrabold uppercase tracking-[0.12em] text-[#ff8a8c]">Visi</h2>
                  <p className="mt-3 text-[26px] font-extrabold leading-tight tracking-tight md:text-4xl">
                    {visionMission.vision}
                  </p>
                </div>
              )}
              {missions.length > 0 && (
                <div>
                  <h2 className="text-[13px] font-extrabold uppercase tracking-[0.12em] text-[#ff8a8c]">Misi</h2>
                  <ol className="mt-3 border-t border-white/15">
                    {missions.map((m, i) => (
                      <li key={i} className="grid grid-cols-[40px_1fr] gap-2 border-b border-white/15 py-3.5">
                        <span className="grid size-7 place-items-center rounded-lg bg-white/10 text-sm font-extrabold">
                          {i + 1}
                        </span>
                        <span>{m}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </section>
        )}

        {/* ------------------------------------------------ Momen */}
        {moments.visible && moments.slides.length > 0 && (
          <section className="border-t border-border py-14">
            <div className="container mx-auto px-4 md:px-6">
              <SectionTitle title="Momen di HNS" subtitle={moments.subtitle} />
              <MomentsSlideshow slides={moments.slides} />
            </div>
          </section>
        )}

        {/* ------------------------------------------------ Cabang */}
        {storeCards.length > 0 && (
          <section id="toko" className="border-t border-border bg-muted/40 py-14">
            <div className="container mx-auto px-4 md:px-6">
              <SectionTitle
                title="Toko kami"
                subtitle={`${storeCards.length} cabang di Batam. Pilih cabang atau ketuk pin untuk melihat fotonya.`}
              />
              <AboutStores stores={storeCards} />
            </div>
          </section>
        )}

        {/* ------------------------------------------------ Ulasan Google */}
        {reviewStores.length > 0 && (
          <section className="border-t border-border py-14">
            <div className="container mx-auto px-4 md:px-6">
              <SectionTitle title="Kata pelanggan" subtitle="Pilihan ulasan Google untuk tiap cabang." />
              <AboutReviews stores={reviewStores} />
            </div>
          </section>
        )}

        {/* ------------------------------------------------ Data perusahaan & kontak */}
        <section className="bg-[var(--primary-800)] py-13 text-white">
          <div className="container mx-auto grid gap-8 px-4 md:px-6 lg:grid-cols-2 lg:gap-14">
            <div>
              <h2 className="mb-3.5 text-[22px] font-extrabold md:text-[26px]">Data perusahaan</h2>
              <dl className="border-t border-white/15 text-[15px]">
                {[
                  ["Nama usaha", "HNS IT Center"],
                  ["Badan hukum", COMPANY_LEGAL_NAME],
                  /*
                    Koma ganda "Kota Batam,," sengaja dibiarkan di konstantanya
                    (format verifikasi footer, lihat contact.ts). Di sini alamat
                    digabung jadi satu kalimat, jadi dirapikan saat tampil saja.
                  */
                  ["Alamat resmi", COMPANY_ADDRESS_LINES.join(", ").replace(/,{2,}/g, ",")],
                  ["Rekening resmi", `${BANK_ACCOUNTS.map((b) => b.bank).join(", ")} atas nama ${BANK_ACCOUNT_HOLDER}`],
                ].map(([label, value]) => (
                  <div key={label} className="grid gap-0.5 border-b border-white/15 py-3 sm:grid-cols-[140px_1fr] sm:gap-3">
                    <dt className="text-sm text-white/65">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              <h2 className="mb-3.5 text-[22px] font-extrabold md:text-[26px]">Hubungi kami</h2>
              <dl className="border-t border-white/15 text-[15px]">
                {[
                  ["Email", CS_EMAIL, `mailto:${CS_EMAIL}`],
                  ["Instagram", socialHandle(SOCIAL_LINKS.instagram), SOCIAL_LINKS.instagram],
                  ["TikTok", socialHandle(SOCIAL_LINKS.tiktok), SOCIAL_LINKS.tiktok],
                ].map(([label, value, href]) => (
                  <div key={label} className="grid gap-0.5 border-b border-white/15 py-3 sm:grid-cols-[140px_1fr] sm:gap-3">
                    <dt className="text-sm text-white/65">{label}</dt>
                    <dd>
                      <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">
                        {value}
                      </a>
                    </dd>
                  </div>
                ))}
              </dl>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 flex min-h-12 items-center justify-center rounded-xl bg-whatsapp px-4 text-[15px] font-bold text-white hover:brightness-95"
              >
                Chat CS di WhatsApp
              </a>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  )
}
