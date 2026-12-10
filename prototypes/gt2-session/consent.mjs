const form = document.querySelector('form');
const status = document.querySelector('[role="status"]');
const submit = form.querySelector('button[type="submit"]');

form.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true;
  try {
    const response = await fetch('/fixture/consent', {
      method: 'POST',
      cache: 'no-store',
      body: new URLSearchParams(new FormData(form)),
    });
    if (!response.ok) throw new Error('Sesi fiktif ditolak.');
    const { next } = await response.json();
    location.replace(next);
  } catch {
    status.textContent = 'Izin fiktif gagal diberikan.';
    submit.disabled = false;
  }
});
