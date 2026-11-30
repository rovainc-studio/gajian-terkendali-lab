import { mount } from '../src/native-preview/mount';
import '../src/m2/shell.css';
import '../src/native-preview/preview.css';
import './sandbox.css';

if (import.meta.env.PROD && import.meta.env.MODE === 'sandbox') {
  mount(document.getElementById('root')!, 'sandbox');
}
