type GuideProps = {
  mode: 'practice' | 'connected' | 'hosted';
  stage?: 'setup' | 'daily';
  readOnly?: boolean;
};

export function MvpGuide({ mode, stage = 'daily', readOnly = false }: GuideProps) {
  const connected = mode === 'connected';

  return <details className="mvp-guide">
    <summary>{stage === 'setup' ? 'Panduan mulai' : 'Panduan jurnal dan pemulihan'}</summary>
    {stage === 'setup' ? connected ? <>
      <p>Siapkan koneksi untuk satu workbook latihan milik Anda. Gunakan nama rekening dan nominal fiktif.</p>
      {readOnly ? <p>Perangkat B membaca workbook yang disiapkan A. Pilih <strong>Pasangkan dengan bukti</strong> setelah memeriksa identitas dan versi terakhir dari sumber tepercaya.</p> : <ol>
        <li>Setujui penggunaan data fiktif, lalu pilih <strong>Siapkan koneksi</strong>.</li>
        <li>Di perangkat A, periksa tanggal dan saldo awal rekening operasional serta simpanan. Pilih <strong>Buat satu workbook dummy</strong> sekali.</li>
        <li>Simpan identitas workbook dan bukti versi terakhir secara privat. Simpan bukti di tempat terpisah dari workbook, arsip, dan perangkat A.</li>
        <li>Di perangkat B, pilih <strong>Pasangkan dengan bukti</strong> setelah mencocokkan identitas dan versi terakhir. Perangkat B hanya membaca dalam uji pilot.</li>
      </ol>}
      <p>Untuk melanjutkan sesi yang menyimpan checkpoint lokal, gunakan <strong>Buka checkpoint tersimpan</strong> dengan identitas dan bukti dari sumber tepercaya. Hentikan jika sumber atau versinya meragukan.</p>
    </> : <>
      <p>Pilih <strong>Mulai sesi latihan</strong> untuk membuka jurnal dengan saldo contoh. Gunakan data fiktif. Jurnal latihan hanya tersimpan di tab ini dan akan direset saat halaman dimuat ulang.</p>
      <p>Periksa saldo operasional dan simpanan pada ringkasan. Jika perlu, revisi saldo awal sebelum mulai mencatat.</p>
    </> : <>
      {readOnly ? <p>Perangkat ini hanya membaca. Cocokkan versi, saldo rekening, dan rekonsiliasi dengan bukti terbaru dari perangkat A.</p>
        : <ol>
          <li>Pilih <strong>Catat</strong> untuk pemasukan, pengeluaran, atau transfer. Masukkan nominal rupiah bulat dan periksa rekening, kategori, tanggal, serta biaya sebelum menyimpan.</li>
          <li>Buka transaksi di <strong>Riwayat</strong> untuk mengoreksi atau membatalkan dengan alasan. Untuk cicilan, catat debit aktual sekali, lalu konfirmasi pembagian pokok dan biaya.</li>
          <li>Gunakan <strong>Rencana</strong> untuk mengatur gajian dan alokasi. Periksa saldo serta selisih di <strong>Laporan</strong> setelah perubahan terverifikasi.</li>
        </ol>}
      {!readOnly && <p>Saat simpan tertunda, angka yang ditampilkan berasal dari verifikasi terakhir. Pilih <strong>Periksa ulang simpan</strong> bila tersedia. Tunggu hasil sebelum mencatat tindakan yang sama lagi.</p>}
      {mode === 'hosted' && <p>Untuk membuka jurnal dari browser lain, masuk dengan akun Google yang sama. Gunakan <strong>Perbarui jurnal</strong> setelah mencatat dari perangkat lain.</p>}
      {connected && !readOnly && <p>Unduh arsip dan bukti terbaru setelah memeriksa saldo.</p>}
      {connected && <p>Jika identitas workbook, kepemilikan, atau versi bukti tidak cocok, hentikan sesi dan periksa dari sumber yang tepercaya.</p>}
    </>}
  </details>;
}
