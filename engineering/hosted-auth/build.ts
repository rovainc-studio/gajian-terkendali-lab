import { alphaBuildConfig } from '../../alpha/config.ts';

export const privateOrigin = 'https://gt2-connected-alpha.pages.dev';

export function hostedBuild(mode: string) {
  const commercial = mode === 'hosted-commercial';
  const persistent = commercial || mode === 'hosted-session';
  const origin = commercial ? process.env.GT2_CUSTOMER_ORIGIN : process.env.GT_ALPHA_ORIGIN;
  if (commercial ? !origin || /^https:\/\/gt2-(?:connected|native|daily).*\.pages\.dev$/.test(origin) : origin !== privateOrigin) {
    throw new Error(commercial ? 'Gunakan GT2_CUSTOMER_ORIGIN pada proyek Pages pelanggan terpisah.'
      : 'Gunakan origin Connected privat yang dipatok.');
  }
  return { ...alphaBuildConfig(origin, process.env.GT_ALPHA_GOOGLE_CLIENT_ID), commercial, persistent,
    output: commercial ? 'dist-layout4-hosted-commercial' : persistent ? 'dist-layout4-hosted-session' : 'dist-layout4-hosted-connected' };
}
