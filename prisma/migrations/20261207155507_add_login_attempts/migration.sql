-- Penahan brute force login — `lib/auth/login-throttle.ts`, docs/19-sso-staff.md
-- tidak tersentuh (SSO punya jalurnya sendiri).
--
-- MENAMBAH satu tabel, tidak mengubah data lama. Isinya hanya HASH identitas
-- dan IP percobaan login yang GAGAL; baris > 24 jam dibuang oleh modulnya.
--
-- DITULIS TANGAN dari hasil `migrate diff`: diff terhadap DB lokal 7 Des 2026
-- ikut membawa `DROP TABLE accurate_products` dan `DROP TABLE
-- accurate_woo_mapping` — sisa skema lama di database itu, bukan bagian
-- pekerjaan ini (catatan yang sama ada di 20261119062246_add_promo_pages).
-- Keduanya sengaja dibuang dari berkas ini.

-- CreateTable
CREATE TABLE `login_attempts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `identifier_key` CHAR(64) NOT NULL,
    `ip_key` CHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `login_attempts_identifier_key_created_at_idx`(`identifier_key`, `created_at`),
    INDEX `login_attempts_ip_key_created_at_idx`(`ip_key`, `created_at`),
    INDEX `login_attempts_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
