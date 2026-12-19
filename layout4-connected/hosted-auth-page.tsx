import type { ReactNode } from 'react';
import { HostedWorkbookError, TITLE } from '../engineering/layout4/sheets-proof/protocol';
import type { SheetsWorkbookError } from '../engineering/layout4/sheets-proof/protocol';
import { DENSE_COLUMNS, DENSE_ROWS } from '../engineering/layout4/sheets-grid';
import googleMark from './google-brand.svg?inline';

export function GoogleMark() {
  return <img className="gt-auth-google-mark" src={googleMark} alt="" width="20" height="20" />;
}

export function HostedLoading({ message }: { message: string }) {
  return <main className="gt-auth gt-hosted-loading">
    <div className="gt-hosted-loading-content">
      <div className="gt-auth-brand" role="img" aria-label="Gajian Terkendali"><span className="gt-brand-symbol" aria-hidden="true" /></div>
      <span className="gt-hosted-spinner" aria-hidden="true" />
      <p role="status">{message}</p>
    </div>
  </main>;
}

export function WorkbookHelp({ issue }: { issue: SheetsWorkbookError }) {
  const verified = issue instanceof HostedWorkbookError ? issue : undefined;
  const topology = verified?.topology;
  const metadata = {
    unavailable: 'Belum dapat diperiksa',
    absent: 'Tidak terlihat dari akun dan aplikasi ini',
    'expected-shape': 'Format dasar sesuai. Isi jurnal belum diverifikasi.',
    unexpected: 'Format dasar berbeda',
  };
  const code = issue.detail ? issue.code + '-' + issue.detail : issue.code;
  return <details className="gt-auth-help" open>
    <summary>Detail bantuan workbook</summary>
    <dl>
      <div><dt>Kode bantuan</dt><dd><code>{code}</code></dd></div>
      {topology && <>
        <div><dt>Tab ditemukan</dt><dd>{topology.tabCount}{topology.title !== undefined && <> · <bdi>{topology.title}</bdi></>}</dd></div>
        {topology.type && topology.rows !== undefined && topology.columns !== undefined &&
          <div><dt>Grid ditemukan</dt><dd>{topology.type} · {topology.rows} baris × {topology.columns} kolom</dd></div>}
        <div><dt>Struktur yang diharapkan</dt><dd>{TITLE} · {DENSE_ROWS} baris × {DENSE_COLUMNS} kolom</dd></div>
        <div><dt>Metadata jurnal</dt><dd>{metadata[topology.guards]}</dd></div>
      </>}
    </dl>
    <a href={verified?.workbookUrl ?? 'https://drive.google.com/drive/my-drive'} target="_blank" rel="noopener noreferrer">
      {verified ? 'Buka workbook di Google Sheets' : 'Buka Google Drive'}
    </a>
  </details>;
}

export function HostedAuthPage({ children, onboarding }: { children: ReactNode; onboarding: boolean }) {
  return <main className="gt-auth connected-mvp-setup">
    <div className="gt-auth-copy">
      <p className="gt-auth-brand"><span className="gt-brand-symbol" aria-hidden="true" /> Gajian Terkendali</p>
      {!onboarding && <>
        <h1>Gaji lebih terarah.<br />Hidup lebih tenang.</h1>
        <p className="gt-auth-intro">Jurnal keuangan tersimpan di spreadsheet pribadi di Google Drive Anda.</p>
        <aside className="gt-auth-visual" aria-hidden="true">
          <div className="gt-preview">
            <div className="gt-preview-header"><strong>Ringkasan gajian</strong><span>Contoh</span></div>
            <div className="gt-preview-chart">
              <p>Kas tersedia</p>
              <strong>Rp3.847.500</strong>
              <svg viewBox="0 0 320 86" focusable="false">
                <path className="gt-preview-grid" d="M0 24h320M0 48h320M0 72h320" />
                <path className="gt-preview-line" d="M4 69H52V33H104V42H156V28H210V41H264V48H315" />
                <circle cx="315" cy="48" r="4" />
              </svg>
            </div>
            <div className="gt-preview-row"><span>Tabungan</span><strong>Rp650.000</strong></div>
            <div className="gt-preview-row"><span>Anggaran kebutuhan</span><strong>24%</strong></div>
            <div className="gt-preview-meter"><span /></div>
          </div>
        </aside>
      </>}
      {children}
      <footer className="gt-auth-alpha">Early Access · v1.0</footer>
    </div>
  </main>;
}
