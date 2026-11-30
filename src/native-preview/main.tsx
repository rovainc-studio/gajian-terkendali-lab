if (import.meta.env.DEV && import.meta.env.MODE === 'native-preview' &&
    location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  void import('./mount').then(({ mount }) => mount(document.getElementById('root')!));
}
