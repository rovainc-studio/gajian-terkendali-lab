import { useEffect, useRef, useState } from 'react';
import { Button, Dialog } from '../src/m2/ui';

export function CustomerWelcome({ onTour, onEntry, onDismiss }: {
  onTour: () => void; onEntry: () => void; onDismiss: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  return <section className="product-welcome" aria-labelledby="customer-welcome">
    <h3 id="customer-welcome" ref={heading} tabIndex={-1}>Selamat datang di Gajian Terkendali</h3>
    <p>Jurnalmu sudah siap. Cek saldo awal di Ringkasan, lalu catat transaksi pertamamu.</p>
    <div className="product-help-actions">
      <Button variant="primary" onClick={onTour}>Ikuti tur singkat</Button>
      <Button onClick={onEntry}>Panduan Catat</Button>
      <Button variant="quiet" onClick={onDismiss}>Lewati sambutan</Button>
    </div>
  </section>;
}

const tour = [
  { title: 'Kenali Ringkasan', text: 'Lihat kas tersedia dan tabungan di Ringkasan. Gunakan Rencana untuk melihat anggaran dan jadwal gajian.' },
  { title: 'Buka Catat dari menu utama', text: 'Gunakan Catat untuk pemasukan, pengeluaran, atau pindah dana antar rekening.' },
  { title: 'Periksa transaksi di Riwayat', text: 'Setelah simpan terverifikasi, buka Riwayat untuk melihat transaksi dan membuat koreksi bila perlu. Pengaturan menyediakan panduan yang bisa dibuka lagi.' },
];

export function CustomerTour({ onClose, onEntry }: { onClose: () => void; onEntry: () => void }) {
  const [step, setStep] = useState(0);
  const final = step === tour.length - 1;
  return <Dialog title="Tur singkat GT2" onClose={onClose} drawer dragToClose className="product-sheet" closeText="Tutup">
    <div aria-live="polite">
      <p>Langkah {step + 1} dari {tour.length}</p>
      <h3>{tour[step].title}</h3>
      <p>{tour[step].text}</p>
    </div>
    <div className="product-help-actions">
      {step > 0 && <Button onClick={() => setStep(step - 1)}>Kembali</Button>}
      <Button variant="primary" onClick={final ? onEntry : () => setStep(step + 1)}>
        {final ? 'Buka Catat' : 'Lanjut'}
      </Button>
    </div>
  </Dialog>;
}

export function FirstTransactionHelp({ onClose }: { onClose: () => void }) {
  return <aside className="product-first-entry" aria-labelledby="first-entry">
    <h3 id="first-entry">Transaksi pertama</h3>
    <ol>
      <li>Pilih <strong>Masuk</strong>, <strong>Keluar</strong>, atau <strong>Pindah</strong> sesuai transaksimu.</li>
      <li>Isi nominal. Periksa tanggal, rekening, serta kategori jika tersedia.</li>
      <li>Simpan sekali. Setelah simpan terverifikasi, cek hasilnya di <strong>Riwayat</strong>.</li>
    </ol>
    <Button variant="quiet" onClick={onClose}>Tutup panduan Catat</Button>
  </aside>;
}

export function ActivationHelp() {
  return <details className="product-customer-help">
    <summary>Bantuan kode aktivasi dan akun Google</summary>
    <dl>
      <dt>Email aktivasi belum terlihat?</dt>
      <dd>Cek Inbox dan Spam pada alamat email pesanan. Jika belum ada, hubungi merchant melalui kanal pembelian dengan referensi order.</dd>
      <dt>Kode tidak berlaku atau akun Google berbeda?</dt>
      <dd>Salin kode utuh dari email dan periksa waktu berlakunya. Pilih akun Google dengan alamat yang sama persis dengan email pesanan. Jika kode kedaluwarsa, minta bantuan merchant. Jika jurnal sudah pernah diaktifkan, masuk dengan akun Google yang sama.</dd>
    </dl>
    <p>Simpan kode aktivasi, kata sandi, dan OTP untukmu sendiri.</p>
  </details>;
}

export function CustomerHelp({ onTour, onEntry }: { onTour?: () => void; onEntry?: () => void }) {
  return <section aria-labelledby="customer-help" className="product-customer-help">
    <h3 id="customer-help">Bantuan menggunakan GT2</h3>
    {onTour && onEntry && <div className="product-help-actions">
      <Button onClick={onTour}>Ikuti tur singkat</Button>
      <Button onClick={onEntry}>Panduan transaksi pertama</Button>
    </div>}
    <details>
      <summary>Pertanyaan umum</summary>
      <dl>
        <dt>Simpan masih tertunda?</dt>
        <dd>Biarkan tab terbuka. Pilih <strong>Periksa ulang simpan</strong> jika tersedia, lalu cek <strong>Riwayat</strong> sebelum mencatat ulang.</dd>
        <dt>Bagaimana membuka jurnal di perangkat lain?</dt>
        <dd>Masuk dengan akun Google yang dipakai saat menyiapkan jurnal. Jika diminta, pilih <strong>Hubungkan ulang Google</strong>. Jika jurnal lama belum ditemukan, hubungi bantuan sebelum menyiapkan jurnal baru.</dd>
        <dt>Di mana data tersimpan?</dt>
        <dd>GT2 menyimpan jurnal pribadi di Google Drive. Buka <strong>Pengaturan → Penyimpanan pribadi</strong> untuk melihat spreadsheet. Catat transaksi dan koreksi dari GT2.</dd>
        <dt>Bagaimana menghubungi bantuan?</dt>
        <dd>Balas email aktivasi atau hubungi merchant melalui kanal pembelian. Sertakan referensi order, waktu kejadian, perangkat, dan pesan kesalahan. Simpan kode aktivasi dan isi jurnal untukmu sendiri.</dd>
      </dl>
    </details>
    <details>
      <summary>Tambahkan GT2 ke Layar Utama</summary>
      <p>Buka alamat GT2 dari email aktivasi. Pintasan ini tetap memerlukan koneksi internet untuk masuk dan menyinkronkan jurnal.</p>
      <p><strong>iPhone, Safari.</strong> Buka menu Bagikan, pilih <strong>Tambah ke Layar Utama</strong>, lalu <strong>Tambah</strong>. Jika pilihannya belum terlihat, cari di <strong>Edit Tindakan</strong>. Jika ada pilihan <strong>Buka sebagai App Web</strong>, matikan agar pintasan terbuka di Safari.</p>
      <p><strong>Android, Chrome.</strong> Buka menu Lainnya (⋮), pilih <strong>Instal dan buat pintasan → Buat pintasan</strong>, lalu <strong>Tambahkan</strong>.</p>
    </details>
  </section>;
}
