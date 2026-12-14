---
name: devcontainer-limits
description: The devcontainer cannot run Docker, nginx or a browser, and its disk is nearly full
keywords: [devcontainer, disk, docker, nginx, browser, aarch64, verification]
updated: 2026-12-14
---

### Rule / Fact
The devcontainer (aarch64) has no Docker, nginx, browser or fonts, and the disk is close to 100% full, with about 200 MB free.

### Why
- The browser behaviour (PWA, service worker, model download, CSP) and the container config can only be checked by tests here, not run.
- `bun run evaluate` downloads about 180 MB of models into `node_modules`, which can fill the disk.

### How to apply
- When reporting, tell the user which parts were verified only by tests.
- Run `df -h /` before large downloads, and delete scratch files afterwards.

Related: [[dokploy-docker]]
