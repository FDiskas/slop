/**
 * Test preload 2/2 (bunfig.toml), after setup-dom.ts: Testing Library binds
 * `screen` to document.body when it is first imported, so the DOM must exist.
 */
import { afterEach, expect } from 'bun:test';
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';

expect.extend(matchers);
afterEach(cleanup);
