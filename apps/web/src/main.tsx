import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { clearOld } from './api.ts';
import { App } from './app.tsx';
import './styles/index.css';

clearOld();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js');
