import { expect, it } from 'vitest';
import { protectedOrigin, v050ProtectedBuildConfig } from '../alpha-v050/config';

const publicClient = '12345-synthetic.apps.googleusercontent.com';

it('permits only the approved M1 apex and a valid public client ID', () => {
  expect(v050ProtectedBuildConfig(protectedOrigin, publicClient)).toEqual({ origin: protectedOrigin, clientId: publicClient });
  for (const origin of [undefined, 'http://gt2-native-alpha.pages.dev', 'https://branch.gt2-native-alpha.pages.dev',
    'https://gajian-terkendali-lab.pages.dev', 'https://another.pages.dev', protectedOrigin + '/', protectedOrigin + ':443',
    protectedOrigin + '?preview=1', protectedOrigin + '#root']) {
    expect(() => v050ProtectedBuildConfig(origin, publicClient)).toThrow('GT_ALPHA_ORIGIN');
  }
  expect(() => v050ProtectedBuildConfig(protectedOrigin, 'synthetic-secret')).toThrow('GT_ALPHA_GOOGLE_CLIENT_ID');
});
