# PC Prebuild — Paket Rakitan Siap Pakai

> Baca ini sebelum menyentuh apa pun di `/admin/pc-prebuild`, `/pc-prebuild`, atau
> pemuatan preset di `/build-pc`.
>
> Dibangun 19–20 Agustus 2026. Dokumen ini memuat **keputusan beserta alasannya**,
> karena beberapa di antaranya terlihat seperti detail sepele padahal justru
> menahan kerusakan yang sudah pernah terjadi di tempat lain di repo ini.
>
> **Status per 28 Agustus 2026 — lengkap.**
> Panel admin dirombak total 26 Agustus: deck kartu di `/admin/pc-prebuild`,
> editor per paket di `/admin/pc-prebuild/[id]`, daftar game di rutenya sendiri.
> Halaman pelanggan (`/pc-prebuild` dan `/pc-prebuild/[id]`) dibangun ulang
> 28 Agustus — rinciannya di §11, termasuk "Masukkan Keranjang" yang sebelumnya
> tercatat sebagai keputusan yang belum diambil.

---

## 1. Apa ini, dan bukan apa

Paket rakitan yang disusun staff, lalu **dimuat ke wizard PC Builder yang sudah
ada** dan boleh diubah pelanggan sebelum memesan.

Ia **bukan** produk baru di katalog. Tidak ada SKU "Gaming 10 Juta"; yang ada
adalah daftar komponen yang menunjuk produk-produk katalog yang sudah ada.

Alurnya:

```
/admin/pc-prebuild          DECK kartu — satu kartu per paket, satu kartu "+",
        │                   satu kartu Daftar Game. Sakelar Tayang di kepala.
        ├─ /baru            editor paket baru (id dibuat di server)
        ├─ /<id>            EDITOR satu paket, dibaca atas ke bawah:
        │                     1 nama & foto
        │                     2 komponen  (varian, jumlah, multi-barang)
        │                     3 analisis  (AI → matriks FPS → chart berfilter)
        └─ /games           daftar game untuk grid FPS
        ↓
/pc-prebuild                DECK kartu dua sisi — depan: foto + komponen,
        │                   belakang: kecocokan + FPS berfilter
        └─ /<id>            DETAIL: galeri, panel performa, isi paket,
                            bilah aksi (keranjang / ubah rakitan)
        ↓
/build-pc?preset=<id>&pick=…  memuat paket ke wizard
keranjang → /checkout → WhatsApp CS   (paket sebagai satu blok bernama)
```

---

## 2. Bentuk data

**Tidak ada tabel baru.** Seluruhnya satu baris di tabel `settings` dengan kunci
`PC_PREBUILD_CONFIG`, mengikuti pola `PC_BUILDER_CONFIG`.

```ts
{
  enabled: boolean,
  presets: [{
    id: string,
    name: string,
    summary: string,
    images: string[],            // URL R2; yang pertama = foto utama
    order: number,
    category?: "gaming" | "office", // bagian di /pc-prebuild — lihat §18
    slots: [{
      stepId: string,            // menunjuk step di PC_BUILDER_CONFIG
      items: [{                  // terpasang BERSAMAAN — dua NVMe = dua items
        productId: number,       // id INDUK (SIMPLE atau VARIABLE)
        variationId?: number,    // baris VARIATION, kalau induknya bervarian
        quantity: number,
        label?: string,
        alternatives: [{ productId, variationId?, quantity, label? }]
      }]
    }],
    performance?: { … }          // hasil analisis AI — opsional, lihat §9
    discount?: { amount, endsAt } // potongan paket — opsional, lihat §12
  }]
}
```

### `items` dan `alternatives` — dua hal yang sering tertukar

- **`items`** terpasang **bersamaan**. Semuanya ikut dalam rakitan dan ikut
  dalam total. Ini yang membuat "satu NVMe cepat untuk sistem + satu NVMe besar
  untuk data" bisa dinyatakan sama sekali.
- **`alternatives`** adalah pilihan **tukar** untuk satu barang. Pelanggan
  memilih salah satu; barangnya sendiri adalah bawaannya.

Generasi sebelumnya cuma punya `options`, yang artinya "pilihan tukar" — jadi
dua barang sekaligus dalam satu langkah memang tidak bisa dinyatakan.

Sejak 28 Agustus 2026 pilihan tukar bisa dipilih pelanggan langsung di halaman
paket (`ComponentPicker`), dan pilihannya ikut ke dua tempat sekaligus: ke
keranjang, dan ke `?pick=` saat paketnya dibuka di wizard.

### Varian: `productId` induk, `variationId` variannya

Yang menentukan **harga dan stok adalah variannya**, bukan induknya — induk
VARIABLE sering berharga nol. Karena baris VARIATION juga sebuah `Product`, ia
diambil lewat pencarian id yang sama; tidak ada jalur kedua yang harus dijaga.

Yang dikirim ke AI justru **id induknya**: kategori dan nama yang menjelaskan
komponen menempel di induk, sementara baris varian biasanya cuma mengulang nama
induk plus satu nilai atribut dan sering tidak berkategori.

**Pemilih varian ada di barang utama DAN pilihan tukar (16 September 2026).**
Sebelumnya hanya barang utama yang punya; pilihan tukar mengunci `variations[0]`
tanpa cara mengubahnya. Akibatnya bukan sekadar "tidak bisa dipilih": dua
pilihan tukar dari produk yang sama lahir dengan kunci `productId~variationId`
yang kembar, lalu **yang kedua dibuang `rapikanAlternatives` saat menyimpan
tanpa pesan apa pun**. Menawarkan "SSD 1TB atau 2TB" — kasus paling wajar untuk
pilihan tukar — karena itu mustahil dinyatakan.

### Chip varian MULTI-SELECT, dan satu baris per produk (16 September 2026)

Chip varian bukan radio: staff menyalakan **beberapa varian sekaligus**, dan
pelanggan yang memilih salah satunya.

**Ini bukan bentuk data baru.** "Beberapa varian aktif" adalah cara lain membaca
bentuk yang sudah ada: `variationId` milik barangnya, ditambah `alternatives`
yang menunjuk **produk yang sama** dengan `variationId` berbeda. Pelanggan
menerimanya sebagai `options` biasa lewat `toComponent`, jadi tidak ada satu pun
pembaca hilir yang perlu tahu soal pengelompokan ini. Jangan tergoda menambah
`variationIds: number[]` ke `PcPrebuildItem` — itu generasi bentuk keempat untuk
sesuatu yang sudah bisa dinyatakan, dan §2 sudah menjelaskan ongkos hidup
berdampingannya dua bentuk.

Konsekuensinya di panel: **satu baris = satu produk, bukan satu entri
`alternatives`.**

- Chip di baris barang utama mengurus varian produk utama.
- Daftar "Pilihan tukar" hanya berisi **produk lain**, dikelompokkan per produk
  (`AlternativeGroup`). Tiga varian dari satu SSD adalah tiga entri di data,
  tapi satu baris di panel.
- Varian produk utama **tidak** muncul lagi sebagai baris di daftar itu.

Pemisahan ini yang membuat panel tidak punya dua tempat untuk mengubah data yang
sama. Versi yang membiarkan keduanya muncul sempat dipertimbangkan dan ditolak:
varian yang sama tampil sebagai chip aktif *dan* sebagai baris yang bisa dihapus
terpisah, dan menghapus barisnya membuat chip-nya padam sendiri — jenis
kebingungan yang membuat staff berhenti memakai fiturnya.

Aturan yang ditegakkan panel:

- **Bawaan** adalah `variationId` barangnya: yang terpilih duluan di halaman
  pelanggan dan yang dipakai total paket. Dipindah lewat select tersendiri,
  bukan lewat klik kedua pada chip — chip sudah punya satu arti (ditawarkan atau
  tidak), dan menumpuk arti kedua membuat "matikan varian" dan "pindahkan
  bawaan" saling tertukar.
- Mematikan chip bawaan **mempromosikan** varian aktif berikutnya. Tanpa itu
  barangnya kehilangan `variationId` dan harganya jatuh ke harga induk yang
  untuk VARIABLE sering nol.
- **Varian terakhir tidak bisa dimatikan.** Berhenti menawarkan sebuah produk
  adalah tombol hapus tersendiri, bukan efek samping dari mengurangi pilihan.
- Chip mati saat jatah `MAX_ALTERNATIVES_PER_ITEM` habis — jadi maksimal **4
  varian aktif** per barang (1 bawaan + 3 pilihan). Menawarkan lebih dari itu
  berarti menaikkan batasnya, dan batas itu ada supaya halaman paket tidak
  berubah jadi konfigurator (untuk itu sudah ada PC Builder).
- Produk yang baru dipilih mengambil varian pertama yang **belum** terpakai
  (`varianBawaan`), bukan `variations[0]` apa adanya.
- Kelompok yang menunjuk produk yang sama dengan barang utamanya diberi
  peringatan merah, bukan kuning: stok kosong tetap tersimpan, baris kembar
  tidak.

Rumus kunci `productId~variationId` di `slot-board.tsx` adalah **salinan** milik
`config.ts`. Kalau yang di parser berubah, ubah juga di panel — dua rumus
berbeda lebih buruk daripada tidak ada peringatan sama sekali, karena panel akan
menenangkan staff tentang baris yang tetap dibuang.

Daftar game untuk grid FPS TIDAK tinggal di sini melainkan di baris `settings`
sendiri berkunci `PC_PREBUILD_GAMES` — ia satu daftar untuk semua paket, dan
menyimpannya bersama paket berarti menyunting satu nama game ikut menuliskan
ulang seluruh konfigurasi paket. Pola yang sama dipakai `PC_BUILDER_DISPLAY`
terhadap `PC_BUILDER_CONFIG`.

### Dua bentuk masuk, satu bentuk keluar

`parsePrebuildConfig()` menerima bentuk lama **dan** baru, tapi selalu
mengeluarkan bentuk baru:

| Gen | Bentuk | Dibaca jadi |
|---|---|---|
| 1 | `items: [{ stepId, productId, quantity }]` (di level **preset**) | satu slot berisi satu barang |
| 2 | `slots: [{ stepId, options: [...] }]` | `options[0]` jadi barang, sisanya jadi `alternatives`-nya |
| 3 | `slots: [{ stepId, items: [...] }]` | apa adanya |
| — | `image: "…"` (satu URL) | `images: ["…"]` |

Migrasi gen 2 → 3 **wajib** membaca `options[0]` sebagai barang dan sisanya
sebagai pilihan tukar. Membacanya sebagai beberapa barang terpasang akan
**menggandakan komponen** — paket RAM 16/32 GB tiba-tiba berisi dua keping
sekaligus, dan totalnya naik tanpa ada yang mengubah apa pun.

`savePcPrebuildConfig()` menjalankan parser itu **sebelum menulis**, jadi setiap
penyimpanan menormalkan datanya. Tanpa itu, dua bentuk akan hidup berdampingan di
kolom JSON selamanya dan setiap pembaca berikutnya harus tahu keduanya.

**Kalau menambah bentuk lagi nanti, ikuti pola yang sama.** Jangan menulis skrip
migrasi untuk kolom JSON — parser yang toleran lebih murah dan tidak bisa gagal
separuh jalan.

---

## 3. Harga — baca ini sebelum mengubah apa pun

**Preset tidak pernah menyimpan harga.** Isinya hanya `productId`, `variationId`,
dan `quantity`. Satu-satunya rupiah di preset adalah **potongan** paket (§12) —
besar pengurangnya, bukan harga.

Ini keharusan [CLAUDE.md §2.7](../CLAUDE.md), bukan pilihan gaya. Preset yang
menyimpan angka akan menampilkan harga yang benar hari ini dan salah bulan depan
tanpa ada yang menyadarinya — persis yang pernah terjadi pada panel "My Build"
yang membaca harga dari localStorage (diperbaiki di commit `9f45230`).

Ada **tiga lapis** harga, dan bedanya disengaja:

| Kapan | Sumber | Bisa basi? |
|---|---|---|
| Kartu, halaman detail, panel admin | Katalog lewat cache bertag `pc-prebuild-products` | Tidak — disegarkan saat produk diubah |
| Rakitan yang **disimpan** pelanggan | Harga acuan saat disimpan | **Sengaja** — justru itu yang membuat "harga telah berubah" bisa diberitahukan |
| Saat memesan (WhatsApp) | `priceCartFromCatalog`, tanpa cache | Tidak pernah |

Penjumlahan di klien (halaman detail saat pelanggan menukar varian) **boleh**,
karena ia hanya menjumlahkan harga satuan yang dikirim server dari katalog. Yang
dilarang adalah menurunkan harga baru dari rumus — perkalian, persentase,
potongan. Pengamannya tetap di server: `prepareBuildWhatsApp` menghitung ulang
seluruhnya saat memesan.

---

## 4. Batas, dan kenapa segitu

Di [`lib/pc-prebuild/limits.ts`](../src/lib/pc-prebuild/limits.ts) — berkas
terpisah, lihat §7.

| Batas | Nilai | Alasan |
|---|---|---|
| `MAX_ITEMS_PER_SLOT` | 4 | Langkah yang butuh lebih dari empat barang berbeda sebenarnya dua langkah yang tergabung |
| `MAX_ALTERNATIVES_PER_ITEM` | 3 | Tiga barang bercabang × tiga pilihan sudah 27 kombinasi harga di satu halaman |
| `MAX_BRANCHING_ITEMS` | 3 | Lebih dari itu halaman paket berubah jadi konfigurator — dan untuk itu sudah ada PC Builder |
| `MAX_QUANTITY_PER_ITEM` | 10 | Jauh di atas kebutuhan nyata (4 keping RAM, 6 kipas); angkanya ikut ke pesan WhatsApp yang diterima CS |
| `MAX_PREBUILD_IMAGES` | 4 | Satu utama + tiga pendamping: depan, dalam casing, tata kabel, belakang |

Batasnya ditegakkan **di parser**, bukan cuma di UI. Data yang masuk lewat jalur
mana pun tetap patuh. Barang bercabang yang melebihi batas **dikunci ke
bawaannya**, bukan dibuang — paketnya tetap utuh, cuma berhenti bercabang.
Jumlah yang kelewat besar **dijepit**, bukan ditolak.

### Satu batas yang SENGAJA tidak ditegakkan parser: `allowMultiple`

`PcBuilderStepConfig.allowMultiple` menentukan boleh-tidaknya satu langkah diisi
lebih dari satu barang. Panel prebuild mematuhinya dengan **menonaktifkan tombol
"Tambah barang"**. Parser **tidak** ikut menegakkannya, dan itu disengaja:
sakelar itu bisa dimatikan staff kapan saja di `/admin/pc-builder`, dan parser
yang mematuhinya akan diam-diam menghapus komponen dari paket yang sudah
tersusun — perubahan di satu halaman merusak data di halaman lain.

---

## 5. Aturan yang tidak boleh dilanggar

### URL membawa `productId`, BUKAN indeks

Pilihan varian dibawa ke wizard sebagai `?pick=<stepId>:<productId>,…`.

Indeks akan berkhianat diam-diam: begitu staff mengurutkan ulang atau menghapus
satu pilihan di panel admin, setiap tautan yang sudah tersebar lewat WhatsApp
menunjuk produk lain. Pelanggan membuka tautan "RAM 32GB" minggu depan dan
mendapat 16GB — tanpa error, tanpa ada yang tahu.

**Yang dibawa adalah `optionId` — id VARIAN kalau pilihannya bervarian, bukan
`productId` induk (diperbaiki 17 September 2026).** Sejak chip varian
multi-select (§2), "SSD 1TB atau 2TB" adalah dua pilihan dengan induk yang sama.
Selama pilihan dikenali lewat `productId`, halaman paket menyalakan kedua tombol
sekaligus, keranjang selalu menerima varian pertama, dan "Ubah Rakitan" memuat
varian pertama juga — pelanggan memilih 2TB dan memesan 1TB tanpa tanda apa pun.

Satu fungsi yang menentukannya: `optionId()` di
`features/pc-prebuild/lib/selection.ts`, dipakai `ComponentPicker`, pilihan di
halaman paket, `?pick=`, dan kunci bundle keranjang. Id varian adalah id baris
`Product` sendiri, jadi tidak mungkin bertabrakan dengan id produk lain.

Tautan lama yang membawa `productId` induk tetap dibaca: `/build-pc` dan
`selectionFromPick()` mencocokkan `optionId` lebih dulu, lalu `productId` — yang
jatuh ke varian pertama produk itu, sama seperti perilaku sebelumnya.

Saat memuat: `productId` yang **tidak ada** di daftar pilihan slot itu **jatuh ke
bawaan**, bukan dipaksakan masuk.

### Bawaan, produk hilang, dan stok

- Bawaan = pilihan **pertama**.
- Kalau produk bawaan **dihapus dari katalog**, bawaan jatuh ke pilihan tersedia
  berikutnya — bukan menampilkan slot rusak.
- Kalau **semua** pilihan di slot itu hilang, slot ditandai dan totalnya diberi
  label "(sebagian)". Tidak disembunyikan: menyembunyikannya membuat staff
  mengira paketnya masih utuh, dan pelanggan melihat total yang tidak menjelaskan
  kenapa lebih murah.
- **Stok kosong TIDAK memindahkan bawaan.** Tetap pilihan pertama, ditandai,
  tetap bisa dipilih — pelanggan bisa menukarnya di wizard. Bawaan yang berpindah
  sendiri karena stok membuat staff melihat paket yang berbeda dari yang ia susun.

### Sakelar mati bukan berarti terhapus

`enabled: false` → `/pc-prebuild` melempar ke `/build-pc`, tautan menu tidak
dirender, `?preset=` diabaikan. **Presetnya tetap tersimpan.** Pola yang sama
dipakai `REGISTER_MANUAL_ENABLED`.

Bawaannya `false`. Lingkungan yang belum pernah menyimpan konfigurasi tidak boleh
diam-diam menerbitkan halaman berisi paket kosong.

### Memuat preset ke wizard: muat kalau kosong, tanya kalau ada isinya

Store builder menyimpan rakitan di localStorage. Menimpanya diam-diam berarti
membuang pekerjaan orang tanpa peringatan; selalu bertanya berarti menambah
dialog pada jalur yang seharusnya satu klik.

Pemuatannya **wajib menunggu `mounted`**. Isi store baru terbaca setelah hydration
Zustand persist selesai — sebelum itu store selalu terlihat kosong, dan rakitan
pelanggan tertimpa tanpa sempat ditanya.

---

## 6. Foto

Diunggah ke **Cloudflare R2** lewat `POST /api/admin/media` — satu-satunya jalur
unggah foto di project ini (CLAUDE.md §2.2). Dikompres dulu di browser.

Beda dari form produk, unggahannya terjadi **saat foto dipilih**, bukan ditahan
sampai "Simpan". Form produk menahannya karena staff sering menambah lalu
membatalkan banyak gambar sekaligus sehingga R2 penuh berkas yatim; di sini
jumlahnya sedikit, dan menahannya membuat pratinjaunya hilang setiap kali panel
dirender ulang. **Konsekuensinya diterima:** foto yang diunggah lalu dihapus
meninggalkan berkas tak terpakai di R2.

Foto **opsional**. Paket tanpa foto tetap tampil dengan daftar komponen berikon.
Ikonnya dicocokkan dari **nama langkah** (`Cpu`, `CircuitBoard`, `MemoryStick`,
…), bukan satu ikon seragam untuk semua — ikon identik di setiap baris bukan
informasi, cuma pengisi ruang.

---

## 7. Empat jebakan teknis yang sudah menggigit

**1. `limits.ts` terpisah dari `config.ts`, dan itu wajib.**
Panel admin adalah Client Component. Mengimpor **nilai** dari `config.ts`
menyeret `getPrisma()` ke bundle browser dan menggagalkan build Turbopack.
Mengimpor **tipe** aman karena terhapus saat kompilasi. `limits.ts` tidak
mengimpor apa pun.

**2. Jangan impor `type` dari berkas `"use server"`.**
Turbopack memperlakukan setiap export di dalamnya sebagai server action —
termasuk `export type`. Build gagal dengan "Export … doesn't exist in target
module". Deklarasikan ulang tipenya di pemanggil. Berlaku untuk
`actions-whatsapp.ts` dan `actions-save.ts`.

**3. Produk bervarian: dua jalur query, satu aturan.**
Wizard PC Builder dulu MENGUNCI `type: "SIMPLE"` karena belum punya UI untuk
memilih varian. Sejak 31 Agustus 2026 kunci itu dibuka bersamaan dengan
hadirnya `features/builder/components/variation-picker-dialog.tsx`: kartu
produk VARIABLE membuka pemilih varian, dan yang masuk rakitan adalah baris
VARIATION-nya (lihat catatan di bawah). `fetchBuilderProducts` dan
[`lib/pc-prebuild/products.ts`](../src/lib/pc-prebuild/products.ts) sekarang
menyaring hal yang sama (`type: { in: ["SIMPLE", "VARIABLE"] }`) — yang
membedakan tinggal pemakainya: satu melayani pelanggan lengkap dengan sakelar
tampilan stok, satu melayani panel admin.

**Yang TIDAK boleh diubah:** produk VARIABLE tidak boleh masuk rakitan tanpa
varian, di sisi mana pun. Harga induknya sering nol dan bukan harga barang mana
pun. Kalau pemilih variannya suatu hari dibongkar, kunci `SIMPLE` harus
kembali bersamanya — keduanya satu paket.

Perhatikan juga bahwa induk VARIABLE sering berharga nol, jadi KEDUA query
harus punya cabang `OR` khusus untuk induk yang variannya berharga; tanpa itu
seluruh produk bervarian hilang dari daftar.

**Id yang masuk rakitan adalah id baris VARIATION, bukan id induk.** Baris
varian juga sebuah `Product` dengan harga, stok, dan SKU sendiri, jadi seluruh
jalur hilir — `priceCartFromCatalog`, `/build-pc/print`, `recordPcBuildQuote`,
`SavedPcBuild` — memperlakukannya sebagai produk biasa dan tidak perlu tahu apa
pun soal varian. Yang dilaporkan terpisah hanyalah `parentName` dan
`variationLabel`, untuk ditampilkan; aturan penyusunan labelnya ada di
[`lib/utils/variation.ts`](../src/lib/utils/variation.ts).

**4. `product.id` internal, BUKAN `wooId`.**
`fetchBuilderProducts` mengembalikan `id: p.id`, dan itulah yang masuk ke store
wizard — jadi preset memakai kunci yang sama. Tapi `getProductById()` di
`lib/api/woocommerce/products.ts` justru mencari lewat `wooId`. Dua kunci hidup
berdampingan di repo ini; memakai yang keliru menghasilkan "produk tidak
ditemukan" yang membingungkan.

> **`tsc --noEmit` tidak menangkap nomor 1 dan 2.** Hanya `next build` yang
> menangkapnya. Jalankan build sebelum commit kalau menyentuh berkas ini.

---

## 8. Cache

| Tag | Isi | Disegarkan oleh |
|---|---|---|
| `pc-prebuild-config` | Konfigurasi paket (termasuk hasil analisis performa) | `savePcPrebuildConfig()` |
| `pc-prebuild-products` | Harga & stok komponen | `invalidateProductCaches()` — helper terpusat yang dipakai SEMUA jalur perubahan produk |
| `pc-prebuild-games` | Daftar game grid FPS | `savePcPrebuildGames()` |

`revalidateTag`, **bukan** `revalidatePath`. Alasannya sama seperti di
`pc-builder/actions.ts`: halaman yang memegang entri invalidasi path sendiri
berhenti ikut tersegarkan oleh `revalidatePath("/", "layout")` milik tema —
gejalanya, mengganti tema terlihat di seluruh situs kecuali di halaman itu.

---

## 9. Analisis performa (Groq)

Ditambahkan 24 Agustus 2026. Satu klik di panel admin mengirim komponen paket
ke Groq, dan hasilnya jadi panel "Estimasi Performa" di halaman paket: kelas
resolusi, kecocokan per use case, estimasi FPS per game, keseimbangan CPU/GPU,
dan saran upgrade.

```
/admin/pc-prebuild/<id>  →  "Analisis dengan AI"  →  ConfirmDialog
        ↓                                             (menyebut jumlah sel
        ↓                                              yang akan dihitung)
POST /api/admin/pc-prebuild-performance      (requireAuth)
        └─ SATU panggilan  openai/gpt-oss-120b
             kelas resolusi + kecocokan use case + matriks FPS + bottleneck
        ↓
hasil masuk sebagai DRAF di state editor     (published: false)
        ↓  staff menyunting angka bila perlu, lalu menyalakan "Tampilkan ke pelanggan"
"Simpan"  →  tersimpan di dalam presetnya    (PC_PREBUILD_CONFIG)
```

### Angka FPS berjangkar pada tabel acuan (28 Agustus 2026)

Empat hari pertama fitur ini, angka FPS murni ingatan model atas nama produk.
Dua akibatnya sama buruknya: melesetnya bisa berkali lipat, dan dua kali hitung
pada paket sekelas menghasilkan skala yang berbeda — sehingga tidak ada angka
yang punya alasan untuk dipercaya.

Sekarang model bekerja dari tiga penambat:

1. **Spesifikasi terurai** — [`hardware-specs.ts`](../src/lib/pc-prebuild/hardware-specs.ts)
   mengubah `"VGA GEFORCE RTX 4060 EAGLE OC 8GB"` jadi `RTX 4060, VRAM 8GB`.
   Ini juga yang membuat `32GB (2x16GB)` akhirnya terbaca sebagai dual channel,
   dan kuantitas ikut dihitung — dua keping "8GB DDR4" adalah 16GB dual
   channel, bukan 8GB single channel.
2. **Tabel acuan** — [`performance-reference.ts`](../src/lib/pc-prebuild/performance-reference.ts):
   tangga GPU pada 1080p Medium, **bobot per game**, plafon prosesor, batas
   VRAM/RAM, penskalaan antar sel. Sengaja berupa RENTANG, bukan angka tunggal:
   angka tunggal mengundang model menyalinnya bulat-bulat — cacat yang persis
   pernah terjadi di endpoint ini lewat contoh JSON.
3. **Pemeriksa kewajaran** — [`fps-plausibility.ts`](../src/lib/pc-prebuild/fps-plausibility.ts)
   menandai urutan sel yang terbalik, sel kosong, rasio 1% low yang mustahil,
   dan **angka yang seragam antar game**. Ia **menandai, tidak memperbaiki**:
   membetulkan urutan otomatis akan menyembunyikan bahwa modelnya sedang
   keliru. Peringatannya juga tidak memblokir penyimpanan — peringatan yang
   memblokir mendorong orang mengarang angka supaya lolos.

   Pemeriksaan **lintas-game** ditambahkan setelah cacat bobot di atas lolos
   sepenuhnya dari pemeriksaan per-game: tiap sel-nya wajar, urutannya benar,
   rasio 1% low-nya benar. Yang menyingkapnya hanya membandingkan antar game —
   tiga game atau lebih berangka sama persis, atau sebaran seluruh daftar di
   bawah 1,5x. Temuan lintas-game sengaja didahulukan dalam daftar supaya tidak
   terpotong `MAX_WARNINGS` pada matriks yang justru paling bermasalah.

**Tabelnya ALAT PERIKSA, bukan resep — dan itu koreksi atas percobaan kedua.**
Versi kedua (28 Agustus 2026) menyuruh model menurunkan angka lewat rantai:
titik GPU × bobot game × penskalaan resolusi × penskalaan setelan, lalu
dijepit plafon prosesor. Lima langkah, masing-masing punya rentang — dan
rentang yang bertumpuk membuat ujung bawah dan ujung atas rantai berjarak tiga
kali lipat untuk sel yang sama. Dua-duanya "sah" menurut tabel, jadi tabel yang
seharusnya menambatkan justru **melebarkan** ruang jawaban. Hasilnya dilaporkan
lebih buruk daripada sebelum tabel ada.

Yang terlewat: model sudah tahu RTX 4060 di Valorant kira-kira berapa — itu
angka yang banyak dibahas publik. Rantai perkalian membuang pengetahuan itu dan
menggantinya dengan galat yang menumpuk.

Urutannya sekarang dibalik: **model menjawab per game dari pengetahuannya, lalu
memeriksa jawabannya terhadap batas.** Yang jelas keluar batas diperbaiki; beda
tipis mengikuti perkiraan model, karena batasnya sendiri kasar. Jangan
mengembalikannya jadi rumus.

**Berat per game — jangan dihapus.** Percobaan pertama tabel acuan (28 Agustus
2026) hanya memberi SATU angka per GPU untuk "game AAA", tanpa keterangan bahwa
Valorant jauh lebih ringan daripada Red Dead Redemption 2. Hasilnya seluruh
game keluar dengan angka yang nyaris sama — Roblox disamakan dengan Apex
Legends. Yang memperbaikinya dua hal sekaligus:

- Angka TITIK PERIKSA GPU bermakna **game AAA berat**, bukan
  rata-rata semua game. Ia lantai terberat, bukan titik tengah.
- Bobot ditempelkan **ke baris game-nya sendiri** di `DAFTAR GAME`, bukan cuma
  tersedia sebagai daftar kelas terpisah. Daftar terpisah terbukti dibaca model
  sebagai keterangan lalu diabaikan; bobot yang menempel di baris yang sedang
  dikerjakan jauh lebih sulit dilewati.

Pencocokannya lewat **kata kunci pada nama, bukan id** (`gameWeightHint`) —
daftar game diatur staff dan id-nya hasil `slugifyGameId` dari nama yang mereka
ketik, jadi "Apex Legends Season 20" tetap mendapat bobot Apex. Game yang tidak
dikenali **tidak diberi bobot bawaan**: menambal dengan berat "sama" justru
mengembalikan cacat yang sedang diperbaiki, karena itu kelas terberat.

**Plafon prosesor, bukan pengurang persen.** Prosesor tidak memotong FPS dalam
persen, ia memasang batas atas: `fps = min(kemampuanGPU, plafonCPU)`. Bedanya
nyata — pada RTX 4060 dengan prosesor kelas bawah, di 1440p prosesornya tidak
merugikan sama sekali, sementara di 720p ia memotong lebih dari separuh. Satu
angka persen tidak mungkin benar di dua ujung itu sekaligus.

Konsekuensi yang **disengaja**: pada game esports dengan prosesor menengah ke
bawah, angka 720p dan 1080p bisa hampir sama. Itu jawaban yang benar, dan
`ORDER_TOLERANCE` di pemeriksa kewajaran sengaja memberi ruang untuk itu.

**Ini tetap perkiraan, bukan pengukuran.** Tabel acuannya rangkuman benchmark
publik, bukan hasil ukur HNS atas unit yang dijualnya. Kalau suatu hari teknisi
mengukur rakitan sungguhan, angka ukur itu masuk ke `performance-reference.ts`
dan seluruh analisis berikutnya ikut terkalibrasi ulang.

### Matriks FPS: 3 resolusi × 3 setelan

Sejak 26 Agustus 2026 estimasi FPS bukan lagi satu patokan tetap 1080p,
melainkan **matriks**: `PREBUILD_FPS_RESOLUTIONS` (720p/1080p/1440p) ×
`PREBUILD_FPS_QUALITIES` (Low/Medium/High) — sembilan sel per game. Chart di
panel admin memfilter dua sumbu itu.

Sumbunya **tetap**, bukan dikarang model per paket, jadi angka antar paket tetap
bisa dibandingkan. 4K sengaja tidak masuk: pada paket yang sanggup 4K angkanya
sudah bisa disimpulkan dari 1440p, dan tiap kombinasi tambahan mengalikan jumlah
angka yang harus dikeluarkan model untuk SETIAP game. "Ultra" juga tidak jadi
sumbu matriks (ia tetap sah sebagai vonis kelas paket) dengan alasan yang sama.

**Skala batang di chart TETAP** terhadap FPS tertinggi seluruh matriks, bukan
terhadap yang tertinggi pada filter yang sedang aktif. Kalau skalanya ikut
berubah, berpindah dari "1440p High" ke "720p Low" menampilkan batang sepanjang
yang sama padahal angkanya berlipat — justru perubahan panjang itulah gunanya
filter ini.

**Sel kosong ≠ nol.** Kombinasi yang tidak dihitung model ditandai "—", bukan
batang nol. Batang nol berarti "tidak sanggup menjalankan", pernyataan yang
sama sekali berbeda dari "tidak ditanyakan".

Data lama tanpa bidang `resolution` dibaca sebagai **1080p** (patokan versi
pertama), dan `quality: "Ultra"` jatuh ke `"High"` — bukan dibuang, karena
membuang barisnya berarti kehilangan angka yang sudah pernah dihitung.

### Saran upgrade DIBUANG — jangan ditambahkan kembali

Versi 24–26 Agustus 2026 sempat punya daftar saran upgrade, lengkap dengan
produk pengganti yang dipilih AI dari katalog lewat panggilan Groq kedua
(`openai/gpt-oss-20b`). **Seluruhnya dibuang 26 Agustus 2026** atas keputusan
pemilik produk.

Alasannya bukan teknis: yang mengunggah produk di HNS sudah berkompeten menilai
kelas komponen, jadi saran mesin di atas penilaian mereka tidak menambah apa
pun — sementara saran yang meleset tetap harus ditolak CS di depan pelanggan.
Fitur yang akurasinya tidak bisa dijamin dan gunanya tipis lebih baik tidak ada
daripada ada dengan peringatan.

Yang ikut terhapus: panggilan Groq kedua, `getUpgradeCandidates()`,
`MAX_UPGRADE_CANDIDATES`, `UPGRADE_CANDIDATE_POOL`, dan tipe
`PrebuildUpgrade`/`PrebuildUpgradeCandidate`. Endpoint sekarang **satu
panggilan, satu model**.

### `bottleneck` UNTUK PANEL ADMIN SAJA

Tetap dihitung dan tetap tersimpan, tapi **halaman pelanggan tidak boleh
merendernya** (keputusan yang sama, 26 Agustus 2026). Bagi pembeli, "CPU 78 /
GPU 91" bukan informasi yang bisa ditindaklanjuti, dan angka yang terbaca
seperti nilai rapor justru membuat paket yang sehat terlihat cacat. Bagi staff
yang sedang menyusun paket, ia justru penanda paling cepat bahwa ada komponen
yang menahan yang lain.

Ditandai di **tiga** tempat supaya tidak terlewat: tipe `PrebuildPerformance`,
badge "Khusus admin" di panel, dan komentar di halaman pelanggan yang masih
placeholder.

### Pilihan tukar TIDAK ikut dianalisis

Yang dibaca analisis adalah **bawaan** tiap barang — barang itu sendiri, bukan
`alternatives`-nya. Paket dengan prosesor bercabang karena itu punya satu angka
FPS yang hanya berlaku untuk prosesor bawaannya.

Menghitung seluruh kombinasi berarti satu panggilan AI per kombinasi (2 CPU × 2
RAM = 4 panggilan untuk satu paket), dan itu belum dibuat. Batasnya **ditandai
di panel** begitu ada barang bercabang, bukan dibiarkan tersirat — staff yang
tidak tahu akan mengira angkanya berlaku untuk semua pilihan.


### Katalognya TERTUTUP — AI memilih, tidak mengarang

Use case (7), tingkatan resolusi (5), setelan grafis (4), dan sumbu matriks FPS
(3 resolusi × 3 setelan) adalah daftar tetap di [`lib/pc-prebuild/performance.ts`](../src/lib/pc-prebuild/performance.ts).
AI hanya memilih dari daftar itu; id yang tidak dikenal **dibuang parser**.

Kalau labelnya boleh dikarang tiap kali dihitung, dua paket sekelas bisa
berbunyi "1440p Ultra" dan "QHD High", atau "Gaming Kompetitif" dan "Esports".
Pelanggan berhenti bisa membandingkan paket, dan flag di kartu kehilangan
artinya sebagai penanda.

### Sidik jari: yang diberi tahu STAFF, bukan pelanggan (direvisi 16 Sep 2026)

Setiap hasil menyimpan `fingerprint` — sidik jari komponen paket, dihitung
`fingerprintSlots()`. Begitu staff mengganti komponen yang memengaruhi performa,
sidik jarinya tidak cocok lagi dan panel admin menandai paketnya "Perlu hitung
ulang" (di kepala kartu, jadi terlihat tanpa membuka paketnya).

**Dulu ia juga mengosongkan `performancePublic`, sehingga panel performa hilang
dari halaman pelanggan. Itu sudah dicabut.** Alasan lamanya — "analisis basi
lebih buruk daripada tidak ada analisis" — benar untuk pergantian VGA dan salah
untuk pergantian casing, dan keduanya diperlakukan sama: satu penyuntingan
sepele sudah cukup untuk melenyapkan seluruh panel performa. Yang didapat
pelanggan bukan angka yang lebih akurat, melainkan tidak ada angka sama sekali —
padahal angka itu alasan utama halaman paket dibaca.

Gantinya dua hal, masing-masing di tempat yang tepat:

1. **Sidik jarinya dipersempit.** Langkah yang perannya netral terhadap performa
   — casing, PSU, pendingin, monitor, periferal — dibuang sebelum dihitung
   (`PERFORMANCE_NEUTRAL_ROLES`), jadi peringatannya tidak menyala tanpa sebab.
2. **Saat ia menyala, yang diberi tahu staff.** Kartu deck menampilkan "Perlu
   hitung ulang" BERSAMA status tayang/draf — kombinasi "Perlu hitung ulang" +
   "Analisis tayang" artinya pelanggan sedang membaca angka untuk susunan lama,
   dan itu yang perlu terlihat.

Daftarnya **daftar-KECUALI, bukan daftar-yang-dihitung**, dan itu wajib: peran
ditebak dari nama langkah, dan langkah bernama aneh jatuh ke `"other"`. Dengan
bentuk ini yang meleset tetap ikut dihitung — paling banter peringatan menyala
terlalu sering. Dibalik jadi `["cpu","gpu","ram"]`, langkah VGA yang namanya
tidak terbaca akan diam-diam keluar dari sidik jari, dan mengganti VGA berhenti
menyalakan peringatan sama sekali.

Petunjuk perannya **nama langkah saja, bukan nama produk**. Nama produk datang
dari katalog, dan sidik jari yang bergantung pada katalog berubah sendiri saat
staff menyunting nama produk — padahal tidak ada komponen yang berpindah.

`alternatives` tidak pernah ikut sidik jari: ia pilihan tukar, bukan yang
terpasang, dan memang bukan yang dianalisis. Jadi menambah atau mengurangi
tawaran varian tidak pernah membuat analisis basi.

Urutan ikut dihitung, karena yang pertama adalah bawaan — menukar urutan berarti
menganalisis komponen yang berbeda. Sidik jarinya berawalan versi supaya
perubahan format otomatis membuat hasil lama dianggap basi: `v2` menandai
pindahnya `options` ke `items` bervarian, `v3` dibuangnya langkah netral.

`resolve.ts` mengembalikan tiga bidang, dan bedanya disengaja:

| Bidang | Isi | Dipakai |
|---|---|---|
| `performance` | apa adanya, termasuk draf | panel admin |
| `performanceStale` | komponen berpengaruh sudah berubah | panel admin |
| `performancePublic` | sudah ditayangkan staff | halaman pelanggan |

Penyaringannya di satu tempat, bukan diulang di tiap halaman: satu halaman yang
lupa memeriksanya sudah cukup untuk memperlihatkan draf ke pelanggan.

**Kalau suatu hari panel ini disembunyikan lagi saat basi, baca dulu paragraf
kedua.** Yang hilang bukan ketidakakuratan, melainkan satu-satunya alasan
halaman paket dibuka.

### Angkanya perkiraan, dan diperlakukan begitu

- `published` bawaannya **false**. Hasil AI selalu mendarat sebagai draf; yang
  memutuskan ia layak dilihat pelanggan adalah staff.
- Seluruh angka **bisa disunting** staff. Teknisi HNS tahu hal yang tidak
  diketahui model — casing berventilasi sempit, driver yang sedang bermasalah.
- Disclaimer ada **di dalam** `PerformancePanel`, bukan ditambahkan halaman
  pemanggil. Halaman yang lupa menyertakannya adalah halaman yang menampilkan
  perkiraan sebagai janji.
- Prompt melarang menyebut **harga, diskon, atau promo**. Angka rupiah dikirim
  hanya sebagai konteks kelas paket. Angka rupiah yang dikarang model persis
  jenis angka yang dilarang [CLAUDE.md §2.7](../CLAUDE.md).
- Estimasi FPS memakai **sumbu tetap** (3 resolusi × 3 setelan, lihat di atas).
  Sumbu yang berpindah-pindah membuat angka antar paket tidak bisa
  dibandingkan. Seluruh selnya bisa disunting staff lewat "Sunting angka" di
  chart — yang tersunting hanya kombinasi yang sedang ditampilkan filter.

### Peran komponen ditebak, bukan disimpan

Langkah PC Builder dinamai staff dan tidak punya kolom "peran". [`component-roles.ts`](../src/lib/pc-prebuild/component-roles.ts)
menebaknya dari nama langkah → nama kategori → nama produk, dan berkas itu
dipakai **tiga** tempat: tombol admin (menyala atau tidak), endpoint AI (menolak
paket tanpa prosesor/RAM/penyimpanan), dan ikon di kartu `/pc-prebuild`. Satu
daftar kata kunci untuk semuanya — dua daftar berarti tombol yang menyala di
panel menghasilkan penolakan dari server.

Yang **wajib** ada: prosesor, RAM, penyimpanan. GPU sengaja tidak, karena paket
kantor ber-grafis terintegrasi justru yang paling butuh penjelasan "ini cukup
untuk apa".

### Daftar game

Rute sendiri di `/admin/pc-prebuild/games`, dicapai lewat kartu khusus di deck
(bukan tab, bukan entri sidebar) — ia satu daftar untuk SEMUA paket, dan sebagai
tab ia terlihat seperti bagian dari paket yang sedang dibuka. Maksimal
12 game; logonya opsional dan diunggah ke R2 lewat `/api/admin/media` — tanpa
logo, grid memakai inisial. **Id game tidak berubah saat namanya diubah**: entri
FPS menunjuk id, jadi membetulkan ejaan tidak boleh menghapus angka yang sudah
dihitung. Entri FPS untuk game yang dihapus dari daftar disaring saat dirender,
bukan dibuang dari data.

### Batas token, dan satu pelajaran yang mahal

Penjaganya sama dengan dua endpoint AI lain di panel
([`lib/api/groq/rate-limit.ts`](../src/lib/api/groq/rate-limit.ts)): `max_tokens`
dipesan di muka terhadap jatah TPM, jadi menaikkannya justru mempersempit daftar
komponen yang masih boleh dikirim. Yang dikirim ke Groq hanya nama produk, nama
kategori, nama langkah, jumlah, dan harga — bukan tabel spesifikasi lengkap.

**Modelnya BEDA dari dua endpoint itu**, karena `llama-3.3-70b-versatile` sudah
tidak ada di akun ini (404 `model_not_found`, 24 Agustus 2026). Penggantinya
`openai/gpt-oss-120b` dengan `reasoning_effort: "low"` — token penalaran ikut
memakan `max_tokens`. Rinciannya di
[`docs/05-data-fetching.md` §10.3](./05-data-fetching.md).

**Matriks penuh muat karena SKEMA-nya dipendekkan, bukan karena ganti model.**
108 baris FPS (12 game × 9 sel) dengan kunci panjang
(`gameId`/`resolution`/`quality`/`avg`/`low`) tidak muat di model mana pun yang
tersedia di akun ini. Dengan kunci pendek (`g`/`r`/`q`/`a`/`l`) ia muat lapang —
diukur 26 Agustus 2026: prompt 672 token, keluaran **2.836 token** (52
penalaran), **5,9 detik**, 108 dari 108 sel terisi, `finish_reason: "stop"`.
`max_tokens` karena itu 4.000: memuat keluaran terukur dengan kelonggaran, tanpa
memakan jatah semenit yang masih dibutuhkan panggilan kedua.

Kuncinya tetap **eksplisit**, bukan array berurutan tanpa nama. Array berurutan
lebih hemat lagi, tapi model yang menukar urutan menghasilkan angka salah secara
diam-diam — dan angka FPS yang salah tidak punya gejala apa pun sampai ada
pelanggan yang mengeluh. Pemetaan kunci pendek → bentuk panjang tinggal di route
handler-nya saja (`padatKePanjang`); yang tersimpan selalu bentuk panjang.

**`groq/compound` sempat dipilih, lalu dibatalkan setelah diukur.** Ia terlihat
menjanjikan karena `GROQ_TPM` dan header `x-ratelimit-limit-tokens` sama-sama
menyebut 70.000. Ternyata compound bukan model melainkan **router** yang
memanggil model lain di dalamnya, dan yang mengikat adalah TPM model internal
itu:

```
429 Rate limit reached for model `meta-llama/llama-4-scout-17b-16e-instruct`
    … tokens per minute (TPM): Limit 30000, Used 27359, Requested 13501
```

`Requested 13501` untuk permintaan berisi 1.255 token input dengan `max_tokens`
8.000 — ia menggandakan pemakaian karena menjalankan beberapa model internal.
**Jangan memilih model berdasarkan angka TPM di tabel tanpa mengukur permintaan
yang sebenarnya.**

**Kalau keluarannya salah, periksa promptnya sebelum menaikkan jatah berpikir
model.** Dua cacat pertama — RDR2 hilang dari daftar FPS, dan saran upgrade
berbunyi "RAM 8 GB single channel" untuk paket yang sudah 16 GB dual channel —
terlihat seperti model yang kurang teliti. Sebabnya ternyata contoh JSON di
prompt: isinya nilai yang terlihat masuk akal, dan model menyalinnya sebagai
fakta alih-alih membaca daftar komponen. Setelah contohnya diganti placeholder
`<…>`, mutu pada penalaran rendah setara dengan penalaran medium yang memakai
tiga kali lipat token.

---

## 10. Yang belum ada

- **Catatan garansi & estimasi waktu rakit** di halaman detail. Isinya kebijakan
  HNS, bukan sesuatu yang boleh dikarang.
- **Kategori paket** (gaming / kantor / editing) kalau jumlah paketnya bertambah
  banyak.
- **Analisis performa per kombinasi pilihan tukar.** Yang dianalisis tetap
  bawaannya saja (§9); pelanggan yang menukar prosesor melihat angka FPS yang
  sebenarnya berlaku untuk prosesor bawaan.
- Halaman ini masih **daftar paket**, bukan halaman jualan bergaya editorial.
  Mengubah ke sana butuh foto rakitan yang bagus dan naskah — bukan pekerjaan CSS.

---

## 11. Halaman pelanggan (28 Agustus 2026)

### `/pc-prebuild` — kartu dua sisi

Sisi depan menjawab "isinya apa", sisi belakang menjawab "sanggup apa". Keduanya
menerangkan paket yang SAMA, dan itulah alasan mereka satu kartu yang digeser
alih-alih dua kartu bersebelahan: dua kartu terpisah membuat orang membandingkan
sisi belakang paket A dengan sisi depan paket B.

- **Depan** — foto, nama, lalu daftar komponen berikon yang digulir.
- **Belakang** — chip kecocokan penggunaan, dua baris filter (3 resolusi ×
  3 setelan), lalu daftar game: logo di kiri, `FPS rata-rata / 1% low` di kanan.
  **Angka, bukan chart.** Yang dicari di daftar paket adalah sesuatu yang bisa
  langsung dibandingkan antar kartu; batang butuh ruang yang di kartu tidak ada.
  Chart-nya tetap ada di halaman detail.
- Paket **tanpa `performancePublic` tidak punya sisi belakang** sama sekali —
  tombol gesernya pun tidak dirender. Sisi kosong berisi "belum dianalisis" cuma
  memberi tahu pelanggan tentang pekerjaan internal HNS yang bukan urusannya.
- Kartu paket bercabang menampilkan **"mulai dari" `minTotal`**, bukan `total`.

**Tautan dan tombol.** TIDAK ada tautan yang menutupi kartu. Satu-satunya `<a>`
adalah tombol "Lihat Detail" di footer, dan footer sengaja di luar track supaya
ia tidak ikut bergeser. Tautan sebesar kartu sudah pernah dicoba dan menelan
setiap klik tombol filter serta setiap guliran daftar FPS — menaikkan `z-index`
isinya tidak menolong, karena track-nya waktu itu ber-`transform` dan transform
membuat stacking context baru. Sebagai gantinya kedua sisi punya `onClick`
sendiri ke halaman yang sama; itu pintasan tetikus, sementara jalur keyboard dan
pembaca layar tetap dipegang tombol di footer.

**Gesernya CSS scroll-snap, BUKAN drag JS (24 September 2026).** Track-nya
container `overflow-x-auto snap-x snap-mandatory`, tiap sisi
`w-full shrink-0 snap-start`, tombol panah memanggil `scrollTo({ behavior:
"smooth" })`, dan indikator "1/2" dibaca balik dari `scrollLeft` lewat
`onScroll` — satu sumber kebenaran posisi, jadi indikatornya tidak bisa berbeda
dari yang terlihat.

Versi sebelumnya memakai `motion.div` ber-`drag="x"` dengan
`dragConstraints={{ left: 0, right: 0 }}` sementara posisinya diatur
`animate={{ x }}`. Dua kendali menulis satu nilai `x`, dan constraint-nya
mengunci nilai itu ke 0: pelanggan yang sedang di sisi 2 dan sekadar MENYENTUH
kartu untuk menggulir daftar game langsung dilempar balik ke sisi 1, lalu
tertinggal di sana karena `sisi` tidak berubah sehingga target `animate` juga
tidak dan tidak ada animasi balik — indikatornya tetap menulis "2/2". Roda
tetikus tidak terkena karena roda tidak pernah memulai drag; di ponsel, yang
notabene seluruh interaksinya sentuhan, sisi performa praktis tidak bisa dibaca.
Jangan kembalikan `drag`/`dragConstraints` ke kartu ini: arbitrase sumbu
vertikal-vs-horizontal adalah pekerjaan peramban, dan ia tidak pernah salah
memilih seperti drag yang diurus JS.

**Tinggi kartu dan foto dipatok per breakpoint.** Foto `h-40 sm:h-44 xl:h-48`
(tetap `object-contain`), kartu `h-140 xl:h-144`. Dulu fotonya `aspect-16/10`,
jadi tingginya ikut melebar bersama kartu — di layar kecil, apalagi satu kolom
tempat kartunya justru paling lebar, daftar komponen tinggal 2–3 baris dan
berhenti menjawab "isinya apa". Yang menentukan tinggi daftar adalah SELISIH
kedua angka itu, jadi kalau salah satunya diubah, hitung ulang yang lain.

### `/pc-prebuild/<id>` — detail

Galeri kiri (memakai `ProductGallery` milik halaman produk — komponen yang sama,
bukan salinan), **isi paket kanan**, **panel performa selebar halaman di bawah
keduanya**, bilah aksi sticky di bawah.

Urutan itu ditukar 24 September 2026. Sebelumnya kebalikannya: performa di kolom
kanan, isi paket grid dua kolom di bawah. Dua alasan:

- Yang harus diputuskan pelanggan sebelum menekan "Masukkan Keranjang" adalah
  **pilihan tukarnya**, dan itu dulu berada di bawah lipatan — di bawah panel
  performa yang panjang. Sekarang ia bersebelahan dengan foto dan bilah harga.
- Matriks FPS 3 resolusi × 3 setelan (§9) berdesak-desakan di kolom setengah
  lebar. Selebar halaman ia terbaca tanpa digeser.

- **Pilihan tukar memakai dropdown, bukan deretan chip** (24 September 2026).
  Kolom kanan setengah lebar halaman, dan komponen dengan 4–5 pilihan
  menghabiskannya. Komponen **tanpa** cabang tidak dapat dropdown sama sekali —
  ia tampil sebagai teks; dropdown berisi satu baris mengundang orang
  menekannya lalu tidak mendapat apa-apa, dan membuat yang benar-benar bisa
  ditukar tenggelam di antaranya.
- **Penanda "stok kosong" pilihan aktif dinaikkan ke luar dropdown.** Di daftar
  chip lama penandanya menempel pada tiap pilihan sekaligus dan semuanya
  terlihat; begitu daftarnya masuk dropdown, status pilihan yang SEDANG dipakai
  tidak terlihat lagi sampai dibuka. Stok kosong tetap tidak menyembunyikan
  pilihan dan tidak memindahkan bawaan (§5).
- **Trigger dropdown dipaksa `min-h-11`,** menimpa tinggi bawaan 32px milik
  `SelectTrigger`. Salah tekan di sini berarti komponen lain yang masuk
  keranjang. Alasan yang sama dulu membuat chip-nya bertumpuk di ponsel.
- **Harga per komponen sengaja tidak ditampilkan.** Yang dijual adalah paketnya;
  harga satuan di tiap baris mengundang pelanggan menjumlahkan sendiri lalu
  menawar selisihnya, dan angka hasil penjumlahan itu bukan angka yang bisa
  dipenuhi CS.
- **Total di bilah aksi ikut pilihan tukar.** Ini penjumlahan harga satuan
  katalog yang dikirim server — bukan harga yang diturunkan dari rumus (§3,
  CLAUDE.md §2.7). Server tetap menghitung ulang seluruhnya saat memesan.
- "Ubah Rakitan" membawa pilihan yang sedang aktif ke `?pick=`, dan yang
  dicantumkan hanya barang yang **punya** pilihan tukar — barang tanpa cabang
  toh cuma punya satu kemungkinan.

### `toPrebuildView()` adalah pintu satu-satunya ke klien

`ResolvedPrebuildPreset` **tidak** dioper apa adanya ke komponen. `resolve.ts`
bertanda `server-only` dan bentuknya memuat hal yang tidak boleh menyeberang:
`performance` apa adanya (draf, hasil basi) dan `bottleneck` yang khusus admin.
`toPrebuildView()` di `features/pc-prebuild/lib/to-view.ts` yang memutuskan apa
yang lewat — satu tempat, bukan diulang di tiap halaman.

Ia juga yang **membuang pilihan yang produknya sudah hilang** dari katalog:
tombol pilihan yang menunjuk produk tidak ada hanya menghasilkan slot kosong di
wizard, dan `/build-pc` memang sudah melewatinya saat memuat preset — jadi
menampilkannya di sini berarti dua halaman bercerita berbeda. Barang yang
SELURUH pilihannya hilang tidak disembunyikan, ia ditandai.

### Urutan komponen

Processor → RAM → Penyimpanan → Graphics Card dipatok di depan; sisanya
mengikuti urutan langkah di `/admin/pc-builder`. Yang sudah ditarik ke atas
**tidak muncul lagi** di bawah. Paket yang tidak punya salah satunya (kantor
ber-grafis terintegrasi) cuma kehilangan barisnya — sisanya naik, bukan
menyisakan lubang.

Perannya ditebak `detectComponentRole()`, daftar kata kunci yang sama dengan
tombol admin dan endpoint AI (§9). Ikonnya dikunci ke **peran**, bukan ke nama
langkah — kalau ia mencocokkan namanya sendiri, "VGA" bisa dapat ikon kartu
grafis di kartu sementara analisisnya menganggapnya komponen lain.

### Masukkan keranjang: satu blok, bukan tujuh barang

Keputusan 28 Agustus 2026, menggantikan catatan "perlu keputusan lebih dulu"
yang sebelumnya ada di §10.

| Pertanyaan | Keputusan |
|---|---|
| Bentuk di keranjang | Satu blok bernama, komponen terdaftar di bawahnya tanpa harga satuan, **satu harga untuk keseluruhan** |
| Hapus | Menghapus **paketnya**, bukan komponennya satu per satu |
| Tambah paket yang sama | Jumlah **paket** jadi 2; kuantitas komponen ikut dikali dan tidak bisa diubah sendiri |
| Pilihan tukar berbeda | **Dua paket terpisah** — kunci bundle = id preset + kombinasi pilihan |
| Pesan ke CS | Satu nomor bernama + komponennya menjorok, tanpa harga satuan |
| Komponen hilang saat checkout | **Seluruh paket ditahan**, pelanggan yang memutuskan |

Bentuk penyimpanannya, alasan kenapa paket tidak punya jalur harga sendiri, dan
perubahan pada `CartItem.id` serta `prepareCheckoutWhatsApp` ada di
[`docs/05-data-fetching.md` §13](./05-data-fetching.md).

### `FpsMatrixChart` pindah ke `features/`

Dulu di `app/admin/(panel)/pc-prebuild/_components/`. Sekarang dipakai DUA
tempat — panel admin (dengan `onChange`, angkanya bisa disunting) dan halaman
paket (tanpa `onChange`, baca-saja) — jadi ia tinggal di
`features/pc-prebuild/components/`. Halaman pelanggan yang mengimpor dari dalam
`app/admin/` adalah jalur yang akan diputus orang berikutnya yang merapikan
panel.

Ambang warna FPS ikut keluar ke `lib/fps-tone.ts` karena kartu memakainya juga.
Kalau ambangnya disalin, paket yang sama bisa terlihat "hijau" di layar staff
dan "kuning" di layar pelanggan. Ambangnya sendiri ada di `fpsLevel()`, dan
layar memetakannya ke kelas Tailwind. Lembar cetak (§13) dulu memetakannya ke
warna tinta; sejak 25 Sep 2026 ia tidak mencetak angka FPS sama sekali, jadi
`fps-tone.ts` sekarang hanya dipakai layar.

---

## 12. Potongan paket (17 September 2026)

Permintaan PIC: staff bisa memotong harga satu paket secara keseluruhan.
Bagian **3 — Harga paket** di editor `/admin/pc-prebuild/<id>`.

| Pertanyaan | Keputusan |
|---|---|
| Yang disimpan | **Nominal potongan** (Rp 500.000), bukan harga jadi |
| Kalau harga komponen berubah | Harga paket ikut naik-turun; potongannya tetap |
| Pilihan tukar | Potongan yang sama berlaku untuk kombinasi mana pun |
| Masa berlaku | Opsional (`endsAt`, `YYYY-MM-DD`, sampai akhir hari WIB). Kosong = tanpa batas |
| Potongan ≥ total satu paket | **Tidak diberlakukan sama sekali**, bukan dijepit ke nol — panel admin menandainya merah |
| Jumlah paket 2 | Potongan × 2 |

**Kenapa nominal, bukan harga jadi.** Harga jadi yang dibekukan membuat HNS
rugi diam-diam saat komponen naik, atau menjual paket lebih mahal dari harga
normalnya saat komponen turun. Potongan nominal tidak pernah menghasilkan
keduanya.

**Kenapa ini tidak melanggar CLAUDE.md §2.7.** Yang dilarang adalah harga yang
dikarang kode. Potongan ini data yang ditulis staff, sama kedudukannya dengan
`salePrice`, dan pengecualiannya dicatat di §2.7 sendiri. Syaratnya dijaga:
**satu rumus** (`lib/pc-prebuild/discount.ts`) untuk semua pemakai.

| Tempat | Lewat |
|---|---|
| Kartu `/pc-prebuild` (dinilai terhadap kombinasi termurah pada paket bercabang) | `selectionPrice()` + `cheapestSelection()` |
| Halaman paket & bilah aksi | `selectionPrice()` |
| Lembar cetak PDF | `selectionPrice()` |
| Keranjang, panel keranjang, `/checkout` | `groupDiscount()` → `applicablePrebuildDiscount()` |
| Pesan WhatsApp | `prepareCheckoutWhatsApp` → `applicablePrebuildDiscount()` |

Masa berlaku dinilai **server** (`resolve.ts` → `activeDiscount`, dan
`prepareCheckoutWhatsApp` dengan jamnya sendiri). Klien tidak menilai tanggal,
supaya halaman dan keranjang tidak pernah berbeda pendapat soal "masih berlaku".

`CartBundleRef.discount` di localStorage hanyalah angka tampilan sampai katalog
dibaca — kedudukannya sama dengan `CartItem.price`. Yang menentukan isi pesan
CS dibaca server dari konfigurasi (lihat `docs/05-data-fetching.md` §13).

### Tangga "Diskon++" (19 Oktober 2026)

Permintaan PIC: halaman paket dan PDF-nya menampilkan diskon BERTINGKAT,
seperti "Total sebelum diskon" di PC Builder, ditambah potongan paket di
atasnya.

```
Harga normal komponen            Σ regularPrice × qty      (dicoret)
  − Diskon komponen              dari salePrice katalog
Harga setelah diskon komponen    = normal                   (dicoret)
  − Diskon++ Potongan paket      = discount (data staff)
Harga paket                      = final
Total hemat  Rp …   −N%
```

| Pertanyaan | Keputusan |
|---|---|
| Harga per komponen | **Tetap tidak ditampilkan** (§11) — yang tampil SUBTOTAL |
| Rumus | `selectionPrice()` → `summarizeBuildSavings` + `savingsPercent` milik PC Builder; tidak ada rumus kedua |
| Baris kosong | Tidak dirender. Tanpa obral komponen: tanpa baris diskon komponen & subtotal antara. Tanpa potongan paket: tanpa baris Diskon++, kepala kartu "Harga Hemat" (PDF: navy "Harga Paket"). Tanpa keduanya: kartu tidak ada |
| Letak di halaman | Kartu `PrebuildPriceLadder` di bawah Isi Paket; bilah sticky cukup harga akhir + coret `regularTotal` + "Hemat Rp X (−N%)" |
| Kartu `/pc-prebuild` | Lencana DISKON++ + harga coret = **harga normal sebelum diskon apa pun** (`regularTotal`), muncul juga kalau hanya komponen yang obral. Paket bercabang: kombinasi termurah lewat `cheapestSelection()` — aturan yang sama dengan `minTotal` — lalu `selectionPrice()`. Tangga lengkapnya tetap hanya di halaman paket |
| PDF | Kotak harga di kolom kiri jadi tangga yang sama; kepala merah hanya bila ada potongan paket |

**Diskon++ tidak ikut ke PC Builder.** "Ubah Rakitan" membawa pilihan ke
`/build-pc`, dan di sana harga dihitung dari komponen saja — wizard tidak
membaca `discount` paket, dan quotation PC Build mencatat potongan 0
(docs/17 §18). Kartu tangga dan PDF menyebutnya terang-terangan, supaya
pelanggan tidak mengira totalnya naik tanpa sebab. Jangan "memperbaiki" ini
dengan membawa potongan ke wizard: rakitan yang sudah diubah bukan lagi paket
yang potongannya ditetapkan staff.

`regularPrice` hanya keterangan: `discountedRegularPrice()` membuang nilai nol
atau yang tidak di atas harga jual (data warisan impor), dan persen dibulatkan
ke bawah. `final` tetap lahir dari `packagePrice()`, jadi keranjang, checkout,
dan WhatsApp tidak berubah sedikit pun.

---

## 13. Lembar spesifikasi PDF (17 September 2026, dirombak 25 September 2026)

Tombol **Bagikan PDF** di halaman paket membuka
`/pc-prebuild/<id>/print?pick=…` di tab baru. Halaman itu memanggil dialog cetak
browser; pelanggan memilih "Simpan sebagai PDF" lalu membagikan berkasnya dari
perangkatnya sendiri.

**Mekanismenya sengaja sama dengan quotation `/build-pc/print`** — halaman
Tailwind yang dicetak browser, bukan PDF yang dibuat server. Keputusan pemilik
produk: desainnya tetap Tailwind, tanpa dependency baru. Konsekuensi yang
diterima:

- Berkasnya dibuat di perangkat pelanggan, bukan disimpan HNS. Tidak ada cache
  PDF yang harus dibuat ulang saat harga atau komponen berubah — setiap kali
  tombolnya ditekan, halamannya membaca katalog segar.
- Web tidak bisa membagikan berkas yang baru diunduh; itu dikerjakan dari
  menu unduhan/berkas di HP.

Bedanya dengan quotation Build PC:

| | `/build-pc/print` | `/pc-prebuild/<id>/print` |
|---|---|---|
| Dicatat `recordPcBuildQuote` / nomor verifikasi | ya | **tidak** — brosur, bukan penawaran kasir |
| Harga per komponen | ikut sakelar `showItemPrices` | **tidak pernah** — hanya harga paket (§11) |
| Tata letak | tabel komponen | foto + harga kiri, nama + ringkasan + grid komponen kanan, deskripsi staff selebar halaman |

**Satu tata letak untuk semua perangkat.** Tidak ada kelas responsif di dalam
lembar; ia dirender selebar A4 di layar mana pun. PDF dari HP identik dengan PDF
dari PC. Di layar sempit pratinjaunya digulir menyamping.

**Satu halaman, mengalir (direvisi 25 September 2026).** Sampai 25 Sep 2026
lembar ini memilih tata letak satu atau dua halaman DI DEPAN — `tataLetak` di
`print/page.tsx`, dengan ambang 10 komponen / 8 game, plus komponen
`HalamanLanjutan` berpita nama paket. Seluruh mesin itu ada karena matriks FPS:
ia satu blok besar yang tidak boleh terbelah, dan satu game tambahan saja
melempar kaki halaman sendirian ke halaman 2.

Matriks FPS sudah tidak dicetak (lihat **Performa** di bawah), jadi mesinnya
ikut dibuang — yang tersisa mengalir apa adanya dan muat satu halaman pada
kasus normal. Ruang yang dibebaskan ±90mm, dan itu yang membiayai nama komponen
utuh di bawah ini.

Yang diterima sebagai konsekuensi: deskripsi yang sangat panjang bisa menyeret
kaki halaman ke lembar kedua, dan lembar kedua itu **tidak punya jarak ke tepi
atas kertas** (`@page` bermargin 0; padding `.print-sheet` hanya berlaku di
potongan pertama, dan trik `thead th { padding-top: 12mm }` butuh tabel yang
bersambung — lembar ini tidak punya tabel lagi). Kalau suatu saat lembar dua
halaman jadi hal biasa, jarak itu yang pertama harus dibereskan.

**Nama komponen dicetak utuh.** Tidak ada `line-clamp` di grid Isi Paket.
Sebelumnya dijepit dua baris demi memuat blok performa, dan yang terpotong
justru bagian yang membedakan satu barang dari barang lain — kapasitas SSD,
ukuran RAM, tipe motherboard. Ringkasan paket (`summary`) juga tidak lagi
dijepit enam baris, alasan yang sama.

Karena panjang nama jadi berbeda-beda, semua kartu Isi Paket dibuat setinggi
kartu tertinggi (`auto-rows-fr`) dengan isi di tengah vertikal (`items-center`)
— 28 September 2026. Kartu rata atas (`items-start`) yang dipakai sebelumnya
membuat grid bergerigi. Daftar satu kolom (label | foto | nama) sudah dicoba
sebagai gantinya dan ditolak pemilik produk karena tampilannya. Konsekuensi yang
diterima: satu nama yang sangat panjang meninggikan semua kartu.

Di bawah harga tercetak **"Harga berlaku per <hari, tanggal>"** — tanggal lembar
dibuat, karena berkas PDF-nya tidak ikut berubah sesudahnya.

**Performa: tidak dicetak lagi (25 September 2026).** Blok "Estimasi Performa"
— kotak resolusi, bar "Cocok untuk", dan matriks FPS 3×3 per game — sudah tidak
ada di lembar ini. Keputusan pemilik produk: brosur yang dibagikan ke pelanggan
cukup membawa isi paket, harga, dan uraian yang ditulis staff sendiri.

Yang **tidak** ikut dihapus: panel performa di halaman paket `/pc-prebuild/<id>`,
`performancePublic`, analisis Groq, dan seluruh `lib/pc-prebuild/performance.ts`.
Yang hilang hanya pencetakannya di lembar PDF. Ikut hilang bersamanya:
peringatan "estimasi dihitung untuk susunan bawaan" (ia menerangkan angka yang
tidak dicetak lagi) dan pemanggilan `getPcPrebuildGames()` di halaman ini.

**Deskripsi staff menggantikannya.** Di bawah grid komponen dicetak
`preset.performanceDescription` — rich-text yang ditulis staff di panel admin
khusus untuk lembar ini (§15). Ia BUKAN `summary`: `summary` tetap di kolom
kanan sebagai satu-dua kalimat "paket ini untuk siapa". Blok dan judulnya hanya
muncul kalau `stripHtml()` isinya tidak kosong — editor menyisakan `<p></p>`
untuk kolom yang pernah disentuh lalu dikosongkan, dan judul yang berdiri di
atas paragraf kosong lebih buruk daripada tidak ada blok sama sekali.

Kelas `prose` sengaja TIDAK dipakai untuk merendernya. Warna `.prose` di
`globals.css` diikat ke token tema (`var(--foreground)`), yang pada tema gelap
berarti teks terang — di atas kertas putih itu tidak terbaca. Penataannya
ditulis sebagai varian arbitrer (`[&_p]:…`, `[&_ul]:…`) dengan tinta
`lib/print/ink.ts` yang tidak ikut tema.

**Warna dan CMYK.** Browser selalu membuat PDF RGB; tidak ada CSS yang bisa
memaksa CMYK. Yang dikerjakan: seluruh warna lembar datang dari
`lib/print/ink.ts`, palet yang dipilih supaya konversi driver printer ke CMYK
bersih — di dalam gamut, kanal tegas, abu-abu netral. Warna layar yang menyala
(biru `#2166de`) sengaja tidak dipakai di lembar cetak. Palet yang sama kini
dipakai `/build-pc/print`.

**Jangan pakai `<thead>`** kalau suatu saat ada tabel baru di lembar ini:
aturan cetak global memberi `thead th` padding 12mm untuk tabel quotation yang
bersambung antar halaman, dan di lembar satu halaman itu terbaca sebagai celah
kosong yang janggal. Tabel FPS yang dulu ada di sini memakai `<tbody>` saja
karena alasan itu.

---

## 14. Penyusun komponen: rail langkah + grid produk (25 September 2026)

Bagian **2 Komponen** di `/admin/pc-prebuild/[id]` diganti bentuknya.
`slot-board.tsx` dihapus; penggantinya
[`_components/component-workbench.tsx`](../src/app/admin/(panel)/pc-prebuild/_components/component-workbench.tsx).

**Bentuk datanya tidak berubah sama sekali.** `items`, `alternatives`,
`variationId`, seluruh `MAX_*`, rumus kunci `productId~variationId`, dan parser
tidak disentuh. Paket yang tersimpan sebelum tanggal ini terbaca sama persis.
Yang diganti cuma cara staff memilih produknya.

### Apa yang berubah

| Dulu | Sekarang |
|---|---|
| Grid dua kolom berisi SEMUA langkah sekaligus | Rail langkah (vertikal di `lg+`, strip yang digeser di layar sempit) + satu panel kerja |
| Produk dipilih lewat dropdown pencarian di dalam kartu langkah | Grid produk selebar panel, kartu yang sama persis dengan `/build-pc` |
| Tidak ada foto produk saat memilih | Foto, badge atribut, harga coret, Quick Preview |
| Tidak ada pengurutan | Cari · Urutkan (5 pilihan) · Filter Atribut |
| Halaman memanjang mengikuti isi katalog | Papan setinggi `100dvh`, yang menggulir isinya |

### Kenapa

Dropdown lama cuma muat 12 baris teks selebar setengah layar, dan staff memilih
komponen **tanpa pernah melihat fotonya** — padahal foto adalah cara tercepat
mengenali barang yang namanya beda satu digit ("B550M-PLUS" vs "B550M-PLUS II").
Grid berfoto tidak muat di kartu selebar itu, jadi tata letaknya yang harus
berubah, bukan dropdownnya yang diperbesar.

Ongkos yang dibayar: langkah yang belum diisi tidak lagi terlihat sekaligus.
Dijawab di rail — tiap tab membawa jumlah barangnya dan **titik merah** kalau
ada barang yang belum lengkap.

### Kartu produk kini berkas bersama

[`components/shared/product-card-builder.tsx`](../src/components/shared/product-card-builder.tsx),
dipakai wizard pelanggan **dan** panel ini. Ia pindah dari `features/builder/`
justru supaya tidak disalin: dua kartu yang perlahan menyimpang berarti staff
menyusun paket lewat kartu yang tidak lagi sama dengan kartu yang dilihat
pelanggan saat paket itu dibuka di wizard.

**Konsekuensinya: perubahan di berkas itu terasa di dua tempat.** Yang khas satu
pemakai dinyatakan lewat prop, bukan ditaruh di dalamnya. Tipe produknya
`ComponentCardProduct` — bentuk seminimal yang dibutuhkan kartu, bukan
`BuilderProduct`, supaya panel admin tidak perlu membuat objek store palsu.

Quick Preview-nya **tidak** ikut pindah: `BuilderQuickViewDialog` tetap di
`features/builder/` dan diimpor panel ini. Ia terikat `ProductGallery`,
`VariationList`, dan server action deskripsi; memindahkannya berarti menyentuh
tiga berkas lagi di jalur pelanggan untuk keuntungan nol.

### Tingginya dikunci satu layar

Seluruh papan ini `100dvh`. Yang menggulir adalah **baris komponen terpilih**
(mendatar) dan **grid produk** (menurun), masing-masing di wadahnya sendiri;
rail langkah punya gulirannya sendiri di layar lebar.

Sebelumnya papan ini ikut memanjangkan halaman editor, dan grid produk yang
berisi ratusan barang mendorong bagian 3 dan 4 (harga & analisis) ribuan piksel
ke bawah — menggulir dari komponen ke harga jadi perjalanan yang panjangnya
bergantung pada berapa banyak produk yang kebetulan sudah dimuat. Dengan tinggi
terkunci, panjang halaman editor tidak lagi ditentukan isi katalog.

Konsekuensinya bilah alat dan baris terpilih tidak ikut tergulir keluar saat
staff menyisir grid. Itu disengaja: keduanya kontrol, bukan isi.

Dua tempat yang **wajib** ikut kalau tinggi ini diubah: `pb-20 md:pb-0` di wadah
grid (bilah simpan `fixed` di dasar layar sempit akan menutupi kartu baris
terakhir, dan tidak ada lagi guliran halaman yang bisa membebaskannya), dan
`max-h-20` di area chip varian kotak barang (produk dengan belasan varian akan
menumbuhkan kotaknya sampai baris terpilih setinggi setengah layar).

### Pilihan tukar: dialog tersendiri

[`_components/alternatives-dialog.tsx`](../src/app/admin/(panel)/pc-prebuild/_components/alternatives-dialog.tsx).

Rancangan pertama membuka daftar ini sebagai accordion di dalam kotak barang,
dan grid utama berubah jadi "mode memilih pengganti". Dua-duanya membuat
**kotak-kotak barang berpindah posisi** setiap kali daftar dibuka atau ditutup:
barisnya melebar, kotak tetangganya bergeser, dan staff kehilangan tempat yang
barusan ditunjuknya. Dialog membuat segala sesuatu di belakangnya diam.

Dialog itu punya pencarian dan pengurutannya sendiri lewat hook yang sama
(`use-product-search.ts`), jadi kategori dan syarat kompatibilitasnya mustahil
menyimpang dari grid utama.

**Tidak ada Quick Preview dan filter atribut di dalamnya.** Keduanya dialog, dan
dialog di project ini tidak boleh dirantai (§7 dan catatan di
`builder-quick-view-dialog.tsx`). Karena itu `onQuickView` di kartu bersama
bersifat **opsional**: tanpa prop itu, tombolnya tidak dirender sama sekali —
tombol yang ada tapi tidak melakukan apa-apa lebih buruk daripada tombol yang
tidak ada.

Indeks barang yang dituju dialog **diturunkan**, bukan dibereskan lewat efek
yang memanggil `setState`. Barang yang dituju bisa lenyap di tengah jalan (staff
menghapus kotaknya), dan indeks yang tertinggal tidak menunjuk "tidak ada"
melainkan **barang lain** begitu staff menambah komponen berikutnya.

### Filter atribut

Modal dua tingkat: pilih atributnya, lalu centang nilainya. Isinya dari
`prebuildAttributeFacetsAction` — hanya atribut yang benar-benar dimiliki produk
di kategori langkah itu. Rincian aturannya di
[`docs/05-data-fetching.md` §29](./05-data-fetching.md).

Yang disengaja di UI-nya:

- **Angka di samping nama atribut** = berapa nilai yang dipilih di sana. Tanpa
  itu, filter yang aktif di atribut lain jadi tak kasat mata begitu staff pindah
  panel — cara tercepat membuat orang mengira katalognya kosong.
- **Nilai berjumlah nol tetap ditampilkan**, diredupkan. Staff perlu bisa
  membedakan "tidak ada di katalog" dari "tidak cocok dengan komponen yang sudah
  dipilih".
- **Diterapkan saat ditekan**, bukan per centang: satu muat ulang grid, bukan
  satu per klik.
- Chip filter aktif ikut tampil di toolbar panel setelah modal ditutup.

### Dua varian dari satu produk tetap berarti "pelanggan pilih salah satu"

Ini ditegaskan ulang karena bentuk barunya menampilkan varian aktif sebagai chip
di kotak barang, dan chip yang menyala mudah terbaca sebagai "dipasang". Yang
masuk total paket **hanya bawaannya**; sisanya `alternatives` (§2). Kotak barang
menyebutnya terang-terangan begitu lebih dari satu varian menyala.

### "Dipasang bersamaan" vs "pelanggan pilih salah satu" (25 September 2026)

Keluhan dari pemakaian nyata: menambah beberapa barang dalam satu langkah
**terasa** seperti menyusun pilihan tukar. Dan itu masuk akal — deretan kotak
berdampingan adalah bentuk yang di mana pun berarti "pilih satu", sementara
pilihan tukar yang sebenarnya justru tersembunyi di balik satu tombol di dalam
kotak. Salahnya tidak berbunyi: paket "RAM 16 GB **atau** 32 GB" tersimpan
sebagai 16 GB **dan** 32 GB, totalnya naik satu keping, dan pelanggan menerima
dua keping.

Tiga perubahan, semuanya kata dan tanda — **tidak ada yang menyentuh bentuk
data atau alur klik**:

- **Tanda `+` antar kotak barang.** Pernyataan "DAN" yang terbaca tanpa membaca
  kalimat apa pun. `aria-hidden`, karena `role="list"` di wadahnya hanya boleh
  berisi `listitem` dan artinya sudah disampaikan keterangan di atas baris.
- **Keterangan di atas baris terpilih**, hanya saat barangnya lebih dari satu:
  "Dipasang bersamaan. N barang di bawah semuanya ikut dalam rakitan dan masuk
  total paket — bukan pilihan." Pada satu barang tidak ada apa pun yang bisa
  tertukar, dan baris yang selalu ada berhenti dibaca tepat saat ia dibutuhkan.
- **Keterangan tepat waktu saat barang KEDUA masuk**, lewat `pesan` yang sudah
  ada, beserta jalan keluarnya ("hapus barang ini lalu pakai Pilihan tukar").
  Keterangan pasif saja tidak cukup: saat menekan kartu, yang ditatap staff
  adalah grid, bukan barisnya.

`pesan` karena itu punya **`nada`** (`info` | `peringatan`). Pesan yang satu ini
muncul saat penambahannya **berhasil**, dan rupa peringatan membuatnya terbaca
sebagai kesalahan yang perlu dibatalkan.

Kosakatanya **satu pasang, dipakai di tiga tempat**: keterangan baris, kotak
varian, dan sub-label tombol "Pilihan tukar" (yang sekarang menulis "pelanggan
pilih salah satu" di bawah namanya). Sisi "atau" sudah punya kalimat itu sejak
16 September di kotak varian; yang hilang adalah padanannya di sisi "dan". Kalau
kalimat ini diubah, ubah di ketiganya — dua istilah untuk satu perbedaan adalah
persis penyakit yang sedang diobati.

**Yang sengaja TIDAK dipakai**, beserta alasannya:

- **Wadah bergaris berlabel "Dipasang bersamaan (2)"** di sekeliling deretan
  kotak. Paling tegas, tapi papan ini tingginya dikunci `100dvh` dan tambahan
  lapisnya diambil dari grid produk — satu-satunya area kerja yang menggulir.
  Ditahan; kalau kata dan tanda ternyata belum cukup, ia bisa ditambahkan tanpa
  membongkar yang sekarang.
- **Popup "tambah sebagai barang / sebagai pilihan tukar" saat kartu ditekan.**
  Praktis mustahil salah paham, tapi membuat kasus paling wajar (empat keping
  RAM, dua NVMe) butuh dua klik per produk, dan ia mendekati "grid jadi mode
  memilih pengganti" yang sudah ditolak di bagian ini.

### `z-index` rail "lompat ke bagian"

Rail-nya `z-40`, dan angkanya ditentukan dari dua sisi. Di bawahnya: tombol
Quick Preview kartu produk, yang di layar sempit menempel di sudut kanan atas
kartu — tepat di jalur rail. Di atasnya: dialog project memakai `z-50`
(`components/ui/dialog.tsx`), dan rail yang mengapung di atas modal tampak bisa
ditekan padahal isi di belakangnya sedang tidak boleh disentuh.

Yang diturunkan justru kartunya: tombol matanya dulu `z-[40]` tanpa sebab — di
dalam kartu ia cuma perlu menang atas overlay HABIS (`z-10`) dan overlay hover
(`z-20`), jadi sekarang `z-30`. Kartunya berkas bersama dengan wizard pelanggan,
tapi bilah-bilah di sana sudah `z-[45]` ke atas, jadi tombol itu memang sudah
berada di bawahnya sebelum ini.


---

## 15. Tag performa, kalimat pembuka, dan deskripsi PDF (25 September 2026)

### Tag sasaran dan kalimat pembuka bisa disunting tangan

`resolution.tier`, `resolution.quality`, dan `headline` di panel analisis kini
punya kontrolnya sendiri: dua `select` dan satu textarea, dengan pratinjau tag
("1440p High") persis seperti yang dilihat pelanggan.

Sebelumnya ketiganya cuma bisa diubah dengan menjalankan **ulang seluruh
analisis** — satu panggilan Groq penuh untuk membetulkan satu kata, dan hasilnya
pun belum tentu berubah. Angka FPS sudah bisa disunting sejak awal dengan alasan
yang sama persis (teknisi HNS tahu hal yang tidak diketahui model: casing
berventilasi sempit, panel 75 Hz yang membuat "1440p High" tidak ada gunanya,
driver yang sedang bermasalah); tidak ada alasan tag dan kalimat pembukanya
diperlakukan berbeda.

Suntingannya ikut tersimpan bersama preset dan bertahan sampai analisis
dijalankan ulang — dialog konfirmasi "Hitung ulang" sudah menyebutkan bahwa
hasil yang sekarang akan ditimpa, termasuk yang sudah disunting.

### Tata letak panel analisis

Dua perubahan kecil dengan alasan yang sama — apa yang pantas selebar panel:

- **"Perlu diperiksa" berbagi baris dengan "Keseimbangan CPU & GPU"** (grid dua
  kolom). Keduanya catatan pinggir untuk staff, bukan isi paket; masing-masing
  selebar panel membuatnya terbaca sepenting matriks FPS di atasnya. Kalau
  tidak ada peringatan sama sekali, kartu keseimbangan kembali selebar panel —
  kolom kosong di sebelahnya cuma menyisakan lubang.
- **Kolom deskripsi PDF naik ke bawah sakelar "Tampilkan ke pelanggan".**
  Keduanya keputusan yang diambil staff sendiri; semua yang di bawahnya angka
  yang dibaca. Di dasar panel ia baru ditemukan setelah layar penuh angka, dan
  kolom yang tidak ditemukan sama saja dengan kolom yang tidak ada.

### `performanceDescription` — deskripsi performa untuk PDF

Bidang **baru** di `PcPrebuildPreset`, maksimal `MAX_PERFORMANCE_DESCRIPTION`
(1000 karakter, dipotong di parser — bukan ditolak, sama seperti batas lain).

Tiga teks yang mudah tertukar, dan sengaja dipisah:

| Bidang | Siapa yang menulis | Dipakai di |
|---|---|---|
| `summary` | staff | kartu & halaman paket — paket ini untuk siapa |
| `performance.headline` | AI, boleh disunting staff | panel performa |
| `performanceDescription` | staff | lembar PDF paket |

**Ia tidak tinggal di dalam `performance`.** Isi objek itu ditimpa utuh setiap
kali analisis AI dijalankan ulang, dan tulisan tangan staff yang hilang karena
tombol "Hitung ulang" ditekan adalah kerugian yang tidak terlihat sampai
PDF-nya dicetak.

Kolomnya dirender **di luar** cabang `performance` di `analysis-panel.tsx`,
supaya paket yang belum pernah dianalisis tetap bisa mengisinya — kalau tidak,
satu-satunya cara menulis deskripsi PDF adalah menjalankan analisis AI lebih
dulu.

Kolomnya **rich text** (`components/admin/rich-text-editor.tsx`), sama seperti
deskripsi produk dan halaman kebijakan: isinya masuk ke PDF sebagai paragraf
dan daftar, dan teks polos memaksa staff menyerahkan penataannya ke lembar
cetak. Karena itu `MAX_PERFORMANCE_DESCRIPTION` (8000) menghitung **HTML**, dan
ia penjaga — bukan target menulis. Yang ditunjukkan ke staff adalah panjang
TEKSNYA (`stripHtml`), karena angka yang melonjak gara-gara satu tombol tebal
ditekan tidak berarti apa-apa baginya.

**Sudah dipakai lembar PDF (25 September 2026).** Perombakan yang ditunggu
paragraf ini sudah dikerjakan: `/pc-prebuild/[id]/print` membacanya dan
mencetaknya sebagai HTML di bawah grid komponen, di tempat blok "Estimasi
Performa" dulu berada. Rincian penataan dan alasan `prose` tidak dipakai ada di
§13.

---

## 16. Galeri foto paket menyalin galeri produk (25 September 2026)

`_components/preset-images.tsx` sekarang berbentuk deretan ubin 96px yang bisa
**diseret** untuk diurutkan, dengan nomor urut, penanda "Utama" di ubin
pertama, dan ubin "Upload" di ujung — sama persis dengan
`admin/produk/image-uploader.tsx`.

Bentuk sebelumnya: satu kotak besar untuk foto utama, lalu grid kecil yang
**baru muncul setelah foto utama ada**, dan urutan hanya bisa diubah lewat
tombol bintang per foto. Dua akibatnya nyata. Staff yang belum punya foto sama
sekali tidak melihat satu pun ubin tambah, jadi "bagaimana menambah foto" tidak
terjawab di layar. Dan staff yang terbiasa mengurutkan foto produk dengan
menyeret mencoba menyeret di sini, tidak terjadi apa-apa, lalu menyimpulkan
urutannya memang tidak bisa diubah.

Yang ikut dibetulkan setelah dipakai: kolomnya diberi **judul** ("Foto paket"),
foto di dalam ubin diberi **padding** supaya tidak menempel garis tepi, dan di
bawah deretan ada **tombol bertulisan "Tambah foto"** — ubin bergaris
putus-putus saja terbaca sebagai tempat foto berikutnya akan muncul, bukan
sebagai sesuatu yang bisa ditekan. Ubin dan tombol memicu **satu** `<input>`
yang sama lewat ref; dua input terpisah membuat dialog berkas kedua kadang
membuka pilihan sisa dari yang pertama.

**Yang sengaja TETAP berbeda dari galeri produk: unggahannya tidak ditahan.**
Form produk menahan berkas di browser sampai "Simpan" karena staff sering
menambah lalu membatalkan banyak gambar sekaligus sehingga R2 penuh berkas
yatim. Di sini berkasnya diunggah saat dipilih — jumlahnya paling banyak empat,
dan preset menyimpan `images: string[]`, jadi menahan berkas berarti panel harus
memegang objek `File` di state induk dan mengunggahnya di jalur simpan: satu
jalur baru yang bisa gagal separuh. Konsekuensinya diterima — foto yang
diunggah lalu dihapus meninggalkan berkas tak terpakai di R2.

**Yang pertama adalah foto utama**, di sini maupun di `parsePrebuildConfig`.
Tidak ada penanda terpisah; urutan yang menentukan.

---

## 17. Quotation dari halaman paket (8 Oktober 2026)

Staff berizin `quotation-terbit` melihat tombol **Terbitkan Quotation** di samping
"Bagikan PDF" di `/pc-prebuild/<id>`. Bedanya: "Bagikan PDF" adalah lembar
spesifikasi yang tidak tercatat (§13), sedangkan quotation bernomor, tercatat di
Quotation & Penjualan atas nama sales, dan membawa potongan paket (§12).

Potongan di quotation dinilai server dengan rumus yang sama (`discount.ts`), dan
mengikuti konfigurasi paket hari ini saat sales menekan "Gunakan Harga Terbaru".
Quotation paket tidak bisa direvisi komponennya di `/build-pc` — rinciannya di
docs/17 §18.

---

## 18. Kategori paket: PC Gaming & PC Office (29 November 2026)

Setiap paket punya `category` (`"gaming"` | `"office"`), dan `/pc-prebuild`
menampilkannya sebagai **tab**: *Semua · PC Gaming · PC Office*, masing-masing
dengan jumlah paketnya. "Semua" adalah bawaan, dan di tab itu tiap kartu
memakai lencana Gaming/Office di pojok fotonya. Daftar kategorinya ada di
`lib/pc-prebuild/category.ts`, berkas tanpa impor supaya Client Component boleh
memakainya (§7).

**Tab = tautan, bukan state.** Tiap tab adalah `<Link>` ke
`/pc-prebuild?kategori=<id>` (`scroll={false}`), jadi deck tetap Server
Component dan tiap kategori punya alamat untuk banner atau WhatsApp CS. Nilai
asing di `?kategori=` dibaca sebagai "Semua", begitu pula kategori yang kini
tidak punya paket (tab-nya tidak dirender). Ketiga alamat ber-canonical
`/pc-prebuild`, karena tab hanya menyaring daftar yang sama (docs/15 §1).
Bilah tab menempel di `top-16`, tepat di bawah header toko yang `fixed`.

**Riwayat: bagian bertumpuk → tab, di hari yang sama.** Versi pertama
(`2825278`, tayang di `2e680f4`) menumpuk bagian "PC Gaming" lalu "PC Office"
dengan chip lompat. Setelah melihatnya, user pindah ke tab: bagian bertumpuk
terlihat janggal ketika tiap bagian hanya berisi satu-dua kartu. **Baris kartu
yang digeser ke samping tidak dipakai di versi mana pun**, karena kartunya
sendiri sudah digeser kiri-kanan untuk sisi performa (§11), dan dua geser
horizontal yang bertumpuk di ponsel membuat salah satunya tidak bisa dipakai.

**Dipilih staff, tidak pernah ditebak.** Kategori tidak diturunkan dari nama
paket ("Office" di nama) ataupun dari `resolutionTier: "office"` hasil AI. Nama
bisa diganti, dan analisis bisa belum ada atau belum tayang. Kalau kategori
menumpang keduanya, paket berpindah tab tanpa ada yang mengubah kategorinya.

**Wajib saat disimpan, opsional di data.**

| Tempat | Perilaku tanpa kategori |
|---|---|
| `parsePrebuildConfig` | Dibiarkan kosong; paketnya tetap sah. Id asing dibuang. |
| `savePcPrebuildPreset` | **Ditolak** dengan pesan "Pilih kategori paket…". Editor juga memeriksanya lebih dulu. |
| Editor `/admin/pc-prebuild/<id>` | Peringatan kuning di bawah pemilih. |
| Deck `/admin/pc-prebuild` | Chip "Belum dikategorikan". |
| `/pc-prebuild` | Hanya muncul di tab **Semua**, tanpa lencana. Tidak ada tab "Lainnya". |

Pemeriksaannya sengaja di action, bukan di parser: parser juga membaca paket
lama, dan menolaknya di sana akan menghilangkan paket dari halaman pelanggan.

**Kalau belum ada satu paket pun yang berkategori**, tab tidak dirender dan
deck tampil persis seperti sebelum fitur ini ada. Tab yang dua di antaranya
kosong tidak memisahkan apa pun.

Kategori bukan harga, jadi di luar wilayah CLAUDE.md §2.7. Ia tidak ikut ke
keranjang, PDF, atau quotation.

**Menambah kategori ketiga** (mis. Workstation): tambahkan satu baris di
`PREBUILD_CATEGORIES`, ikon di `IKON_KATEGORI` (editor) serta `IKON`/`TILE`
(deck pelanggan), lalu warna lencana di `prebuild-card.tsx` dan chip di deck
admin. TypeScript menandai `Record` yang belum lengkap, tapi lencana kartu dan
chip admin memakai percabangan biasa, jadi periksa keduanya sendiri.

## 19. Tayang / Draf per paket (7 Desember 2026)

Sebelumnya satu-satunya cara menyembunyikan satu paket adalah menghapusnya —
susunan komponen, foto, dan analisisnya ikut hilang. Sekarang tiap paket punya
status **Tayang** atau **Draf** (`PcPrebuildPreset.published`).

Dua sakelar, dan bedanya disengaja:

| Sakelar | Tempat | Cakupan |
|---|---|---|
| `PcPrebuildConfig.enabled` | kepala `/admin/pc-prebuild` ("Halaman aktif") | SELURUH fitur — rute publik ditutup |
| `PcPrebuildPreset.published` | kartu deck & bilah atas editor ("Tayang/Draf") | SATU paket |

### Aturannya

- **Data lama dibaca Tayang** (`published !== false` di parser). Paket yang
  sudah tampil sebelum bidang ini ada tidak boleh tiba-tiba hilang.
- **Paket baru selalu Draf.** Ditetapkan di `admin/pc-prebuild/[id]/page.tsx`
  dan dijaga lagi di `savePcPrebuildPreset` (`lama?.published ?? false`).
- **"Simpan" di editor TIDAK mengubah status.** Satu-satunya jalur adalah
  `setPcPrebuildPresetPublished`, yang langsung tersimpan saat sakelar ditekan.
  Kalau "Simpan" ikut mengirim status, tab editor yang sudah lama terbuka akan
  membalikkan paket yang baru saja ditayangkan dari deck.
- **Paket yang belum pernah disimpan tidak bisa ditayangkan** — sakelarnya
  nonaktif sampai simpan pertama.

### Siapa melihat apa

| Tempat | Pelanggan | Staff ber-izin `pc-prebuild` (view) |
|---|---|---|
| Daftar `/pc-prebuild` | hanya Tayang | hanya Tayang (daftar = persis yang dilihat pelanggan) |
| `/pc-prebuild/<id>` & `/print` | Draf = 404 | terbuka, dengan banner "Pratinjau draf" (tidak ikut tercetak) |
| `/build-pc?preset=<id>` | Draf diabaikan | dimuat |
| `sitemap.xml` | hanya Tayang | — |
| `<title>` halaman draf | nama paket tidak muncul, `noindex` | sama |

Saringan daftar ada di SATU fungsi (`publishedPresets` di `config.ts`), dan
saringan halaman tunggal di SATU fungsi (`findVisiblePreset` di
`visibility.ts`). Sesi admin hanya diperiksa kalau paketnya memang draf, jadi
pengunjung paket yang tayang tidak memicu kueri tambahan.

### Draf tidak membatalkan transaksi yang sudah berjalan

Keputusan 7 Desember 2026: pelanggan yang sudah memasukkan paket ke keranjang,
atau sudah punya quotation paket, **tetap mendapat potongan paketnya** walau
paket itu kemudian dijadikan draf. Karena itu `features/checkout/actions.ts`
dan `currentPrebuildDiscount` di `lib/api/pc-build-quotes.ts` membaca
`config.presets` (semua paket), **bukan** `publishedPresets`. Mengganti keduanya
ke `publishedPresets` membuat total di checkout berbeda dari yang sudah dilihat
pelanggan — pelanggaran CLAUDE.md §2.7.

Menghapus paket tetap menggugurkan potongannya, seperti sebelumnya. Kalau yang
diinginkan hanya menyembunyikan, jadikan Draf.

Staff ber-izin `quotation-terbit` boleh menerbitkan quotation dari paket draf
(`issuePrebuildQuotation` tidak menyaring draf): jalurnya khusus staff, dan
staff memang bisa membuka paket draf sebagai pratinjau.
