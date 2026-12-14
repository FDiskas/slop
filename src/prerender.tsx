import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { App } from './App';

/** Static HTML of the landing page, inlined into dist/index.html for crawlers and a fast first paint. */
export function prerenderApp(): string {
  return renderToString(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
