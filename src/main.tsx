import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// document.getElementById('root') is guaranteed by index.html: the root div is
// statically present in the markup, so the non-null assertion is safe here.
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
