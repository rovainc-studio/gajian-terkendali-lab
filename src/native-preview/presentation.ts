import type { PreviewIssue } from './controller';

const rupiah = new Intl.NumberFormat('id-ID');

export function money(value: string, signed = false) {
  const digits = BigInt(value);
  const sign = digits < 0n ? '−' : signed && digits > 0n ? '+' : '';
  return sign + 'Rp' + rupiah.format(digits < 0n ? -digits : digits);
}

export const accountTypes = { operational: 'Operasional', savings: 'Tabungan' } as const;
export const transactionTypes = { income: 'Pemasukan', expense: 'Pengeluaran', transfer: 'Transfer' } as const;

export function issueMessage({ code, field }: PreviewIssue) {
  switch (code) {
    case 'missing':
      if (field === 'reason') return 'Isi alasan penyesuaian.';
      if (field === 'amount') return 'Isi nominal transaksi.';
      if (field === 'observed') return 'Isi saldo yang teramati, termasuk 0 jika cocok.';
      return 'Isi setiap saldo awal. Ketik 0 jika saldo awalnya nol.';
    case 'invalid_category': return 'Pilih kategori yang sesuai dengan jenis transaksi.';
    case 'archived_category': return 'Kategori sudah diarsipkan. Pilih kategori aktif.';
    case 'invalid_category_style': return 'Periksa ikon, warna, atau pemetaan kategori.';
    case 'invalid_note': return 'Catatan maksimal 120 karakter.';
    case 'invalid_label': return field === 'categoryName' ? 'Isi nama kategori (maksimal 60 karakter).' : 'Isi nama rekening.';
    case 'duplicate_label': return field === 'categoryName' ? 'Nama kategori sudah dipakai untuk jenis ini.' : 'Nama rekening sudah dipakai.';
    case 'active_limit': return 'Batasnya 50 rekening aktif, termasuk rekening yang disembunyikan.';
    case 'missing_accounts': return 'Tambahkan setidaknya satu rekening.';
    case 'invalid_format': return 'Gunakan rupiah bulat tanpa pecahan atau eksponen.';
    case 'invalid_sign': return 'Nominal transaksi harus positif dan biaya minimal Rp0.';
    case 'overflow': return 'Nominal atau hasilnya melebihi batas rupiah yang didukung.';
    case 'same_account': return 'Rekening asal dan tujuan harus berbeda.';
    case 'account_not_open': return 'Rekening belum dibuka pada tanggal yang dipilih.';
    case 'unknown_account': return 'Pilih rekening yang terdaftar.';
    case 'outside_baseline': return 'Tanggal harus pada atau setelah tanggal saldo awal.';
    case 'future': return 'Tanggal tidak boleh setelah hari bisnis ini.';
    case 'invalid_date':
    case 'invalid_date_range':
    case 'date_out_of_range': return 'Masukkan tanggal kalender yang valid dalam rentang yang ditampilkan.';
    case 'baseline_locked':
    case 'review_context': return 'Histori sudah tercatat. Buka kembali Sesuaikan saldo untuk meninjau saldo berjalan.';
    case 'stale_version':
      return 'Data pratinjau berubah. Buka ulang form atau tinjau kembali sebelum menyimpan.';
    case 'stale_preview': return 'Catatan saldo berubah. Periksa kembali sebelum menyimpan.';
    case 'invalid_audit':
      return field === 'reason' ? 'Isi alasan perubahan (maksimal 120 karakter).' : 'Bukti audit tidak valid.';
    case 'inactive_record': return 'Transaksi ini sudah dibatalkan atau diganti.';
    case 'invalid_reference': return 'Referensi transaksi tidak dapat diverifikasi.';
    case 'operation_conflict':
    case 'duplicate_id': return 'ID ini sudah digunakan. Tutup dan buka kembali formulir.';
    case 'partial_cash':
    case 'partial_history': return 'Riwayat belum lengkap. Saldo belum dapat dikonfirmasi.';
    default: return 'Perubahan belum bisa dikonfirmasi. Periksa isian dan coba lagi.';
  }
}
