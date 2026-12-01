import { describe, expect, it } from 'vitest';
import { alphaBuildConfig } from '../alpha/config';

const origin = 'https://gt2-native-alpha.pages.dev';
const clientId = '12345-synthetic.apps.googleusercontent.com';

describe('Connected Alpha build configuration', () => {
  it('keeps the exact dedicated origin and public OAuth client ID', () => {
    expect(alphaBuildConfig(origin, clientId)).toEqual({ origin, clientId });
    expect(alphaBuildConfig('https://gt2-native-alpha-2.pages.dev', clientId).origin)
      .toBe('https://gt2-native-alpha-2.pages.dev');
  });

  it.each([undefined, 'http://gt2-native-alpha.pages.dev', 'https://gajian-terkendali-lab.pages.dev',
    'https://*.pages.dev', 'https://preview.gt2-native-alpha.pages.dev', origin + '/', origin + '?x=1',
    origin + '#root', origin + ':443', origin + '\n', 'https://user@gt2-native-alpha.pages.dev', 'https://localhost',
  ])('rejects a missing, live or inexact origin (%s)', invalid => {
    expect(() => alphaBuildConfig(invalid, clientId)).toThrow('GT_ALPHA_ORIGIN');
  });

  it.each([undefined, 'secret-placeholder', '{"client_id":"value"}', 'gt2.apps.googleusercontent.com', clientId + '\n'])(
    'rejects a missing or malformed public client ID (%s)', invalid => {
      expect(() => alphaBuildConfig(origin, invalid)).toThrow('GT_ALPHA_GOOGLE_CLIENT_ID');
    },
  );
});
