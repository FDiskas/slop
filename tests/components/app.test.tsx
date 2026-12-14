import { describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { App } from '@/App';
import { FAQ, FEATURES, SITE } from '@/content/site';
import { MODELS } from '@/lib/detect/model-info';
import { prerenderApp } from '@/prerender';
import { AI_METADATA, fakeDeps, imageFile } from './helpers';

const chooseFile = (file: File) => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
};

describe('landing page', () => {
  test('has one h1, the features, the steps and the FAQ', () => {
    render(<App deps={fakeDeps().deps} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    for (const feature of FEATURES) expect(screen.getByRole('heading', { name: feature.title })).toBeInTheDocument();
    for (const item of FAQ) expect(screen.getByRole('button', { name: item.question })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(SITE.name) })).toHaveAttribute('href', './');
  });

  test('FAQ answers are in the HTML even when collapsed (for crawlers)', () => {
    render(<App deps={fakeDeps().deps} />);
    for (const item of FAQ) expect(document.body.textContent).toContain(item.answer);
  });
});

describe('checking an image', () => {
  test('shows the analysis as results arrive, then returns home', async () => {
    const fake = fakeDeps();
    render(<App deps={fake.deps} />);
    chooseFile(imageFile('cat.png'));

    expect(screen.getByRole('heading', { level: 1, name: 'Analysis of cat.png' })).toBeInTheDocument();
    expect(screen.getByText(/Reading metadata and Content Credentials/)).toBeInTheDocument();

    await act(async () => {
      fake.metadata.resolve(AI_METADATA);
      fake.noC2pa();
    });
    expect(screen.getByRole('heading', { level: 2, name: 'AI-generated' })).toBeInTheDocument();
    expect(screen.getByText(/Embedded prompt & settings/)).toBeInTheDocument();

    act(() => {
      for (const m of MODELS) fake.workers[0]!.send({ type: 'model', id: 1, modelId: m.id, pAI: 0.99, ms: 10 });
      fake.workers[0]!.send({ type: 'done', id: 1 });
    });
    expect(screen.queryByText(/The verdict may still change/)).not.toBeInTheDocument();
    expect(screen.getAllByText('99.0% AI')).toHaveLength(MODELS.length);

    fireEvent.click(screen.getByRole('link', { name: new RegExp(SITE.name) }));
    expect(screen.getByRole('heading', { level: 1, name: /Is this image/ })).toBeInTheDocument();
    expect(fake.revoked).toEqual(['blob:preview-1']);
  });
});

describe('prerendering', () => {
  test('the server HTML contains the landing copy', () => {
    const html = prerenderApp();
    expect(html).toContain('<h1');
    expect(html).toContain(FAQ[0]!.answer.slice(0, 40));
  });

  test('hydrates without mismatches', async () => {
    const container = document.createElement('div');
    container.innerHTML = prerenderApp();
    document.body.append(container);
    const recoverable = mock();
    const error = console.error;
    const logged = mock();
    console.error = logged;
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(
        container,
        <StrictMode>
          <App deps={fakeDeps().deps} />
        </StrictMode>,
        { onRecoverableError: recoverable }
      );
    });
    console.error = error;
    expect(recoverable).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
    act(() => root?.unmount());
    container.remove();
  });
});
