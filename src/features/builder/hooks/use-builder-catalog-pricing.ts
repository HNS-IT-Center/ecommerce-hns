"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useOnTabReturn } from "@/hooks/use-on-tab-return";
import { useNewBuilderStore, type BuilderSelection } from "@/store/new-builder";
import { prepareBuildWhatsApp, type BuildLineInput } from "../actions-whatsapp";

/**
 * Membaca harga rakitan dari katalog dan melaporkan apa yang berubah.
 *
 * Bentuknya sengaja mencerminkan `features/checkout/hooks/use-catalog-pricing.ts`
 * (dipakai `/cart` dan `/checkout`): baca sekali saat terpasang, `refresh()`
 * untuk membaca ulang saat tombol ditekan. Dibuat terpisah — bukan
 * menggeneralisasi hook itu — karena keduanya memanggil server action yang
 * berbeda bentuk hasilnya (`cartItemId` + varian di keranjang, `productId`
 * polos di rakitan), dan jalur checkout sudah terbukti; menyatukannya berarti
 * menyentuh jalur uang demi keseragaman internal.
 *
 * Keduanya tetap bermuara ke `priceCartFromCatalog` yang sama, jadi angka yang
 * tampil di keranjang dan di panel rakitan tidak akan pernah berbeda aturannya.
 *
 * Sejak 7 Desember 2026 `pc-builder-storage` (localStorage) tidak lagi
 * menyimpan harga sama sekali — pilihan yang dipulihkan dari sana bertanda
 * `unpriced`. Yang dikirim ke server hanya id, kuantitas, dan label langkah.
 * Lihat CLAUDE.md §2.7 dan docs/05-data-fetching.md §45.
 */

export type BuilderPricing = {
  /** Total katalog, HANYA dari komponen yang masih tersedia. */
  total: number;
  /** Harga satuan katalog per id produk. */
  unitPriceByProductId: Record<number, number>;
  /** Harga normal katalog per id produk — hanya untuk coretan "sebelum diskon". */
  regularUnitPriceByProductId: Record<number, number>;
  /** Id komponen yang sudah tidak terbit di katalog. */
  unavailableProductIds: number[];
  /**
   * Selisih terhadap angka yang sudah dilihat pelanggan di sesi ini: hasil
   * pembacaan katalog sebelumnya, atau harga kartu saat komponen dipilih.
   */
  changes: Array<{
    productId: number;
    name: string;
    oldUnitPrice: number;
    newUnitPrice: number;
  }>;
  waUrl: string;
};

/** Bentuk baris yang dikirim ke server — tanpa harga, sesuai §2.7. */
function toInput(
  steps: { id: string; name: string }[],
  selections: Record<string, BuilderSelection[]>,
): BuildLineInput[] {
  return steps.flatMap((step) => {
    const stepSels = selections[step.id];
    if (!Array.isArray(stepSels)) return [];
    return stepSels.map((sel) => ({
      productId: Number(sel.product.id),
      quantity: sel.quantity,
      stepName: step.name,
    }));
  });
}

type Options = {
  /**
   * Baca katalog sekali saat komponen terpasang, lalu lagi setiap kali
   * pelanggan kembali ke tab ini (maks. sekali per menit).
   */
  auto?: boolean;
};

export function useBuilderCatalogPricing({ auto = false }: Options = {}) {
  const [pricing, setPricing] = useState<BuilderPricing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Harga katalog terakhir per id produk — memori sesi saja, tidak disimpan. */
  const lastSeenRef = useRef(new Map<number, number>());

  /**
   * State builder dibaca lewat `getState()` DI DALAM `refresh`, bukan lewat
   * `useNewBuilderStore(...)` di badan hook.
   *
   * Kalau berlangganan, setiap penambahan/penghapusan komponen membuat hook ini
   * render ulang, dan `refresh` yang bergantung padanya berganti identitas —
   * yang pada gilirannya bisa membangunkan efek auto di bawah. Panel ini hidup
   * di halaman tempat orang mengganti komponen berkali-kali; satu kueri per
   * penggantian akan menghabiskan kuota 500 koneksi/jam Hostinger dengan cepat.
   *
   * `refresh` karena itu punya daftar dependensi kosong dan identitasnya tetap
   * seumur hidup komponen.
   */
  const refresh = useCallback(async (): Promise<BuilderPricing | null> => {
    const { steps, selections } = useNewBuilderStore.getState();
    const lines = toInput(steps, selections);

    if (lines.length === 0) {
      setPricing(null);
      return null;
    }

    setLoading(true);
    setError(null);
    try {
      const hasil = await prepareBuildWhatsApp(lines);
      if (!hasil.ok && hasil.reason === "all-unavailable") {
        // Jawaban yang sah: semua komponennya sudah tidak terbit. Dicatat
        // begitu supaya tiap baris menampilkan "tidak tersedia", bukan
        // placeholder yang menunggu selamanya.
        const kosong: BuilderPricing = {
          total: 0,
          unitPriceByProductId: {},
          regularUnitPriceByProductId: {},
          unavailableProductIds: lines.map((l) => l.productId),
          changes: [],
          waUrl: "",
        };
        setPricing(kosong);
        return kosong;
      }
      if (!hasil.ok) {
        setError(
          hasil.reason === "no-store"
            ? "Nomor WhatsApp CS belum tersedia."
            : "Belum ada komponen yang dipilih.",
        );
        return null;
      }

      // Selisih dihitung di sini — server tidak tahu angka mana yang sedang
      // dilihat pelanggan. Pembandingnya angka katalog terakhir di sesi ini,
      // atau harga kartu saat komponen dipilih. Pilihan `unpriced` (dipulihkan
      // dari localStorage) belum pernah menampilkan angka apa pun, jadi tidak
      // ada yang "berubah" baginya.
      const lastSeen = lastSeenRef.current;
      const changes: BuilderPricing["changes"] = [];
      for (const step of steps) {
        const stepSels = selections[step.id];
        if (!Array.isArray(stepSels)) continue;
        for (const sel of stepSels) {
          const id = Number(sel.product.id);
          const baru = hasil.unitPriceByProductId[id];
          if (baru === undefined) continue;
          const lama =
            lastSeen.get(id) ?? (sel.product.unpriced ? undefined : Number(sel.product.price));
          lastSeen.set(id, baru);
          if (lama === undefined || !Number.isFinite(lama) || lama <= 0) continue;
          if (baru === lama) continue;
          changes.push({
            productId: id,
            name: sel.product.name,
            oldUnitPrice: lama,
            newUnitPrice: baru,
          });
        }
      }

      const hasilPricing: BuilderPricing = {
        total: hasil.total,
        unitPriceByProductId: hasil.unitPriceByProductId,
        regularUnitPriceByProductId: hasil.regularUnitPriceByProductId,
        unavailableProductIds: hasil.unavailableProductIds,
        changes,
        waUrl: hasil.waUrl,
      };

      setPricing(hasilPricing);
      return hasilPricing;
    } catch {
      setError("Gagal memeriksa harga. Coba muat ulang halaman.");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * TEPAT SEKALI seumur hidup komponen, saat rakitan sudah ter-hydrate dan
   * berisi sesuatu.
   *
   * `adaIsi` dibaca lewat selector supaya efek ini bangun saat hydration
   * localStorage selesai (isi berubah dari kosong ke terisi). Setelah `sudahJalan`
   * menyala, tidak ada jalan untuk memicunya lagi — termasuk saat pelanggan
   * mengganti komponen, yang justru paling sering terjadi di halaman ini.
   *
   * Pembacaan ulang berikutnya lewat `refresh()` eksplisit (tombol
   * Konsultasi) dan saat pelanggan kembali ke tab ini — lihat di bawah.
   */
  const adaIsi = useNewBuilderStore(
    (s) => Object.values(s.selections).some((v) => Array.isArray(v) && v.length > 0),
  );
  const sudahJalan = useRef(false);
  useEffect(() => {
    if (!auto || sudahJalan.current || !adaIsi) return;
    sudahJalan.current = true;
    void refresh();
  }, [auto, adaIsi, refresh]);

  /**
   * Kembali ke tab → baca ulang, paling sering sekali per menit. Tab rakitan
   * sering dibiarkan terbuka berjam-jam sambil membandingkan harga di tempat
   * lain; tanpa ini angkanya tetap angka pagi hari. Sengaja bukan polling —
   * lihat `useOnTabReturn`.
   */
  useOnTabReturn(
    useCallback(() => {
      if (!auto) return;
      const { selections } = useNewBuilderStore.getState();
      const ada = Object.values(selections).some((v) => Array.isArray(v) && v.length > 0);
      if (ada) void refresh();
    }, [auto, refresh]),
  );

  return { pricing, loading, error, refresh };
}
