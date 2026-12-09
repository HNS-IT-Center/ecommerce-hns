"use server"

import { revalidatePath, updateTag } from "next/cache"

import { aboutContentSchema, firstIssueMessage } from "@/lib/about/content"
import { ABOUT_PAGE_CACHE_TAG, saveAboutContent } from "@/lib/api/about-page"
import { ForbiddenError, UnauthorizedError, requirePermission } from "@/lib/auth"

/**
 * Simpan seluruh isi halaman Tentang Kami sekaligus.
 *
 * Isinya dikirim sebagai objek (bukan medan formulir) karena bentuknya
 * bersarang — daftar slide, daftar ulasan per cabang. Karena itu ia diperiksa
 * ulang di sini dengan skema yang sama dengan editor: nilai dari browser bisa
 * diganti pengirimnya, dan yang tersimpan ke `settings` hanya yang lolos.
 *
 * `updateTag`, bukan `revalidateTag(…, "max")`: alasannya sama dengan sakelar
 * tema (`admin/theme/actions.ts`) — staff yang baru menyimpan harus melihat isi
 * barunya di kunjungan berikutnya, bukan isi lama sekali lagi.
 */
export async function saveAboutContentAction(
  content: unknown,
): Promise<{ error: string | null }> {
  try {
    await requirePermission("tentang-kami", "edit")

    const parsed = aboutContentSchema.safeParse(content)
    if (!parsed.success) return { error: firstIssueMessage(parsed.error) }

    await saveAboutContent(parsed.data)

    updateTag(ABOUT_PAGE_CACHE_TAG)
    revalidatePath("/about")
    revalidatePath("/admin/tentang-kami")

    return { error: null }
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return { error: error.message }
    }
    return { error: "Gagal menyimpan isi halaman Tentang Kami." }
  }
}
