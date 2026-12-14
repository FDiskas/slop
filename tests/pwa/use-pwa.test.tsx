import { describe, expect, mock, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import type { ServiceWorkerEvents } from '@/pwa/register';
import { useLaunchQueue, useOfflinePreparation, useOnlineStatus, useServiceWorker } from '@/pwa/use-pwa';
import { deferred, imageFile } from '../components/helpers';

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => value });
  window.dispatchEvent(new Event(value ? 'online' : 'offline'));
}

describe('useOnlineStatus', () => {
  test('follows online/offline events', () => {
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current).toBe(true);
    act(() => setOnline(false));
    expect(result.current).toBe(false);
    act(() => setOnline(true));
    expect(result.current).toBe(true);
  });
});

describe('useServiceWorker', () => {
  /** Captures the lifecycle callbacks the hook registers. */
  function setup(busy: boolean) {
    let events: ServiceWorkerEvents = {};
    const register = mock((e: ServiceWorkerEvents) => {
      events = e;
      return true;
    });
    const reload = mock();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: null } });
    const hook = renderHook(({ busy }) => useServiceWorker({ busy, enabled: true, register, reload }), {
      initialProps: { busy },
    });
    return { ...hook, register, reload, events: () => events };
  }

  test('does nothing when disabled (development)', () => {
    const register = mock(() => true);
    renderHook(() => useServiceWorker({ busy: false, enabled: false, register }));
    expect(register).not.toHaveBeenCalled();
  });

  test('reports when the app is ready offline', () => {
    const { result, events } = setup(false);
    expect(result.current.offlineReady).toBe(false);
    act(() => events().onOfflineReady?.());
    expect(result.current.offlineReady).toBe(true);
  });

  test('reloads onto a new release straight away when idle', () => {
    const { events, reload } = setup(false);
    act(() => events().onUpdated?.());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('never reloads in the middle of an analysis', () => {
    const { events, reload, rerender } = setup(false);
    rerender({ busy: true });
    act(() => events().onUpdated?.());
    expect(reload).not.toHaveBeenCalled();
  });

  test('registers once, whatever the busy state does', () => {
    const { register, rerender } = setup(false);
    rerender({ busy: true });
    rerender({ busy: false });
    expect(register).toHaveBeenCalledTimes(1);
  });
});

describe('useOfflinePreparation', () => {
  test('goes from idle to working to done', async () => {
    const download = deferred<void>();
    const persistStorage = mock(async () => true);
    const { result } = renderHook(() => useOfflinePreparation({ persistStorage, download: () => download.promise }));
    expect(result.current.status).toBe('idle');
    let done: Promise<void> | undefined;
    act(() => {
      done = result.current.prepare();
    });
    expect(result.current.status).toBe('working');
    await act(async () => {
      download.resolve();
      await done;
    });
    expect(result.current.status).toBe('done');
    expect(persistStorage).toHaveBeenCalled();
  });

  test('reports a failed download', async () => {
    const { result } = renderHook(() =>
      useOfflinePreparation({ persistStorage: async () => false, download: () => Promise.reject(new Error('quota')) })
    );
    await act(() => result.current.prepare());
    expect(result.current.status).toBe('error');
  });
});

describe('useLaunchQueue', () => {
  test('opens a file handed over by the operating system', async () => {
    let consumer: ((params: { files: { getFile: () => Promise<File> }[] }) => Promise<void>) | undefined;
    Object.assign(window, { launchQueue: { setConsumer: (fn: typeof consumer) => (consumer = fn) } });
    const onFile = mock();
    renderHook(() => useLaunchQueue(onFile));
    const file = imageFile();
    await consumer?.({ files: [{ getFile: async () => file }] });
    await consumer?.({ files: [] });
    expect(onFile.mock.calls).toEqual([[file]]);
    Reflect.deleteProperty(window, 'launchQueue');
  });
});
