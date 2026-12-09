"use client"

import { useState, useTransition, type ReactNode } from "react"
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2, TriangleAlert } from "lucide-react"

import { UnsavedChangesGuard } from "@/components/admin/unsaved-changes-guard"
import { useToastManager } from "@/components/ui/toast"
import {
  ABOUT_LIMITS,
  EMPTY_STORE_REVIEWS,
  aboutContentSchema,
  firstIssueMessage,
  type AboutContent,
  type AboutStoreReviews,
} from "@/lib/about/content"
import { cn } from "@/lib/utils"
import { saveAboutContentAction } from "./actions"
import { PhotoField } from "./photo-field"

const inputClass =
  "w-full rounded-xl border border-input bg-muted/50 px-3 py-2 text-sm outline-none transition-colors focus:border-primary focus:bg-background disabled:cursor-not-allowed disabled:opacity-70"
const labelClass = "mb-1 block text-sm font-semibold text-foreground"
const smallButton =
  "inline-flex items-center gap-1 rounded-lg border border-input px-2.5 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-40"

function move<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const next = [...list]
  const target = index + delta
  if (target < 0 || target >= next.length) return next
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

function replaceAt<T>(list: readonly T[], index: number, value: T): T[] {
  return list.map((item, i) => (i === index ? value : item))
}

function todayIso(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/* ------------------------------------------------------------------ kerangka */

function Section({
  title,
  description,
  visible,
  onVisibleChange,
  children,
}: {
  title: string
  description: string
  visible?: boolean
  onVisibleChange?: (visible: boolean) => void
  children: ReactNode
}) {
  return (
    <section className="rounded-2xl border border-input bg-background p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
        {onVisibleChange && (
          <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={visible}
              onChange={(e) => onVisibleChange(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Tampilkan
          </label>
        )}
      </div>
      <div className={cn("mt-4 space-y-4", visible === false && "opacity-60")}>{children}</div>
    </section>
  )
}

function ItemControls({
  index,
  length,
  onMove,
  onRemove,
}: {
  index: number
  length: number
  onMove: (delta: -1 | 1) => void
  onRemove: () => void
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" className={smallButton} onClick={() => onMove(-1)} disabled={index === 0} aria-label="Naikkan">
        <ArrowUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={smallButton}
        onClick={() => onMove(1)}
        disabled={index === length - 1}
        aria-label="Turunkan"
      >
        <ArrowDown className="h-3.5 w-3.5" />
      </button>
      <button type="button" className={cn(smallButton, "text-destructive")} onClick={onRemove} aria-label="Hapus">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

function AddButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={smallButton}>
      <Plus className="h-3.5 w-3.5" />
      {children}
    </button>
  )
}

/* ------------------------------------------------------------------ editor */

type Props = {
  initial: AboutContent
  stores: { id: string; name: string }[]
  canEdit: boolean
}

export function AboutEditor({ initial, stores, canEdit }: Props) {
  const [content, setContent] = useState<AboutContent>(initial)
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(initial))
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "")
  const toastManager = useToastManager()

  const dirty = JSON.stringify(content) !== savedSnapshot

  function patch<K extends keyof AboutContent>(key: K, value: Partial<AboutContent[K]>) {
    setContent((c) => ({ ...c, [key]: { ...c[key], ...value } }))
  }

  const storeReviews: AboutStoreReviews = content.reviews.stores[storeId] ?? EMPTY_STORE_REVIEWS
  function patchStoreReviews(value: Partial<AboutStoreReviews>) {
    setContent((c) => ({
      ...c,
      reviews: {
        ...c.reviews,
        stores: { ...c.reviews.stores, [storeId]: { ...(c.reviews.stores[storeId] ?? EMPTY_STORE_REVIEWS), ...value } },
      },
    }))
  }

  function handleSave() {
    setError(null)
    // Diperiksa di browser dulu supaya pesannya muncul tanpa menunggu server;
    // server tetap memeriksa ulang dengan skema yang sama.
    const parsed = aboutContentSchema.safeParse(content)
    if (!parsed.success) {
      setError(firstIssueMessage(parsed.error))
      return
    }

    startTransition(async () => {
      const result = await saveAboutContentAction(parsed.data)
      if (result.error) {
        setError(result.error)
        return
      }
      setContent(parsed.data)
      setSavedSnapshot(JSON.stringify(parsed.data))
      toastManager.add({
        title: "Tersimpan",
        description: "Halaman Tentang Kami sudah memakai isi terbaru.",
        data: { variant: "success" },
      })
    })
  }

  const { intro, story, services, principles, visionMission, moments } = content

  return (
    <UnsavedChangesGuard isDirty={dirty}>
      <fieldset disabled={!canEdit || isPending} className="space-y-4">
        {!canEdit && (
          <p className="rounded-xl border border-input bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
            Akun ini hanya bisa melihat. Minta izin edit &ldquo;Tentang Kami&rdquo; untuk mengubah isinya.
          </p>
        )}

        {/* ---------------- Pembuka */}
        <Section title="Pembuka" description="Bagian paling atas halaman.">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <div>
                <label className={labelClass} htmlFor="intro-title">Judul</label>
                <input
                  id="intro-title"
                  className={inputClass}
                  value={intro.title}
                  maxLength={ABOUT_LIMITS.title}
                  onChange={(e) => patch("intro", { title: e.target.value })}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="intro-tagline">Tagline</label>
                <input
                  id="intro-tagline"
                  className={inputClass}
                  value={intro.tagline}
                  maxLength={ABOUT_LIMITS.shortText}
                  onChange={(e) => patch("intro", { tagline: e.target.value })}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="intro-founded">Tahun berdiri</label>
                <input
                  id="intro-founded"
                  className={inputClass}
                  value={intro.foundedYear}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="Kosongkan bila tidak ingin ditampilkan"
                  onChange={(e) => patch("intro", { foundedYear: e.target.value })}
                />
              </div>
            </div>
            <PhotoField
              label="Foto utama"
              value={intro.imageUrl}
              onChange={(url) => patch("intro", { imageUrl: url })}
              aspectClass="aspect-4/3"
              hint="Tampak depan toko atau foto tim, landscape. Tanpa foto, pembuka tampil satu kolom."
              disabled={!canEdit}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="intro-lead">Paragraf pembuka</label>
            <textarea
              id="intro-lead"
              rows={4}
              className={inputClass}
              value={intro.lead}
              maxLength={ABOUT_LIMITS.paragraph}
              onChange={(e) => patch("intro", { lead: e.target.value })}
            />
          </div>
        </Section>

        {/* ---------------- Cerita */}
        <Section
          title="Cerita kami"
          description="Bagaimana HNS dimulai dan kenapa fokus ke PC gaming. Satu kotak = satu paragraf."
          visible={story.visible}
          onVisibleChange={(visible) => patch("story", { visible })}
        >
          {story.paragraphs.map((paragraph, i) => (
            <div key={i} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground">Paragraf {i + 1}</span>
                <ItemControls
                  index={i}
                  length={story.paragraphs.length}
                  onMove={(d) => patch("story", { paragraphs: move(story.paragraphs, i, d) })}
                  onRemove={() => patch("story", { paragraphs: story.paragraphs.filter((_, j) => j !== i) })}
                />
              </div>
              <textarea
                rows={3}
                className={inputClass}
                value={paragraph}
                maxLength={ABOUT_LIMITS.paragraph}
                aria-label={`Paragraf ${i + 1}`}
                onChange={(e) => patch("story", { paragraphs: replaceAt(story.paragraphs, i, e.target.value) })}
              />
            </div>
          ))}
          <AddButton
            onClick={() => patch("story", { paragraphs: [...story.paragraphs, ""] })}
            disabled={story.paragraphs.length >= ABOUT_LIMITS.paragraphs}
          >
            Tambah paragraf
          </AddButton>
        </Section>

        {/* ---------------- Bidang usaha */}
        <Section
          title="Yang kami kerjakan"
          description="Bidang usaha HNS. Tandai satu sebagai fokus utama."
          visible={services.visible}
          onVisibleChange={(visible) => patch("services", { visible })}
        >
          <div>
            <label className={labelClass} htmlFor="services-subtitle">Keterangan di bawah judul</label>
            <input
              id="services-subtitle"
              className={inputClass}
              value={services.subtitle}
              maxLength={ABOUT_LIMITS.shortText}
              onChange={(e) => patch("services", { subtitle: e.target.value })}
            />
          </div>
          {services.items.map((item, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-input p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={item.highlight}
                    className="h-4 w-4 accent-primary"
                    onChange={(e) =>
                      patch("services", { items: replaceAt(services.items, i, { ...item, highlight: e.target.checked }) })
                    }
                  />
                  Fokus utama
                </label>
                <ItemControls
                  index={i}
                  length={services.items.length}
                  onMove={(d) => patch("services", { items: move(services.items, i, d) })}
                  onRemove={() => patch("services", { items: services.items.filter((_, j) => j !== i) })}
                />
              </div>
              <input
                className={inputClass}
                value={item.title}
                placeholder="Judul, mis. Rakit PC gaming"
                aria-label={`Judul bidang ${i + 1}`}
                maxLength={ABOUT_LIMITS.title}
                onChange={(e) => patch("services", { items: replaceAt(services.items, i, { ...item, title: e.target.value }) })}
              />
              <textarea
                rows={2}
                className={inputClass}
                value={item.description}
                placeholder="Keterangan singkat"
                aria-label={`Keterangan bidang ${i + 1}`}
                maxLength={ABOUT_LIMITS.shortText * 2}
                onChange={(e) =>
                  patch("services", { items: replaceAt(services.items, i, { ...item, description: e.target.value }) })
                }
              />
            </div>
          ))}
          <AddButton
            onClick={() =>
              patch("services", { items: [...services.items, { title: "", description: "", highlight: false }] })
            }
            disabled={services.items.length >= ABOUT_LIMITS.services}
          >
            Tambah bidang
          </AddButton>
        </Section>

        {/* ---------------- Prinsip kerja */}
        <Section
          title="Cara kami bekerja"
          description="Maksimal 4 kartu bernomor. Tulis hanya yang benar-benar dijalankan di semua layanan."
          visible={principles.visible}
          onVisibleChange={(visible) => patch("principles", { visible })}
        >
          <div>
            <label className={labelClass} htmlFor="principles-subtitle">Keterangan di bawah judul</label>
            <input
              id="principles-subtitle"
              className={inputClass}
              value={principles.subtitle}
              maxLength={ABOUT_LIMITS.shortText}
              onChange={(e) => patch("principles", { subtitle: e.target.value })}
            />
          </div>
          {principles.items.map((item, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-input p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-black text-sale-red">{String(i + 1).padStart(2, "0")}</span>
                <ItemControls
                  index={i}
                  length={principles.items.length}
                  onMove={(d) => patch("principles", { items: move(principles.items, i, d) })}
                  onRemove={() => patch("principles", { items: principles.items.filter((_, j) => j !== i) })}
                />
              </div>
              <input
                className={inputClass}
                value={item.title}
                placeholder="Judul"
                aria-label={`Judul prinsip ${i + 1}`}
                maxLength={ABOUT_LIMITS.title}
                onChange={(e) =>
                  patch("principles", { items: replaceAt(principles.items, i, { ...item, title: e.target.value }) })
                }
              />
              <textarea
                rows={2}
                className={inputClass}
                value={item.description}
                placeholder="Keterangan"
                aria-label={`Keterangan prinsip ${i + 1}`}
                maxLength={ABOUT_LIMITS.shortText * 2}
                onChange={(e) =>
                  patch("principles", { items: replaceAt(principles.items, i, { ...item, description: e.target.value }) })
                }
              />
            </div>
          ))}
          <AddButton
            onClick={() => patch("principles", { items: [...principles.items, { title: "", description: "" }] })}
            disabled={principles.items.length >= ABOUT_LIMITS.principles}
          >
            Tambah prinsip
          </AddButton>
        </Section>

        {/* ---------------- Visi misi */}
        <Section
          title="Visi & Misi"
          description="Isi dengan visi misi resmi HNS."
          visible={visionMission.visible}
          onVisibleChange={(visible) => patch("visionMission", { visible })}
        >
          <div>
            <label className={labelClass} htmlFor="vision">Visi</label>
            <textarea
              id="vision"
              rows={2}
              className={inputClass}
              value={visionMission.vision}
              maxLength={ABOUT_LIMITS.shortText * 2}
              onChange={(e) => patch("visionMission", { vision: e.target.value })}
            />
          </div>
          <span className={labelClass}>Misi</span>
          {visionMission.missions.map((mission, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-5 shrink-0 text-sm font-bold text-muted-foreground">{i + 1}</span>
              <input
                className={inputClass}
                value={mission}
                aria-label={`Misi ${i + 1}`}
                maxLength={ABOUT_LIMITS.shortText * 2}
                onChange={(e) =>
                  patch("visionMission", { missions: replaceAt(visionMission.missions, i, e.target.value) })
                }
              />
              <ItemControls
                index={i}
                length={visionMission.missions.length}
                onMove={(d) => patch("visionMission", { missions: move(visionMission.missions, i, d) })}
                onRemove={() =>
                  patch("visionMission", { missions: visionMission.missions.filter((_, j) => j !== i) })
                }
              />
            </div>
          ))}
          <AddButton
            onClick={() => patch("visionMission", { missions: [...visionMission.missions, ""] })}
            disabled={visionMission.missions.length >= ABOUT_LIMITS.missions}
          >
            Tambah misi
          </AddButton>
        </Section>

        {/* ---------------- Momen */}
        <Section
          title="Momen di HNS"
          description="Slideshow foto: showcase rakitan, suasana toko, kegiatan, tim."
          visible={moments.visible}
          onVisibleChange={(visible) => patch("moments", { visible })}
        >
          <div>
            <label className={labelClass} htmlFor="moments-subtitle">Keterangan di bawah judul</label>
            <input
              id="moments-subtitle"
              className={inputClass}
              value={moments.subtitle}
              maxLength={ABOUT_LIMITS.shortText}
              onChange={(e) => patch("moments", { subtitle: e.target.value })}
            />
          </div>
          {moments.slides.map((slide, i) => (
            <div key={i} className="grid gap-3 rounded-xl border border-input p-3 md:grid-cols-[220px_1fr]">
              <PhotoField
                label={`Foto slide ${i + 1}`}
                value={slide.imageUrl}
                onChange={(url) => patch("moments", { slides: replaceAt(moments.slides, i, { ...slide, imageUrl: url }) })}
                aspectClass="aspect-video"
                disabled={!canEdit}
              />
              <div className="space-y-2">
                <div className="flex justify-end">
                  <ItemControls
                    index={i}
                    length={moments.slides.length}
                    onMove={(d) => patch("moments", { slides: move(moments.slides, i, d) })}
                    onRemove={() => patch("moments", { slides: moments.slides.filter((_, j) => j !== i) })}
                  />
                </div>
                <input
                  className={inputClass}
                  value={slide.kind}
                  placeholder="Jenis, mis. Showcase / Toko / Event"
                  aria-label={`Jenis slide ${i + 1}`}
                  maxLength={24}
                  onChange={(e) => patch("moments", { slides: replaceAt(moments.slides, i, { ...slide, kind: e.target.value }) })}
                />
                <input
                  className={inputClass}
                  value={slide.title}
                  placeholder="Judul"
                  aria-label={`Judul slide ${i + 1}`}
                  maxLength={ABOUT_LIMITS.title}
                  onChange={(e) => patch("moments", { slides: replaceAt(moments.slides, i, { ...slide, title: e.target.value }) })}
                />
                <textarea
                  rows={2}
                  className={inputClass}
                  value={slide.caption}
                  placeholder="Keterangan singkat"
                  aria-label={`Keterangan slide ${i + 1}`}
                  maxLength={ABOUT_LIMITS.shortText * 2}
                  onChange={(e) =>
                    patch("moments", { slides: replaceAt(moments.slides, i, { ...slide, caption: e.target.value }) })
                  }
                />
              </div>
            </div>
          ))}
          <AddButton
            onClick={() =>
              patch("moments", { slides: [...moments.slides, { imageUrl: "", kind: "", title: "", caption: "" }] })
            }
            disabled={moments.slides.length >= ABOUT_LIMITS.slides}
          >
            Tambah slide
          </AddButton>
        </Section>

        {/* ---------------- Ulasan Google */}
        <Section
          title="Kata pelanggan (ulasan Google)"
          description="Disalin manual dari Google Maps tiap cabang. Section tampil kalau minimal satu cabang punya rating atau ulasan."
          visible={content.reviews.visible}
          onVisibleChange={(visible) => patch("reviews", { visible })}
        >
          {stores.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada cabang aktif di Toko &amp; Lokasi.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Pilih cabang">
                {stores.map((store) => (
                  <button
                    key={store.id}
                    type="button"
                    role="tab"
                    aria-selected={store.id === storeId}
                    onClick={() => setStoreId(store.id)}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-sm font-semibold",
                      store.id === storeId ? "border-primary bg-primary/5 text-primary" : "border-input",
                    )}
                  >
                    {store.name}
                  </button>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelClass} htmlFor="rv-rating">Rating</label>
                  <input
                    id="rv-rating"
                    type="number"
                    step="0.1"
                    min={1}
                    max={5}
                    className={inputClass}
                    placeholder="mis. 4.8"
                    value={storeReviews.rating ?? ""}
                    onChange={(e) => patchStoreReviews({ rating: e.target.value === "" ? null : Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="rv-count">Jumlah ulasan</label>
                  <input
                    id="rv-count"
                    type="number"
                    min={0}
                    step={1}
                    className={inputClass}
                    value={storeReviews.reviewCount ?? ""}
                    onChange={(e) =>
                      patchStoreReviews({ reviewCount: e.target.value === "" ? null : Math.round(Number(e.target.value)) })
                    }
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="rv-checked">Angka dicek tanggal</label>
                  <div className="flex gap-2">
                    <input
                      id="rv-checked"
                      type="date"
                      className={inputClass}
                      value={storeReviews.checkedAt ?? ""}
                      onChange={(e) => patchStoreReviews({ checkedAt: e.target.value === "" ? null : e.target.value })}
                    />
                    <button type="button" className={smallButton} onClick={() => patchStoreReviews({ checkedAt: todayIso() })}>
                      Hari ini
                    </button>
                  </div>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Halaman menulis &ldquo;Angka per tanggal&rdquo; di bawah rating, jadi perbarui tanggalnya setiap kali
                angkanya disalin ulang.
              </p>

              {storeReviews.items.map((review, i) => (
                <div key={i} className="space-y-2 rounded-xl border border-input p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">Ulasan {i + 1}</span>
                    <ItemControls
                      index={i}
                      length={storeReviews.items.length}
                      onMove={(d) => patchStoreReviews({ items: move(storeReviews.items, i, d) })}
                      onRemove={() => patchStoreReviews({ items: storeReviews.items.filter((_, j) => j !== i) })}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-[1fr_110px_160px]">
                    <input
                      className={inputClass}
                      value={review.author}
                      placeholder="Nama seperti di Google"
                      aria-label={`Nama pengulas ${i + 1}`}
                      maxLength={ABOUT_LIMITS.author}
                      onChange={(e) =>
                        patchStoreReviews({ items: replaceAt(storeReviews.items, i, { ...review, author: e.target.value }) })
                      }
                    />
                    <select
                      className={inputClass}
                      value={review.stars}
                      aria-label={`Bintang ulasan ${i + 1}`}
                      onChange={(e) =>
                        patchStoreReviews({
                          items: replaceAt(storeReviews.items, i, { ...review, stars: Number(e.target.value) }),
                        })
                      }
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} bintang
                        </option>
                      ))}
                    </select>
                    <input
                      type="month"
                      className={inputClass}
                      value={review.month}
                      aria-label={`Bulan ulasan ${i + 1}`}
                      onChange={(e) =>
                        patchStoreReviews({ items: replaceAt(storeReviews.items, i, { ...review, month: e.target.value }) })
                      }
                    />
                  </div>
                  <textarea
                    rows={3}
                    className={inputClass}
                    value={review.text}
                    placeholder="Isi ulasan, disalin apa adanya"
                    aria-label={`Isi ulasan ${i + 1}`}
                    maxLength={ABOUT_LIMITS.reviewText}
                    onChange={(e) =>
                      patchStoreReviews({ items: replaceAt(storeReviews.items, i, { ...review, text: e.target.value }) })
                    }
                  />
                </div>
              ))}
              <AddButton
                onClick={() =>
                  patchStoreReviews({
                    items: [...storeReviews.items, { author: "", stars: 5, month: todayIso().slice(0, 7), text: "" }],
                  })
                }
                disabled={storeReviews.items.length >= ABOUT_LIMITS.reviewsPerStore}
              >
                Tambah ulasan
              </AddButton>
            </>
          )}
        </Section>
      </fieldset>

      {/* Bilah simpan menempel di dasar layar: formulirnya panjang, dan tombol
          di paling bawah berarti staff harus menggulir jauh untuk menyimpan. */}
      {canEdit && (
        <div className="sticky bottom-0 z-10 mt-4 -mx-4 border-t border-input bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
          {error && (
            <p role="alert" className="mb-2 flex items-start gap-2 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{dirty ? "Ada perubahan yang belum disimpan" : "Semua perubahan tersimpan"}</span>
            <button
              type="button"
              onClick={handleSave}
              disabled={!dirty || isPending}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan
            </button>
          </div>
        </div>
      )}
    </UnsavedChangesGuard>
  )
}
