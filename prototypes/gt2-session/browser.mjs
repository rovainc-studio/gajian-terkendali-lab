const status = document.querySelector('#status');
const connect = document.querySelector('#connect');
const disconnect = document.querySelector('#disconnect');
let session;
let access;

async function request(path, mutate = false, csrf) {
  const response = await fetch(path, {
    method: mutate ? 'POST' : 'GET',
    cache: 'no-store',
    headers: csrf ? { 'X-GT2-CSRF': csrf } : undefined,
  });
  if (!response.ok) throw new Error('Sesi harus diperiksa ulang.');
  return response.json();
}

function showDisconnected(message) {
  session = undefined;
  access = undefined;
  status.textContent = message;
  connect.hidden = false;
  disconnect.hidden = true;
}

async function restore() {
  session = await request('/auth/state');
  if (!session.authenticated) return showDisconnected('Belum masuk.');
  access = await request('/auth/refresh', true, session.csrf);
  if (!access.accessToken || access.expiresAt <= Date.now()) throw new Error('Token fiktif berakhir.');
  status.textContent = 'Sesi pulih tanpa klik. Token akses fiktif siap di memori tab.';
  disconnect.hidden = false;
}

connect.addEventListener('click', async () => {
  connect.disabled = true;
  try {
    const { next } = await request('/auth/start', true);
    location.assign(next);
  } catch {
    status.textContent = 'Sesi fiktif gagal dimulai.';
    connect.disabled = false;
  }
});

disconnect.addEventListener('click', async () => {
  disconnect.disabled = true;
  access = undefined;
  try {
    await request('/auth/logout', true, session.csrf);
    showDisconnected('Sesi ditutup.');
  } catch {
    status.textContent = 'Sesi belum bisa ditutup. Coba keluar lagi.';
  } finally {
    disconnect.disabled = false;
  }
});

void restore().catch(() => showDisconnected('Sesi fiktif perlu dibuka ulang.'));
