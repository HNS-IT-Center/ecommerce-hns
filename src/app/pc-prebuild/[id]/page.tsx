import { notFound, redirect } from "next/navigation"

import { Header } from "@/components/layout/header"
import { Footer } from "@/components/layout/footer"
import { PrebuildDetail } from "@/features/pc-prebuild/components/prebuild-detail"
import { toPrebuildView } from "@/features/pc-prebuild/lib/to-view"
import { getPcBuilderConfig } from "@/lib/pc-builder/config"
import { getPcPrebuildConfig, getPcPrebuildGames } from "@/lib/pc-prebuild/config"
import { resolvePrebuildPresets } from "@/lib/pc-prebuild/resolve"
import { findVisiblePreset } from "@/lib/pc-prebuild/visibility"
import { DraftPreviewBanner } from "@/features/pc-prebuild/components/draft-preview-banner"
import { getStockDisplayMode } from "@/lib/api/stock-display"
import { getQuotationIssuer } from "@/lib/api/quotation-issuer"

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props) {
  const { id } = await params
  const config = await getPcPrebuildConfig()
  const preset = config.enabled ? config.presets.find((p) => p.id === id) : undefined

  if (!preset) {
    return { title: "PC Prebuild" }
  }

  // Draf: pengunjung mendapat 404, dan staff yang mempratinjaunya tidak butuh
  // metadata yang bagus. Yang penting halaman ini tidak pernah terindeks
  // selama masih draf — dan namanya tidak bocor lewat <title>.
  if (!preset.published) {
    return { title: "PC Prebuild", robots: { index: false, follow: false } }
  }

  return {
    title: `${preset.name} — PC Prebuild`,
    description:
      preset.summary ||
      "Spesifikasi lengkap paket PC rakitan dari HNS IT Center Batam, termasuk perkiraan performanya.",
  }
}

/**
 * Halaman satu paket rakitan.
 *
 * Seluruh perhitungan harga dikerjakan di server: `resolvePrebuildPresets()`
 * membaca harga & stok segar dari katalog, dan `toPrebuildView()` yang
 * memutuskan apa yang boleh menyeberang ke klien — termasuk menahan
 * `bottleneck` dan analisis yang masih draf atau sudah basi
 * (docs/11-pc-prebuild.md §9).
 */
export default async function PrebuildDetailPage({ params }: Props) {
  const { id } = await params
  const config = await getPcPrebuildConfig()

  if (!config.enabled) redirect("/build-pc")

  // Id yang tidak dikenal tetap 404 — supaya tautan lama yang sudah tersebar
  // lewat WhatsApp tidak berujung ke halaman yang seolah ada. Paket DRAF juga
  // 404 bagi pelanggan; staff ber-izin `pc-prebuild` melihatnya sebagai
  // pratinjau (docs/11-pc-prebuild.md §19).
  const visible = await findVisiblePreset(config.presets, id)
  if (!visible) notFound()
  const { preset, draftPreview } = visible

  const [steps, games, issuer] = await Promise.all([
    getPcBuilderConfig(),
    getPcPrebuildGames(),
    // Staff berizin `quotation-terbit` mendapat tombol Terbitkan Quotation
    // (docs/17 §18). Pengunjung: mode "anon", tombolnya tidak dirender.
    getQuotationIssuer(),
  ])
  const stockDisplayMode = await getStockDisplayMode()
  const [resolved] = await resolvePrebuildPresets([preset], steps, stockDisplayMode)
  const view = toPrebuildView(resolved, steps)

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <Header />
      <main className="min-h-content flex-1">
        {draftPreview && <DraftPreviewBanner presetId={preset.id} />}
        <PrebuildDetail
          view={view}
          games={games}
          quotationMode={issuer.mode}
          salesOptions={issuer.salesOptions}
        />
      </main>
      <Footer />
    </div>
  )
}
