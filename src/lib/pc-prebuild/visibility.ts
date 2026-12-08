import "server-only"

import { getCurrentUser } from "@/lib/auth"
import { bisaAkses, muatIzinUser } from "@/lib/auth/permissions"

import type { PcPrebuildPreset } from "./config"

/**
 * Siapa yang boleh melihat paket DRAF di halaman publik — staff yang boleh
 * membuka `/admin/pc-prebuild`, supaya mereka bisa memeriksa tampilan paket
 * sebelum menayangkannya.
 *
 * Lewat `getCurrentUser()` (sesi admin, dibaca ulang dari DB), bukan cookie
 * mentah: staff yang izinnya dicabut langsung berhenti melihat draf.
 */
export async function canPreviewPrebuildDrafts(): Promise<boolean> {
  const user = await getCurrentUser()
  if (!user) return false
  const izin = await muatIzinUser(user)
  return bisaAkses(izin, "pc-prebuild", "view")
}

export type VisiblePreset = {
  preset: PcPrebuildPreset
  /** `true` = paketnya draf dan yang membuka adalah staff — tampilkan penanda DRAF. */
  draftPreview: boolean
}

/**
 * Cari satu paket untuk pengunjung halaman publik (`/pc-prebuild/<id>`, lembar
 * cetaknya, `/build-pc?preset=`).
 *
 * Draf diperlakukan seperti paket yang tidak ada, kecuali bagi staff
 * (`canPreviewPrebuildDrafts`). Sesi admin HANYA diperiksa kalau paketnya
 * memang draf — pengunjung paket yang tayang tidak memicu satu kueri pun.
 */
export async function findVisiblePreset(
  presets: PcPrebuildPreset[],
  id: string,
): Promise<VisiblePreset | null> {
  const preset = presets.find((p) => p.id === id)
  if (!preset) return null
  if (preset.published) return { preset, draftPreview: false }
  return (await canPreviewPrebuildDrafts()) ? { preset, draftPreview: true } : null
}
