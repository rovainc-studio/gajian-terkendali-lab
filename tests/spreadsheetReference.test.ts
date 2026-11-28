import { expect, test } from 'vitest';
import { parseSpreadsheetReference } from '../src/google/spreadsheetReference';

const id = 'Dummy_ID-1234567890';
const link = 'https://docs.google.com/spreadsheets/d/' + id;

test.each([
  ['ID mentah', id, id],
  ['ID dengan spasi di tepi', '  ' + id + '  ', id],
  ['ID sepanjang 10 karakter', 'A'.repeat(10), 'A'.repeat(10)],
  ['ID sepanjang 150 karakter', 'A'.repeat(150), 'A'.repeat(150)],
  ['URL dasar', link, id],
  ['skema dan host huruf besar', link.replace('https://docs.google.com', 'HTTPS://DOCS.GOOGLE.COM'), id],
  ['URL edit dengan query dan fragment', link + '/edit?usp=sharing&gid=0#gid=0', id],
  ['URL salin dengan spasi di tepi', '  ' + link + '/copy  ', id],
  ['URL pratinjau', link + '/preview', id],
  ['URL tampilan dengan indeks akun', 'https://docs.google.com/spreadsheets/u/1/d/' + id + '/view', id],
  ['URL panjang dengan query', link + '/edit?ignored=' + 'a'.repeat(200), id],
])('menerima %s dan meneruskan ID saja', (_name, input, expected) => {
  expect(parseSpreadsheetReference(input)).toBe(expected);
});

test.each([
  ['input kosong', '   '],
  ['ID pendek', 'A'.repeat(9)],
  ['ID terlalu panjang', 'A'.repeat(151)],
  ['karakter ID terlarang', 'Dummy.ID-1234567890'],
  ['protokol HTTP', link.replace('https:', 'http:')],
  ['URL relatif', link.replace('https:', '')],
  ['skema JavaScript', 'javascript:alert(1)'],
  ['host asing', link.replace('docs.google.com', 'example.com')],
  ['host dengan subdomain penyamar', link.replace('docs.google.com', 'docs.google.com.example.com')],
  ['host dengan port', link.replace('docs.google.com', 'docs.google.com:443')],
  ['host dengan titik di akhir', link.replace('docs.google.com', 'docs.google.com.')],
  ['userinfo', link.replace('docs.google.com', 'user:pass@docs.google.com')],
  ['userinfo yang menyamar sebagai host', link.replace('docs.google.com', 'docs.google.com@example.com')],
  ['host percent-encoded', link.replace('docs.google.com', 'docs%2egoogle.com')],
  ['tab di dalam host', link.replace('google', 'goo\tgle')],
  ['backslash di path', link.replace('/spreadsheets/', '/spreadsheets\\')],
  ['path untuk Google Docs', link.replace('/spreadsheets/', '/document/')],
  ['path dengan dot-segment', link.replace('/d/', '/temp/../d/')],
  ['slash tambahan dalam ID', link.replace(id, id + '/other')],
  ['ID percent-encoded', link.replace(id, '%44' + id.slice(1))],
  ['slash percent-encoded', link.replace(id, id + '%2Fedit')],
  ['alamat publikasi Sheets', link.replace('/d/', '/d/e/') + '/pubhtml'],
  ['ID terlalu panjang dalam URL', link.replace(id, 'A'.repeat(151))],
  ['spasi di dalam ID URL', link.replace(id, 'Dummy ID-1234567890')],
])('menolak %s', (_name, input) => {
  expect(parseSpreadsheetReference(input)).toBeUndefined();
});
