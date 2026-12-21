#!/usr/bin/env node
/**
 * Project AURA — Playwright Browser Automation Worker (Phase 5)
 *
 * Reads a single JSON command from stdin (or argv[2]), executes the requested
 * browser action with explicit timeouts using `playwright` or `playwright-core`,
 * and writes a structured JSON response to stdout.
 *
 * Never fabricates results when Playwright is not installed.
 */

const DEFAULT_TIMEOUT_MS = 25_000;

async function readInput() {
  if (process.argv[2]) {
    return JSON.parse(process.argv[2]);
  }
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    throw new Error("Empty command payload passed to browser-worker.mjs.");
  }
  return JSON.parse(raw);
}

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {
    try {
      return await import("playwright-core");
    } catch {
      return null;
    }
  }
}

function emit(result, exitCode = 0) {
  process.stdout.write(JSON.stringify(result) + "\n");
  process.exit(exitCode);
}

async function main() {
  let req;
  try {
    req = await readInput();
  } catch (err) {
    emit(
      {
        ok: false,
        action: "parse",
        error: `Invalid browser worker input: ${err.message}`,
      },
      1
    );
    return;
  }

  const pw = await loadPlaywright();
  if (!pw || !pw.chromium) {
    emit(
      {
        ok: false,
        action: req.action || "unknown",
        error: "Playwright is not installed in this environment.",
        install_hint:
          "Install it with `npm install playwright && npx playwright install chromium` (or `npm install playwright-core` when using local Google Chrome).",
      },
      2
    );
    return;
  }

  const launchOpts = {
    headless: Boolean(req.headless),
  };
  if (req.executablePath) {
    launchOpts.executablePath = req.executablePath;
  } else {
    launchOpts.channel = "chrome";
  }

  let browser;
  try {
    try {
      browser = await pw.chromium.launch(launchOpts);
    } catch {
      // Fall back to Playwright-managed Chromium if system Chrome channel is absent.
      delete launchOpts.channel;
      browser = await pw.chromium.launch(launchOpts);
    }

    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);

    let title = null;
    let url = null;
    let extracted_text = null;

    switch (req.action) {
      case "navigate":
      case "search": {
        await page.goto(req.url, { waitUntil: "domcontentloaded" });
        title = await page.title();
        url = page.url();
        break;
      }
      case "click": {
        if (req.url) {
          await page.goto(req.url, { waitUntil: "domcontentloaded" });
        }
        await page.locator(req.selector).first().click();
        title = await page.title();
        url = page.url();
        break;
      }
      case "type": {
        if (req.url) {
          await page.goto(req.url, { waitUntil: "domcontentloaded" });
        }
        await page.locator(req.selector).first().fill(String(req.text ?? ""));
        title = await page.title();
        url = page.url();
        break;
      }
      case "scroll": {
        if (req.url) {
          await page.goto(req.url, { waitUntil: "domcontentloaded" });
        }
        await page.mouse.wheel(0, Number(req.deltaY ?? 400));
        title = await page.title();
        url = page.url();
        break;
      }
      case "extract": {
        if (req.url) {
          await page.goto(req.url, { waitUntil: "domcontentloaded" });
        }
        if (req.selector) {
          extracted_text = (await page.locator(req.selector).first().innerText()).slice(0, 8000);
        } else {
          extracted_text = (await page.locator("body").innerText()).slice(0, 8000);
        }
        title = await page.title();
        url = page.url();
        break;
      }
      case "fill_form": {
        if (req.url) {
          await page.goto(req.url, { waitUntil: "domcontentloaded" });
        }
        const fields = Array.isArray(req.fields) ? req.fields : [];
        for (const pair of fields) {
          if (Array.isArray(pair) && pair.length >= 2) {
            await page.locator(String(pair[0])).first().fill(String(pair[1]));
          }
        }
        if (req.submitSelector) {
          await page.locator(String(req.submitSelector)).first().click();
        }
        title = await page.title();
        url = page.url();
        break;
      }
      default:
        throw new Error(`Unsupported browser action: ${req.action}`);
    }

    emit({
      ok: true,
      action: req.action,
      url,
      title,
      extracted_text,
      screenshot_base64: null,
      error: null,
      install_hint: null,
    });
  } catch (err) {
    emit(
      {
        ok: false,
        action: req.action || "unknown",
        error: err && err.message ? err.message : String(err),
      },
      1
    );
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

main();
