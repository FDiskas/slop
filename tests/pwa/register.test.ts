import { describe, expect, mock, test } from 'bun:test';
import { registerServiceWorker, SW_PATH, UPDATE_INTERVAL_MS } from '@/pwa/register';

type Listener = () => void;

/** Minimal stand-ins for navigator.serviceWorker, document and setInterval. */
function fakeEnv({ controlled = false, failRegister = false } = {}) {
  const swListeners: Record<string, Listener[]> = {};
  const docListeners: Record<string, Listener[]> = {};
  const intervals: [Listener, number][] = [];
  const update = mock(() => Promise.resolve());
  const register = mock((_path: string, _options: RegistrationOptions) =>
    failRegister ? Promise.reject(new Error('blocked')) : Promise.resolve({ update })
  );
  const document = {
    visibilityState: 'hidden' as DocumentVisibilityState,
    addEventListener: (type: string, fn: Listener) => {
      docListeners[type] = [...(docListeners[type] ?? []), fn];
    },
  };
  const env = {
    navigator: {
      serviceWorker: {
        controller: controlled ? {} : null,
        register,
        addEventListener: (type: string, fn: Listener) => {
          swListeners[type] = [...(swListeners[type] ?? []), fn];
        },
      },
    } as unknown as Navigator,
    document: document as unknown as Document,
    setInterval: (fn: Listener, ms: number) => intervals.push([fn, ms]),
  };
  const emit = (target: Record<string, Listener[]>, type: string) => {
    for (const fn of target[type] ?? []) fn();
  };
  return {
    env,
    register,
    update,
    intervals,
    document,
    controllerChange: () => emit(swListeners, 'controllerchange'),
    visibilityChange: () => emit(docListeners, 'visibilitychange'),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('registerServiceWorker', () => {
  test('returns false without service worker support', () => {
    const env = { navigator: {} as Navigator, document: {} as Document, setInterval: () => 0 };
    expect(registerServiceWorker({}, env)).toBe(false);
  });

  test('registers sw.js so the browser always revalidates it', async () => {
    const fake = fakeEnv();
    expect(registerServiceWorker({}, fake.env)).toBe(true);
    expect(fake.register).toHaveBeenCalledWith(SW_PATH, { scope: './', updateViaCache: 'none' });
  });

  test('the first takeover means offline-ready, later ones an update', () => {
    const fake = fakeEnv();
    const onOfflineReady = mock();
    const onUpdated = mock();
    registerServiceWorker({ onOfflineReady, onUpdated }, fake.env);
    fake.controllerChange();
    expect(onOfflineReady).toHaveBeenCalledTimes(1);
    expect(onUpdated).not.toHaveBeenCalled();
    fake.controllerChange();
    expect(onUpdated).toHaveBeenCalledTimes(1);
  });

  test('a page that was already controlled reports an update straight away', () => {
    const fake = fakeEnv({ controlled: true });
    const onUpdated = mock();
    registerServiceWorker({ onUpdated }, fake.env);
    fake.controllerChange();
    expect(onUpdated).toHaveBeenCalledTimes(1);
  });

  test('checks for a new release periodically and when the tab becomes visible', async () => {
    const fake = fakeEnv();
    registerServiceWorker({}, fake.env);
    await flush();
    expect(fake.intervals.map(([, ms]) => ms)).toEqual([UPDATE_INTERVAL_MS]);
    fake.intervals[0]![0]();
    expect(fake.update).toHaveBeenCalledTimes(1);
    fake.visibilityChange(); // still hidden
    expect(fake.update).toHaveBeenCalledTimes(1);
    fake.document.visibilityState = 'visible';
    fake.visibilityChange();
    expect(fake.update).toHaveBeenCalledTimes(2);
  });

  test('a failed registration is logged, not thrown', async () => {
    const fake = fakeEnv({ failRegister: true });
    const warn = console.warn;
    const logged = mock();
    console.warn = logged;
    expect(registerServiceWorker({}, fake.env)).toBe(true);
    await flush();
    console.warn = warn;
    expect(logged).toHaveBeenCalled();
    expect(fake.intervals).toEqual([]);
  });
});
