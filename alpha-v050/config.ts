import { alphaBuildConfig } from '../alpha/config.ts';

export const protectedOrigin = 'https://gt2-native-alpha.pages.dev';

export function v050ProtectedBuildConfig(origin: string | undefined, clientId: string | undefined) {
  if (origin !== protectedOrigin) {
    throw new Error('GT_ALPHA_ORIGIN harus tepat https://gt2-native-alpha.pages.dev.');
  }
  return alphaBuildConfig(origin, clientId);
}
