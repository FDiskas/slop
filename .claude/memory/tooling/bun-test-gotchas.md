---
name: bun-test-gotchas
description: Bun script naming, test preload ordering, and TypeScript 7 tooling traps in this repo
keywords: [bun check, package scripts, verify, happy-dom, transformers, preload, testing-library, typescript 7, ast, compiler api]
updated: 2026-12-14
---

### Rule / Fact
- Never add a package.json script named `check`. The combined gate is `verify`.
- The test preload order in `bunfig.toml` is fixed: `tests/setup-dom.ts`, then `tests/setup-testing-library.ts`.
- The installed `typescript` is 7.x (native Go port). It has no JavaScript compiler API, so scripts cannot `import ts from 'typescript'` to walk the AST.

### Why
- A package script named `check` overrides `bun check`, the type checker that CLAUDE.md requires.
- transformers.js chooses its image backend when it is imported. With happy-dom present it assumes a browser and uses `<canvas>`, which fails, so `setup-dom.ts` imports it before registering the DOM.
- Testing Library binds `screen` to `document.body` on its first import, so it must load after the DOM exists.
- `setup-dom.ts` puts Bun's own Blob, File, fetch and stream classes back after registering happy-dom, so binary parsing behaves as it does in browsers.

### How to apply
- For code scans (argument counts, names), use regex scripts or `bun check` diagnostics, not the TypeScript AST.
- If you add a global that happy-dom shadows and the tests need Bun's version, add it to `NATIVE_GLOBALS` in `tests/setup-dom.ts`.
