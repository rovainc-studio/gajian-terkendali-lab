const pagesOrigin = /^https:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.pages\.dev$/;
const clientIdPattern = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;

export function alphaBuildConfig(origin: string | undefined, clientId: string | undefined) {
  const candidate = pagesOrigin.exec(origin ?? '');
  const project = candidate?.[1];
  if (!origin || candidate?.[0] !== origin || !project || project === 'gajian-terkendali-lab') {
    throw new Error('GT_ALPHA_ORIGIN harus berupa origin HTTPS apex dari proyek Pages terpisah, tanpa path atau port.');
  }
  if (!clientId || clientIdPattern.exec(clientId)?.[0] !== clientId) {
    throw new Error('GT_ALPHA_GOOGLE_CLIENT_ID harus berupa ID publik OAuth Web M1.');
  }
  return { origin, clientId };
}
