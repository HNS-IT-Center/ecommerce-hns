"use server"

import { revalidatePath, updateTag } from "next/cache"

import { requirePermission } from "@/lib/auth"
import { getPrisma } from "@/lib/prisma/client"
import { findPresetTheme, DEFAULT_THEME_ID } from "@/lib/theme/presets"
import { THEME_CACHE_TAG, THEME_SETTING_KEY, getThemeSettings } from "@/lib/theme/settings"

export type ThemeScope = "chrome" | "card"

/**
 * Terapkan sebuah preset ke salah satu ruang lingkup (chrome atau kartu produk).
 *
 * Id yang tidak dikenali ditolak, bukan disimpan apa adanya: kolomnya JSON bebas,
 * dan menyimpan id asing berarti situs kehilangan tema tanpa pesan kesalahan
 * apa pun ketika `getActiveThemeCss` gagal menemukannya.
 */
export async function applyTheme(scope: ThemeScope, themeId: string) {
  await requirePermission("theme", "edit")

  const theme = findPresetTheme(themeId)
  if (!theme) {
    return { success: false as const, error: `Tema "${themeId}" tidak dikenali.` }
  }

  const current = await getThemeSettings()
  const next = {
    activeChromeThemeId:
      scope === "chrome" ? theme.id : current.activeChromeThemeId ?? DEFAULT_THEME_ID,
    activeCardThemeId:
      scope === "card" ? theme.id : current.activeCardThemeId ?? DEFAULT_THEME_ID,
  }

  await getPrisma().setting.upsert({
    where: { key: THEME_SETTING_KEY },
    update: { value: next },
    create: { key: THEME_SETTING_KEY, value: next },
  })

  /**
   * `updateTag`, BUKAN `revalidateTag(tag, "max")`.
   *
   * Di Next 16, `revalidateTag` dengan profil "max" berarti
   * stale-while-revalidate: permintaan BERIKUTNYA masih menerima pengaturan
   * tema lama, sementara yang baru diambil di belakang. Akibatnya setelah tema
   * dimatikan, halaman pertama yang dibuka tiap pengunjung masih bertema Natal
   * — dan karena tiap halaman punya entri cache render sendiri, gejalanya
   * terlihat acak: sebagian halaman sudah normal, sebagian "nyangkut".
   * `updateTag` (khusus server action) langsung mengedaluwarsakan cache-nya,
   * jadi permintaan berikutnya pasti membaca database.
   *
   * Pasangannya ada di `components/layout/header.tsx`: CSS tema dan hiasannya
   * dirender di Header (per halaman), bukan root layout, supaya tab yang sudah
   * terbuka ikut berganti tema saat pengunjung berpindah halaman.
   */
  updateTag(THEME_CACHE_TAG)

  /**
   * Argumen "layout" WAJIB ada: semua halaman toko merender `Header`, jadi
   * seluruh pohon di bawah "/" harus dianggap basi — `revalidatePath("/")`
   * saja hanya menyegarkan beranda.
   */
  revalidatePath("/", "layout")
  revalidatePath("/admin/theme")

  return { success: true as const }
}
