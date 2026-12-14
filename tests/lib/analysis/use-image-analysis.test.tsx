import { describe, expect, mock, test } from 'bun:test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useImageAnalysis } from '@/lib/analysis/use-image-analysis';
import { AI_METADATA, fakeDeps, imageFile } from '../../components/helpers';

describe('useImageAnalysis', () => {
  test('runs metadata, C2PA and the worker for the chosen file', async () => {
    const fake = fakeDeps();
    const { result } = renderHook(() => useImageAnalysis(fake.deps));
    const file = imageFile();
    act(() => result.current.analyze(file));
    expect(result.current.state).toMatchObject({ file, previewUrl: 'blob:preview-1', metadataDone: false });
    expect(fake.workers.map((w) => w.file)).toEqual([file]);

    await act(async () => {
      fake.metadata.resolve(AI_METADATA);
      fake.noC2pa();
    });
    expect(result.current.state).toMatchObject({ metadata: AI_METADATA, metadataDone: true, c2paDone: true });

    act(() => fake.workers[0]!.send({ type: 'model', id: 1, modelId: 'smogy', pAI: 0.7, ms: 3 }));
    expect(result.current.state?.models.smogy).toEqual({ pAI: 0.7, ms: 3 });
  });

  test('download progress is kept apart from the run', () => {
    const fake = fakeDeps();
    const { result } = renderHook(() => useImageAnalysis(fake.deps));
    act(() => result.current.analyze(imageFile()));
    act(() => fake.workers[0]!.send({ type: 'progress', modelId: 'smogy', loaded: 5, total: 10 }));
    expect(result.current.downloads).toEqual({ smogy: { loaded: 5, total: 10 } });
  });

  test('failures still complete each stage', async () => {
    const fake = fakeDeps();
    const error = console.error;
    console.error = mock();
    const { result } = renderHook(() => useImageAnalysis(fake.deps));
    act(() => result.current.analyze(imageFile()));
    await act(async () => {
      fake.metadata.reject(new Error('corrupt'));
      fake.c2pa.reject(new Error('wasm failed'));
    });
    console.error = error;
    await waitFor(() => expect(result.current.state?.c2paDone).toBe(true));
    expect(result.current.state).toMatchObject({ metadataDone: true, metadata: undefined });
    expect(result.current.state?.c2pa?.error).toContain('wasm failed');
  });

  test('a new file replaces the previous run and frees its preview', () => {
    const fake = fakeDeps();
    const { result } = renderHook(() => useImageAnalysis(fake.deps));
    act(() => result.current.analyze(imageFile('a.png')));
    act(() => result.current.analyze(imageFile('b.png')));
    expect(fake.revoked).toEqual(['blob:preview-1']);
    expect(fake.workers.map((w) => w.unsubscribed)).toEqual([true, false]);
    expect(result.current.state?.file.name).toBe('b.png');
    // A late message from the first run is ignored.
    act(() => fake.workers[0]!.send({ type: 'done', id: 1 }));
    expect(result.current.state?.workerDone).toBe(false);
  });

  test('reset returns to the start and cleans up', () => {
    const fake = fakeDeps();
    const { result } = renderHook(() => useImageAnalysis(fake.deps));
    act(() => result.current.analyze(imageFile()));
    act(() => result.current.reset());
    expect(result.current.state).toBeNull();
    expect(fake.revoked).toEqual(['blob:preview-1']);
    expect(fake.workers[0]!.unsubscribed).toBe(true);
  });

  test('unmounting stops listening to the worker', () => {
    const fake = fakeDeps();
    const { result, unmount } = renderHook(() => useImageAnalysis(fake.deps));
    act(() => result.current.analyze(imageFile()));
    unmount();
    expect(fake.workers[0]!.unsubscribed).toBe(true);
  });
});
