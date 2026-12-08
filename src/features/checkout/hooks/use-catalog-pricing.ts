"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useOnTabReturn } from "@/hooks/use-on-tab-return";
import { createCartPricer, type CartPricer } from "@/lib/cart/grouping";
import { useCartStore, type CartItem } from "@/store/cart";
import { prepareCheckoutWhatsApp, type PrepareCheckoutResult } from "../actions";

/**
 * Harga keranjang dari katalog — SATU-SATUNYA sumber angka rupiah di panel
 * keranjang, `/cart`, dan `/checkout`.
 *
 * Sejak 7 Desember 2026 keranjang tidak menyimpan harga sama sekali (lihat
 * `store/cart.ts`). Hook ini yang mengisinya, dan `pricer` yang menerjemahkan
 * hasilnya untuk tampilan — termasuk keadaan "belum diketahui" yang digambar
 * sebagai placeholder, bukan diganti angka lain.
 *
 * ## Kapan server ditanya
 *
 * | Saat | Kenapa |
 * |---|---|
 * | halaman dibuka (`auto`) | angka pertama |
 * | ada barang yang belum pernah ditanya (`auto`) | barang baru masuk setelah pembacaan terakhir — tanpa ini ia menunggu selamanya |
 * | kembali ke tab, maks. sekali per menit (`auto`) | tab yang dibiarkan terbuka tidak terus menampilkan harga lama |
 * | `refresh()` eksplisit | panel keranjang dibuka, tombol WhatsApp |
 *
 * Mengubah KUANTITAS tidak memicu apa pun: harga satuan tidak berubah karenanya,
 * dan satu kueri per tekanan tombol akan menghabiskan kuota koneksi Hostinger
 * (500/jam).
 *
 * ## "Harga berubah" dibandingkan dengan apa
 *
 * Dengan angka server TERAKHIR yang sudah dilihat pelanggan di sesi ini
 * (`lastSeenRef`, hanya di memori). Bukan lagi dengan angka di localStorage —
 * angka itu sudah tidak ada, dan memang tidak pernah bisa dipercaya.
 */

export type CatalogPricing = {
  total: number;
  /** Harga satuan katalog, dikunci `CartItem.id`. */
  unitPriceByCartItemId: Record<string, number>;
  /** Id baris keranjang yang produknya sudah tidak terbit. */
  unavailableCartItemIds: string[];
  /** Potongan paket PC Prebuild per paket menurut konfigurasi, dikunci `bundle.key`. */
  bundleDiscountByKey: Record<string, number>;
  /** Selisih terhadap angka server yang terakhir dilihat di sesi ini. */
  changes: Array<{
    cartItemId: string;
    name: string;
    oldUnitPrice: number;
    newUnitPrice: number;
  }>;
  waUrl: string;
  summarised: boolean;
};

/**
 * Bentuk baris yang dikirim ke server. `displayedUnitPrice` diisi angka server
 * terakhir yang sudah tampil — hanya untuk mendeteksi perubahan, tidak pernah
 * untuk menghitung (`prepareCheckoutWhatsApp`). Belum pernah tampil = tidak
 * dikirim.
 */
export function toCheckoutInput(items: CartItem[], lastSeen?: Map<string, number>) {
  return items.map((i) => {
    const terlihat = lastSeen?.get(i.id);
    return {
      cartItemId: i.id,
      productId: i.productId,
      quantity: i.quantity,
      ...(terlihat !== undefined ? { displayedUnitPrice: terlihat } : {}),
      displayedName: i.variationLabel ? `${i.name} (${i.variationLabel})` : i.name,
      // Keterangan paket ikut dikirim supaya pesan ke CS menulis rakitan sebagai
      // satu blok bernama. Ia tidak menyentuh harga sama sekali — harga tetap
      // dibaca ulang per produk di server.
      ...(i.bundle
        ? {
            bundleKey: i.bundle.key,
            bundlePresetId: i.bundle.presetId,
            bundleName: i.bundle.name,
            bundleQuantity: i.bundle.quantity,
          }
        : {}),
    };
  });
}

type Options = {
  /**
   * Baca otomatis: saat terpasang, saat ada barang yang belum pernah ditanya,
   * dan saat kembali ke tab. Panel keranjang di header TIDAK memakainya — ia
   * terpasang di setiap halaman, jadi ia membaca saat panelnya dibuka.
   */
  auto?: boolean;
  /** Batasi ke barang tertentu; default seluruh isi keranjang. */
  filter?: (item: CartItem) => boolean;
};

export function useCatalogPricing({ auto = false, filter }: Options = {}) {
  const items = useCartStore((s) => s.items);
  const [pricing, setPricing] = useState<CatalogPricing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = filter ? items.filter(filter) : items;

  /**
   * Disimpan di ref supaya `refresh` tidak berubah identitasnya setiap render —
   * tanpa ini, efek auto di bawah akan berjalan berulang tanpa henti.
   *
   * Ditulis di dalam efek, bukan saat render: menulis ref selagi merender
   * dilarang React dan bisa menyimpan nilai dari render yang akhirnya dibuang.
   */
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  });

  /** Angka server terakhir per baris keranjang — memori sesi saja, tidak disimpan. */
  const lastSeenRef = useRef(new Map<string, number>());

  /** Terima hasil pembacaan katalog, dari `refresh` maupun dari tombol WhatsApp. */
  const adopt = useCallback(
    (hasil: Extract<PrepareCheckoutResult, { ok: true }>, current: CartItem[]): CatalogPricing => {
      const lastSeen = lastSeenRef.current;
      const changes: CatalogPricing["changes"] = [];
      for (const item of current) {
        const baru = hasil.unitPriceByCartItemId[item.id];
        if (baru === undefined) continue;
        const lama = lastSeen.get(item.id);
        if (lama !== undefined && lama !== baru) {
          changes.push({ cartItemId: item.id, name: item.name, oldUnitPrice: lama, newUnitPrice: baru });
        }
        lastSeen.set(item.id, baru);
      }

      const hasilPricing: CatalogPricing = {
        total: hasil.total,
        unitPriceByCartItemId: hasil.unitPriceByCartItemId,
        unavailableCartItemIds: hasil.unavailableCartItemIds,
        bundleDiscountByKey: hasil.bundleDiscountByKey,
        changes,
        waUrl: hasil.waUrl,
        summarised: hasil.summarised,
      };
      setPricing(hasilPricing);
      setError(null);
      return hasilPricing;
    },
    [],
  );

  const refresh = useCallback(async (): Promise<CatalogPricing | null> => {
    const current = targetRef.current;
    if (current.length === 0) {
      setPricing(null);
      return null;
    }

    setLoading(true);
    setError(null);
    try {
      const hasil = await prepareCheckoutWhatsApp(toCheckoutInput(current, lastSeenRef.current));
      if (!hasil.ok && hasil.reason === "all-unavailable") {
        // Jawaban yang sah, bukan kegagalan: SEMUA barangnya sudah tidak
        // terbit. Dicatat begitu supaya tiap baris menampilkan "tidak
        // tersedia" — tanpa ini harganya menunggu sebagai placeholder
        // selamanya, karena keranjang tidak lagi menyimpan angka cadangan.
        const kosong: CatalogPricing = {
          total: 0,
          unitPriceByCartItemId: {},
          unavailableCartItemIds: current.map((i) => i.id),
          bundleDiscountByKey: {},
          changes: [],
          waUrl: "",
          summarised: false,
        };
        setPricing(kosong);
        return kosong;
      }
      if (!hasil.ok) {
        setError(
          hasil.reason === "no-store" ? "Nomor WhatsApp CS belum tersedia." : "Keranjang kosong.",
        );
        return null;
      }
      return adopt(hasil, current);
    } catch {
      setError("Gagal memuat harga. Periksa koneksi lalu coba lagi.");
      return null;
    } finally {
      setLoading(false);
    }
  }, [adopt]);

  /**
   * Barang yang belum pernah ditanya — dikunci daftar id-nya, bukan isinya.
   *
   * Satu daftar yang sama hanya dicoba SEKALI secara otomatis
   * (`kunciTerakhirDicoba`). Pembacaan yang gagal tidak diulang tanpa henti —
   * pelanggan memakai tombol "Coba lagi" di tampilan, atau kembali ke tab.
   * Barang yang masuk SELAGI pembacaan berjalan mengubah daftarnya, jadi ia
   * tetap ditanya begitu pembacaan itu selesai.
   */
  const kunciTerakhirDicoba = useRef<string | null>(null);
  const belumDitanya = target
    .filter(
      (i) =>
        pricing === null ||
        (pricing.unitPriceByCartItemId[i.id] === undefined &&
          !pricing.unavailableCartItemIds.includes(i.id)),
    )
    .map((i) => i.id)
    .sort()
    .join("|");

  useEffect(() => {
    if (!auto || !belumDitanya || loading) return;
    if (kunciTerakhirDicoba.current === belumDitanya) return;
    kunciTerakhirDicoba.current = belumDitanya;
    void refresh();
  }, [auto, belumDitanya, loading, refresh]);

  useOnTabReturn(
    useCallback(() => {
      if (auto && targetRef.current.length > 0) void refresh();
    }, [auto, refresh]),
  );

  const pricer: CartPricer = useMemo(() => createCartPricer(pricing), [pricing]);

  /** Angka server terakhir yang sudah tampil — untuk tombol WhatsApp. */
  const lastSeen = useCallback(() => lastSeenRef.current, []);

  return { pricing, pricer, loading, error, refresh, adopt, lastSeen };
}
