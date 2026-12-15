const GT2_NOTICE = 'from:notification@lynk.id subject:"Sales notification"';
const GT2_ORIGIN = 'https://gt2-customer-alpha.pages.dev';
const GT2_RETENTION = 48 * 60 * 60 * 1000;
const GT2_LIMIT = 8;

function gt2CheckMailQuota() {
  const remaining = MailApp.getRemainingDailyQuota();
  console.log('Penerima MailApp tersisa: ' + remaining);
  return remaining;
}

function gt2SendOwnerSmoke() {
  const properties = PropertiesService.getScriptProperties();
  const marker = 'gt2.owner.delivery.smoke';
  const recipient = properties.getProperty('GT2_OWNER_TEST_EMAIL');
  const who = Session.getEffectiveUser().getEmail().toLowerCase();
  if (!recipient || recipient.toLowerCase() !== who) {
    throw new Error('Uji harus dikirim ke akun pemilik skrip dengan kuota tersedia.');
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    if (properties.getProperty(marker) || !gt2CheckMailQuota()) return;
    properties.setProperty(marker, 'reserved');
    MailApp.sendEmail({
      to: recipient,
      subject: 'GT2 fulfillment – uji pengiriman owner',
      body: 'Ini uji pengiriman. Tidak ada activation key atau hak lisensi.\n\nBuka GT2: ' + GT2_ORIGIN + '/',
    });
    properties.setProperty(marker, 'sent');
  } finally {
    lock.releaseLock();
  }
}

function gt2FulfillNewOrders() {
  gt2FulfillBatch_();
}

function gt2FulfillAcceptance() {
  const ref = PropertiesService.getScriptProperties().getProperty('GT2_ACCEPTANCE_ORDER_ID') || '';
  if (!/^[a-f0-9]{32}$/.test(ref)) throw new Error('Tetapkan satu Order ID acceptance terlebih dahulu.');
  gt2FulfillBatch_(ref);
}

function gt2CheckGmailReadOnly() {
  const result = Gmail.Users.Messages.list('me', { q: GT2_NOTICE + ' after:' + Math.ceil(Date.now() / 1000), maxResults: 1 });
  console.log('Gmail baca-saja tersedia: ' + Boolean(result));
}

function gt2ProbeIssuer() {
  const config = PropertiesService.getScriptProperties().getProperties();
  const response = gt2RequestIssuer_(config, { mode: 'probe' });
  if (response.getResponseCode() !== 200 || JSON.parse(response.getContentText()).result !== 'probe-ok') {
    throw new Error('Probe issuer gagal. HTTP ' + response.getResponseCode());
  }
  console.log('Probe issuer: siap.');
}

function gt2RequestIssuer_(config, payload) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(config.GT2_FULFILLMENT_TOKEN || '') ||
      !config.GT2_ACCESS_CLIENT_ID || !config.GT2_ACCESS_CLIENT_SECRET) {
    throw new Error('Autentikasi issuer belum dikonfigurasi.');
  }
  return UrlFetchApp.fetch(GT2_ORIGIN + '/auth/lynk/fulfillment', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + config.GT2_FULFILLMENT_TOKEN,
      'CF-Access-Client-Id': config.GT2_ACCESS_CLIENT_ID,
      'CF-Access-Client-Secret': config.GT2_ACCESS_CLIENT_SECRET,
    },
    payload: JSON.stringify(payload),
    followRedirects: false,
    muteHttpExceptions: true,
  });
}

function gt2ReadGmailRaw_(id) {
  const response = UrlFetchApp.fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + id +
    '?format=raw&fields=id,internalDate,raw', {
    method: 'get',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    followRedirects: false,
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) throw new Error('Gmail raw gagal. HTTP ' + response.getResponseCode());
  const message = JSON.parse(response.getContentText());
  if (message.id !== id) throw new Error('Gmail mengembalikan ID yang berbeda.');
  return message;
}

function gt2FulfillBatch_(acceptanceReference) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(500)) return;
  try {
    const properties = PropertiesService.getScriptProperties();
    const config = properties.getProperties();
    const cutoff = Number(config.GT2_FULFILLMENT_CUTOFF_MS);
    if ((!acceptanceReference && config.GT2_FULFILLMENT_ENABLED !== 'true') || !Number.isSafeInteger(cutoff) || cutoff <= 0 ||
        !/^[A-Za-z0-9_-]{43}$/.test(config.GT2_FULFILLMENT_TOKEN || '') ||
        !config.GT2_ACCESS_CLIENT_ID || !config.GT2_ACCESS_CLIENT_SECRET) return;
    let remaining = MailApp.getRemainingDailyQuota();
    if (remaining < 1) return;
    const now = Date.now();
    const after = Math.max(cutoff, now - GT2_RETENTION / 2);
    for (const [key, value] of Object.entries(config)) {
      if ((key.startsWith('gt2.mail.') || key.startsWith('gt2.msg.')) &&
          Number(value.split(':')[0]) < now - GT2_RETENTION) {
        properties.deleteProperty(key);
      }
    }
    let pageToken;
    // Follow at most two bounded pages. Record backlog so an operator can pick up an older order.
    for (let page = 0; page < 2; page += 1) {
      const list = Gmail.Users.Messages.list('me', {
        q: GT2_NOTICE + ' after:' + Math.floor(after / 1000) + (acceptanceReference ? ' "' + acceptanceReference + '"' : ''),
        maxResults: GT2_LIMIT,
        ...(pageToken && { pageToken }),
      });
      if (acceptanceReference) console.log('Acceptance: kandidat Gmail ' + (list.messages || []).length + '.');
      for (const { id } of list.messages || []) {
        if (remaining < 1) return;
        if (!/^[a-f0-9]{8,64}$/.test(id)) continue;
        const messageKey = 'gt2.msg.' + id;
        if (properties.getProperty(messageKey)) {
          if (acceptanceReference) console.log('Acceptance: notifikasi sudah dicatat.');
          continue;
        }
        const message = gt2ReadGmailRaw_(id);
        const receivedAt = Number(message.internalDate);
        if (!Number.isSafeInteger(receivedAt) || receivedAt < after || receivedAt > now + 60000 ||
            typeof message.raw !== 'string' || message.raw.length > 86000) {
          if (acceptanceReference) console.log('Acceptance: metadata Gmail di luar kontrak. ' +
            JSON.stringify({ validTime: Number.isSafeInteger(receivedAt), afterCutoff: receivedAt >= after,
              beforeLimit: receivedAt <= now + 60000, rawAvailable: typeof message.raw === 'string',
              rawWithinLimit: typeof message.raw === 'string' && message.raw.length <= 86000 }));
          continue;
        }
        const response = gt2RequestIssuer_(config, { raw: message.raw, receivedAt, ...(acceptanceReference && { acceptanceReference }) });
        if (acceptanceReference) console.log('Acceptance: issuer HTTP ' + response.getResponseCode() + '.');
        if (response.getResponseCode() === 400) {
          if (!acceptanceReference) properties.setProperty(messageKey, now + ':rejected');
          continue;
        }
        if (response.getResponseCode() !== 200) {
          console.warn('Fulfillment tertunda. HTTP ' + response.getResponseCode());
          return;
        }
        const approval = JSON.parse(response.getContentText());
        if (acceptanceReference && ['awaiting-proof', 'held', 'ready'].includes(approval.result)) {
          console.log('Acceptance: status issuer ' + approval.result + '.');
        }
        if (approval.result === 'awaiting-proof') continue;
        if (approval.result === 'held') {
          properties.setProperty(messageKey, now + ':held');
          continue;
        }
        if (approval.result !== 'ready') throw new Error('Status issuer tidak dikenal.');
        if (!/^[A-Za-z0-9_-]{43}$/.test(approval.order) ||
            !/^[a-z0-9][a-z0-9._%+-]*@[a-z0-9.-]+\.[a-z0-9]+$/i.test(approval.buyer) ||
            !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(approval.receipt)) {
          throw new Error('Respons issuer tidak valid.');
        }
        const key = 'gt2.mail.' + approval.order;
        if (properties.getProperty(key)) {
          properties.setProperty(messageKey, now + ':duplicate');
          continue;
        }
        properties.setProperty(key, now + ':reserved');
        try {
          MailApp.sendEmail({
            to: approval.buyer,
            subject: 'Aktivasi Gajian Terkendali 2.0',
            body: 'Buka ' + GT2_ORIGIN + '/ lalu masukkan kode aktivasi berikut.\n\n' +
              approval.receipt + '\n\nMasuk dengan akun Google yang sama dengan email pembelian. Kode berlaku satu jam.',
          });
          properties.setProperty(key, now + ':sent');
          properties.setProperty(messageKey, now + ':sent');
          remaining -= 1;
          if (acceptanceReference) {
            console.log('Acceptance: satu email dikirim.');
            return;
          }
        } catch {
          console.warn('Hasil pengiriman tidak pasti; reservasi ditahan untuk pemeriksaan operator.');
          return;
        }
      }
      pageToken = list.nextPageToken;
      if (!pageToken) return;
    }
    console.warn('Backlog lebih besar dari batas batch. Periksa antrean secara manual.');
  } finally {
    lock.releaseLock();
  }
}
