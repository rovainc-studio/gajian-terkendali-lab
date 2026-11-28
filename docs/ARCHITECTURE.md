# Arsitektur kandidat
GitHub private -> Cloudflare Pages static -> browser pengguna -> Google Identity Services + Sheets/Drive API -> spreadsheet pengguna. React/TypeScript/Vite; CSS/Motion seperlunya; IndexedDB untuk cache/queue setelah diuji. Finance engine terpisah dari UI dan data adapter. Tidak ada database finansial terpusat.

## Proof of concept
Uji OAuth scope drive.file, buat/pilih file milik pengguna, baca/tulis data dummy, isolasi dua akun, token expiry, refresh aplikasi, error quota, dan update deployment. Kuota REST default yang dibahas: 300 read dan 300 write per menit per project; 60 masing-masing per user/project. Verifikasi ketentuan resmi saat implementasi; free tier bukan jaminan permanen.

## Integritas
ID unik, integer rupiah, ledger dan koreksi berjejak, transfer bukan expense kecuali fee; uji saldo awal, utang, tabungan dan budget. Batch atomik tidak menggantikan locking lintas request. Hindari retry duplikat, tangani konflik dan rekonsiliasi. Migrasi hanya pada salinan dengan backup dan rollback. Jangan simpan access token di localStorage; cache finansial lokal perlu kontrol perangkat bersama dan pembersihan saat disconnect.

## Komersial
Lisensi belum diputuskan: frontend publik tidak bisa menjamin anti-pembajakan. Backend lisensi minimal hanya bila perlu dan tetap Rp0; tidak menyimpan transaksi. Lifetime update bukan jaminan layanan abadi. Offline sync saat app aktif; notifikasi saat tertutup tidak dijanjikan.
