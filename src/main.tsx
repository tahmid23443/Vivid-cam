import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initPWA } from './engine/pwaManager';
import './index.css';

// Register Workbox offline engine, persistent storage & seamless PWA updates
initPWA();

createRoot(document.getElementById('root')!).render(<App />);
