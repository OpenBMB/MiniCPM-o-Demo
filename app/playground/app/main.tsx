import '../shared/polyfills';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { mobileEntryUrl } from '../mobile/device';
import './styles.css';

const mobile = mobileEntryUrl();
if (mobile) location.replace(mobile);
else createRoot(document.getElementById('root')!).render(<App />);
