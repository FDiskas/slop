---
name: bun-test-gotchas
description: Bun script naming and test preload ordering traps in this repo
keywords: [bun check, package scripts, verify, happy-dom, transformers, preload, testing-library]
updated: 2026-12-14
---

### Rule / Fact
- Never add a package.json script named `check`. The combined gate is `verify`.
- The test preload order in `bunfig.toml` is fixed: `tests/setup-dom.ts`, then `tests/setup-testing-library.ts`.

### Why
- A package script named `check` overrides `bun check`, the type checker that CLAUDE.md requires.
- transformers.js chooses its image backend when it is imported. With happy-dom present it assumes a browser and uses `<canvas>`, which fails, so `setup-dom.ts` imports it before registering the DOM.
- Testing Library binds `screen` to `document.body` on its first import, so it must load after the DOM exists.
- `setup-dom.ts` puts Bun's own Blob, File, fetch and stream classes back after registering happy-dom, so binary parsing behaves as it does in browsers.

### How to apply
- If you add a global that happy-dom shadows and the tests need Bun's version, add it to `NATIVE_GLOBALS` in `tests/setup-dom.ts`.
