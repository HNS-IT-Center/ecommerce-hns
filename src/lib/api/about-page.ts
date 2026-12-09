/**
 * Isi halaman Tentang Kami: satu baris di tabel `settings` (tanpa migrasi).
 *
 * Polanya mengikuti `lib/api/footer-mode.ts`: dibaca lewat `unstable_cache`
 * tanpa `cookies()`/`headers()`, dan cache-nya dibuang di server action yang
 * menyimpannya (`updateTag`). Bentuk dan validasinya ada di `lib/about/content.ts`.
 */
import { unstable_cache } from "next/cache"

import { parseAboutContent, type AboutContent } from "@/lib/about/content"
import { getPrisma, isDatabaseConfigured } from "@/lib/prisma/client"

export const ABOUT_PAGE_SETTING_KEY = "ABOUT_PAGE_CONTENT"
export const ABOUT_PAGE_CACHE_TAG = "about-page"

export async function getAboutContent(): Promise<AboutContent> {
  // Tanpa database (mis. build pratinjau), halaman tetap tampil dengan isi bawaan.
  if (!isDatabaseConfigured()) return parseAboutContent(null)

  const fetcher = unstable_cache(
    async () => {
      const setting = await getPrisma().setting.findUnique({
        where: { key: ABOUT_PAGE_SETTING_KEY },
      })
      return setting?.value ?? null
    },
    ["about-page-content"],
    { revalidate: 3600, tags: [ABOUT_PAGE_CACHE_TAG] },
  )

  return parseAboutContent(await fetcher())
}

/** Nilai yang masuk ke sini WAJIB sudah lolos `aboutContentSchema`. */
export async function saveAboutContent(content: AboutContent): Promise<void> {
  await getPrisma().setting.upsert({
    where: { key: ABOUT_PAGE_SETTING_KEY },
    update: { value: content },
    create: { key: ABOUT_PAGE_SETTING_KEY, value: content },
  })
}
