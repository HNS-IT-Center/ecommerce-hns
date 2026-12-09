import Link from "next/link"
import { ExternalLink } from "lucide-react"

import { getAboutContent } from "@/lib/api/about-page"
import { getActiveStores } from "@/lib/api/stores"
import { requirePageView } from "@/lib/auth"
import { bisaAkses } from "@/lib/auth/permissions"
import { isDatabaseConfigured } from "@/lib/prisma/client"
import { AboutEditor } from "./about-editor"

export default async function AdminTentangKamiPage() {
  const { izin } = await requirePageView("tentang-kami")

  if (!isDatabaseConfigured()) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-warning/30 bg-warning/10 p-6 text-sm text-warning">
        Database belum dikonfigurasi, jadi isi halaman tidak bisa disimpan.
      </div>
    )
  }

  const [content, stores] = await Promise.all([getAboutContent(), getActiveStores()])

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Tentang Kami</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Isi halaman /about. Data perusahaan diambil dari pengaturan kontak, alamat dan jam
            cabang dari{" "}
            <Link href="/admin/toko" className="font-semibold underline underline-offset-2">
              Toko &amp; Lokasi
            </Link>
            .
          </p>
        </div>
        <Link
          href="/about"
          target="_blank"
          className="inline-flex items-center gap-1.5 rounded-xl border border-input px-3 py-2 text-sm font-semibold hover:bg-muted"
        >
          Lihat halaman
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="mt-6">
        <AboutEditor
          initial={content}
          stores={stores.map((s) => ({ id: s.id, name: s.name }))}
          canEdit={bisaAkses(izin, "tentang-kami", "edit")}
        />
      </div>
    </div>
  )
}
