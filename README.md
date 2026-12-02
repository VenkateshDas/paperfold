# Paperfold

Paperfold is a mobile-first PDF reader and offline flipbook library. It takes a PDF from your phone’s file picker, renders it locally with PDF.js, and gives you the option to save a local copy. Hosting serves the static application and a public sample. No account is needed to use the reader.

## Install and read on Android

1. Open the deployed HTTPS URL in an up-to-date **Chrome** browser. Wait for **Offline ready**. If it says **Offline incomplete**, tap the indicator and download the missing files while connected.
2. Tap Chrome’s **⋮** menu, then **Add to Home screen → Install**, or **Install app** if that wording appears. Open Paperfold from your Home screen.
3. Tap **Import PDF** and choose a file available on your phone. A cloud-storage picker may only offer a PDF offline if you previously downloaded it. Try the included **Field Notes** sample first if you want to test the reader.
4. Swipe or use the navigation buttons. Rotate your phone for a two-page spread, except for the cover or an unpaired final page. Pinch to zoom, then drag to pan. Tap the page counter to jump, or use the slider and thumbnails. The settings menu has themes, quality, fullscreen where supported, and HTML export.
5. Tap the **bookmark** and **Save on this device** to keep the PDF and restore your page after closing the app. Optional password protection requires a separate passphrase. **Recently opened** also includes session-only entries, which can resume if you select the same original again during that session.
6. Switch on airplane mode to verify that the installed app opens, a saved PDF loads, and an on-device PDF can still be imported. Keep your originals. Under **Help & privacy**, **Keep offline data** asks your browser for persistent storage, which it can decline.
7. To remove a saved copy, tap its trash icon and confirm. Paperfold removes its PDF data, generated cover and reading position from its library. If you exported or copied it elsewhere, delete those files separately.

**Export on mobile.** In the reader open **Reading settings → Export HTML → Create HTML file → Download HTML**. The result is an unencrypted, self-contained flipbook of rendered images with navigation and no network dependencies. Local opening depends on the browser and file handler. For reliable offline reading, install Paperfold. For sharing across phones, send the original PDF by a channel you trust and have the recipient import it in their copy of Paperfold. See the compatibility notes. [Security and compatibility](docs/security.md)

## Deploy to GitHub Pages from your phone

If your repository already contains this project, start at step 3.

1. Sign in to GitHub in Chrome and create an empty **public** repository, for example named **paperfold**. A public repository can use free GitHub Pages. Do this in the account where you want the site hosted. [New repository](https://github.com/new)
2. Share the repository URL with Codex Cloud and give the GitHub connection write access to the repository if prompted. The project must be pushed to the default branch, including `.github/workflows/pages.yml` and `package-lock.json`. Keep all private PDFs out of the repository. If GitHub rejects a push that creates the Actions workflow, an authorized connection that can write workflow files is required.
3. Open the repository in your phone browser. If **Settings** is hidden, choose **Desktop site** from Chrome’s **⋮** menu. Open **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. Open the **Actions** tab, choose **Test and deploy Paperfold**, and select **Run workflow** on the default branch. If the workflow has already succeeded, use that run. The workflow lints, type-checks, audits dependencies, runs the Chromium tests, and publishes the build when permissions allow.
5. Open the deployed URL from **Settings → Pages** or the deployment job. Keep HTTPS enabled. Use that same URL and browser profile for future reading. An internal Cloud preview and a public Pages deployment have separate libraries. [GitHub Pages publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Build and test in Codex Cloud

Use Node 24, Python 3.12 or later and Chromium. The build uses relative URLs so it works at a GitHub Pages repository subpath. The automated suite serves the production build under `/paperfold/` and uses Playwright’s Pixel 7 mobile emulation.

```sh
npm ci
python3 -m pip install -r tests/requirements.txt
npx playwright install chromium
npm run lint
npm run typecheck
npm audit
npm test
npm run build
```

In Cloud with system Chromium, set `PAPERFOLD_CHROMIUM=/usr/bin/chromium` for Playwright. `PAPERFOLD_PYTHON` optionally selects the interpreter for the encrypted-source fixture. Serve the production build over HTTPS or localhost to exercise service-worker functionality. Use `node scripts/serve.mjs` for a local production check.

- [Security, privacy and compatibility](docs/security.md)
- [Test results and benchmarks](docs/verification.md)
- [Field Notes sample PDF](public/field-notes.pdf) is an original, CC0 public-domain dedication. [Sample generator](scripts/sample.mjs)
