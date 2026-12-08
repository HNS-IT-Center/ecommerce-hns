import Link from "next/link"
import { EyeOff } from "lucide-react"

/**
 * Penanda di atas halaman paket yang masih DRAF — hanya dirender untuk staff
 * yang mempratinjaunya (`findVisiblePreset` → `draftPreview`). Pelanggan tidak
 * pernah sampai ke sini: bagi mereka paket draf adalah 404.
 *
 * Tanpa penanda ini staff yang membuka tautan paket dari panel tidak bisa
 * membedakan "sudah tayang" dari "cuma terlihat karena saya login" — dan
 * membagikan tautannya ke pelanggan yang lalu mendapat halaman tidak ditemukan.
 */
export function DraftPreviewBanner({ presetId }: { presetId: string }) {
  return (
    <div className="border-b border-warning/30 bg-warning/10 print:hidden">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between md:px-6">
        <p className="flex items-start gap-2">
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <span>
            <span className="font-bold">Pratinjau draf.</span> Paket ini belum tayang — pelanggan
            yang membuka tautan ini akan mendapat halaman tidak ditemukan.
          </span>
        </p>
        <Link
          href={`/admin/pc-prebuild/${encodeURIComponent(presetId)}`}
          className="shrink-0 self-start font-semibold underline sm:self-auto"
        >
          Buka di panel admin
        </Link>
      </div>
    </div>
  )
}
