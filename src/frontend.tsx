/**
 * Browser entry point. The production build prerenders <App /> into index.html
 * (see build.ts), so here we hydrate that markup; in development the root is
 * empty and is rendered from scratch, with hot reloading.
 */
import { StrictMode } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { App } from './App';
import './index.css';

const container = document.getElementById('root');
if (!container) throw new Error('#root element missing from index.html');

const app = (
  <StrictMode>
    <App />
  </StrictMode>
);

if (import.meta.hot) {
  // https://bun.com/docs/bundler/hot-reloading#import-meta-hot-data
  const data = import.meta.hot.data as { root?: Root };
  data.root ??= createRoot(container);
  data.root.render(app);
} else if (container.hasChildNodes()) {
  hydrateRoot(container, app);
} else {
  createRoot(container).render(app);
}
