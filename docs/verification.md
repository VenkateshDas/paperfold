# Cloud verification

Run on 2026-12-02 in Codex Cloud with Node 24.22.3, Playwright 1.65.2 and headless Chromium 156.0.8078.79. The production app was served under `/paperfold/` and tested with Playwright’s Pixel 7 Android emulation. This was browser emulation. Physical OnePlus 15R hardware, Android’s system file picker and the operating-system install UI were outside the test environment.

| Check | Result |
| --- | --- |
| TypeScript and ESLint | Passed |
| npm audit | Zero known vulnerabilities reported |
| Vite production build | Passed with 4.51 MiB of static files before HTTP compression |
| Playwright | 17 passed, 0 failed, 0 skipped |
| PWA | Manifest parsed, service worker controlled the repository subpath, complete cache verified and repaired after a forced missing asset |
| Offline | Reopened the app and sample, imported a local synthetic PDF, saved it, and reopened it with networking disabled |
| Reader | Verified the expected PDF pixel color, touch swipe, portrait, landscape spread, pinch, pan, slider, thumbnails, jump, themes and focus mode |
| Local library | Explicit save, cover and search, reading position restoration, deduplication and deletion all passed |
| Encryption | Stored bytes lacked the PDF header. Correct passphrase opened offline, wrong passphrase and tampered ciphertext were rejected, and the protected record had no cover |
| PDF edge cases | Corrupted source, source password retry, cancellation and simulated IndexedDB quota failure passed |
| No document traffic | Recorded only local blob actions and cached static assets while importing and saving an untrusted synthetic PDF. No document-derived HTTP requests or uploads were observed |
| Standalone HTML | Downloaded HTML rendered and turned pages with network access disabled. Managed Chromium blocked direct `file://` navigation, so the test loaded the exact downloaded HTML into a fresh offline page |
| Public deployment | GitHub returned HTTP 403 for repository creation through the integration. The Pages workflow is configured in the source |

## Progressive rendering benchmark

The tests measured one cold document open per size after application assets were cached. First page time starts immediately before Playwright submits the synthetic file and ends when the page canvas is visible. Jump time includes opening and submitting the page-number dialog. Each synthetic page contains text and a colored vector shape. The measurements include browser-test overhead, vary across Cloud runs, and cannot predict image-heavy PDF performance or timing on a physical phone. Canvas count is the visible DOM count, with a bounded detached prefetch cache behind it. Peak process memory was unmeasured.

| Pages | Source bytes | First page | Jump to last page | Visible canvases |
| ---: | ---: | ---: | ---: | ---: |
| 10 | 3,194 | 397 ms | 187 ms | 1 |
| 50 | 13,436 | 341 ms | 163 ms | 1 |
| 100 | 26,247 | 416 ms | 188 ms | 1 |
| 200 | 51,918 | 414 ms | 155 ms | 1 |
| 500 | 128,981 | 446 ms | 166 ms | 1 |

Vite emits a chunk-size advisory for the large bundled PDF.js worker. The worker starts when a book opens. Offline preparation precaches it with the rest of the application.
