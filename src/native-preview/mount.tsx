import { createRoot } from 'react-dom/client';
import { NativePreview } from './NativePreview';
import { PreviewController } from './controller';

export function mount(root: HTMLElement, mode: 'local' | 'sandbox' = 'local') {
  const controller = new PreviewController(() => new Date());
  createRoot(root).render(<NativePreview controller={controller} sandbox={mode === 'sandbox'} />);
}
