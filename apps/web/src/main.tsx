import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { clearOld } from './api.ts';
import { App } from './app.tsx';
import { applyDisplay } from './display.ts';
import { loadRest } from './screens.tsx';
import { endSplash } from './splash.ts';
import './styles/index.css';

clearOld();
applyDisplay();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
endSplash();

if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js');
// Once the first page stands: from then on no tap waits for a file, and none asks for one that a newer version has replaced.
if (import.meta.env.PROD) window.addEventListener('load', () => { setTimeout(() => void loadRest(), 3000); });
