import {
  toOpeningHoursSpecification,
  type StoreHours,
} from "@/lib/utils/opening-hours";
import { organizationId } from "@/lib/seo/structured-data";
import { normalizePhone } from "./maps";

/**
 * `LocalBusiness` per toko untuk hasil pencarian Google.
 *
 * Dipisah dari komponen supaya bentuknya bisa diperiksa tanpa merender halaman,
 * dan supaya satu-satunya tempat yang menerjemahkan data toko ke schema.org ada
 * di sini — bukan tersebar sebagai objek literal di dalam JSX.
 */

type StoreForSeo = {
  id: string;
  name: string;
  address: string;
  phone: string;
  /** Tautan Google Maps cabang seperti diisi staff (biasanya maps.app.goo.gl). */
  mapsUrl: string;
  googlePlaceId: string | null;
  latitude: number | null;
  longitude: number | null;
  hours: StoreHours[];
  imageUrl: string | null;
};

/**
 * Halaman cabang di Google Maps, untuk `hasMap`.
 *
 * `mapsUrl` yang diisi staff didahulukan: itu tautan yang sama dengan tombol
 * "Petunjuk arah" dan menunjuk profil bisnis cabangnya. Kalau kosong, Place ID
 * dirakit jadi URL Maps resmi. Tanpa keduanya `hasMap` dilewati, bukan diisi
 * pencarian teks yang bisa mendarat di tempat lain.
 */
function toMapUrl(store: StoreForSeo): string | null {
  const mapsUrl = store.mapsUrl.trim();
  if (mapsUrl) return mapsUrl;
  const placeId = store.googlePlaceId?.trim();
  if (placeId) {
    return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`;
  }
  return null;
}

/**
 * Telepon dalam bentuk internasional dengan `+`, seperti yang diminta
 * schema.org. `normalizePhone` sengaja membuang tanda plus karena dibuat untuk
 * wa.me, jadi tanda itu dikembalikan di sini, bukan di sana.
 */
function toE164(phone: string): string {
  const digits = normalizePhone(phone);
  return digits ? `+${digits}` : "";
}

/**
 * Alamat dipecah seadanya: yang tersimpan satu kolom teks bebas, sedangkan
 * `PostalAddress` menuntut bagian-bagian terpisah. Yang bisa dipastikan hanya
 * kota, provinsi, dan negara — sisanya masuk `streetAddress` apa adanya.
 *
 * Menebak nama jalan dan kode pos dari teks bebas justru berbahaya: alamat yang
 * salah pecah lebih buruk daripada alamat yang utuh di satu medan, karena Google
 * memakainya untuk mencocokkan lokasi.
 */
function toPostalAddress(address: string) {
  return {
    "@type": "PostalAddress" as const,
    streetAddress: address,
    addressLocality: "Batam",
    addressRegion: "Kepulauan Riau",
    addressCountry: "ID",
  };
}

export function buildStoreJsonLd(
  store: StoreForSeo,
  siteUrl: string,
): Record<string, unknown> {
  const punyaKoordinat = store.latitude !== null && store.longitude !== null;
  const mapUrl = toMapUrl(store);
  const telephone = toE164(store.phone);

  return {
    "@context": "https://schema.org",
    // Tipe paling sempit yang masih benar. Google memakainya untuk memahami jenis
    // usaha, dan "toko komputer" jauh lebih berguna bagi orang yang mencari
    // "toko komputer Batam" daripada "bisnis lokal" — atau bahkan "toko
    // elektronik", yang juga mencakup kulkas dan mesin cuci.
    //
    // TIDAK ada `aggregateRating` maupun `review` di sini, dan jangan
    // ditambahkan: ulasan yang dikumpulkan dari platform lain melanggar pedoman
    // structured data Google, dan sanksinya menimpa seluruh markup halaman.
    "@type": "ComputerStore",
    "@id": `${siteUrl}/stores#${store.id}`,
    name: store.name,
    url: `${siteUrl}/stores`,
    address: toPostalAddress(store.address),
    ...(telephone && { telephone }),
    ...(mapUrl && { hasMap: mapUrl }),
    // Foto depan toko — properti yang direkomendasikan Google untuk LocalBusiness.
    // Dilewati kalau belum ada, bukan diisi logo: `image` menyatakan tempatnya.
    ...(store.imageUrl && { image: store.imageUrl }),
    ...(punyaKoordinat && {
      geo: {
        "@type": "GeoCoordinates",
        // Angka, bukan objek Decimal — konversinya sudah terjadi di lapisan data
        // (`withHours` di lib/api/stores.ts). Decimal.js akan diserialisasi jadi
        // objek berisi properti internal dan ditolak Google.
        latitude: store.latitude,
        longitude: store.longitude,
      },
    }),
    // Hari tutup tidak muncul sama sekali: schema.org menyatakan tutup lewat
    // ketiadaan entri, dan menulisnya dengan jam kosong justru terbaca sebagai
    // buka tengah malam.
    ...(store.hours.length > 0 && {
      openingHoursSpecification: toOpeningHoursSpecification(store.hours),
    }),
    parentOrganization: { "@id": organizationId(siteUrl) },
  };
}
