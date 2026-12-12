// Dependency-free headless Chrome driver: static server for dist/, Chrome
// launcher and a minimal Chrome DevTools Protocol client (Node 22+ WebSocket).

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { canonicalAuditPath } from "./seo/audit-path.mjs";
import { confinedChromeFlags, loopbackTransport } from "./seo/audit-network.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".md": "text/markdown; charset=utf-8",
};

/** Resolves a request path to a file inside dist/ the way Cloudflare Pages does; null when missing. */
export function resolveDistFile(distDir, urlPath) {
  const requested = urlPath.split(/[?#]/)[0];
  let decoded;
  try { decoded = decodeURIComponent(requested); } catch { return null; }
  const pathnames = [decoded];
  // Next exports may keep the canonical UTF-8 URL spelling as the directory name.
  if (requested !== decoded) {
    try { if (canonicalAuditPath(requested) === requested) pathnames.push(requested); }
    catch { /* Only canonical UTF-8 paths have an encoded filename fallback. */ }
  }
  const root = path.resolve(distDir);
  for (const pathname of pathnames) {
    const candidates = pathname.endsWith("/") ? [path.join(pathname, "index.html")] : [pathname, `${pathname}.html`, path.join(pathname, "index.html")];
    for (const candidate of candidates) {
      const file = path.resolve(root, `.${candidate}`);
      if (file.startsWith(`${root}${path.sep}`) && existsSync(file) && statSync(file).isFile()) return file;
    }
  }
  return null;
}

const COMPRESSIBLE = /^(text\/|application\/(json|xml)|image\/svg)/;

/**
 * Static server for dist/ that answers like Cloudflare Pages: directory
 * indexes, the top-level 404.html, and gzip for text assets (Pages compresses
 * them, so throttled lab runs must not download raw bytes).
 */
export function serveDist(distDir) {
  const gzipped = new Map();
  const server = http.createServer((req, res) => {
    const file = resolveDistFile(distDir, req.url || "/");
    const notFound = path.join(distDir, "404.html");
    const target = file || (existsSync(notFound) ? notFound : null);
    if (!target) {
      res.writeHead(404).end("not found");
      return;
    }
    const type = MIME[path.extname(target)] || "application/octet-stream";
    const headers = { "Content-Type": type, Vary: "Accept-Encoding" };
    let body = readFileSync(target);
    if (COMPRESSIBLE.test(type) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
      if (!gzipped.has(target)) gzipped.set(target, gzipSync(body));
      body = gzipped.get(target);
      headers["Content-Encoding"] = "gzip";
    }
    res.writeHead(file ? 200 : 404, headers);
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => server.close(done)) }));
  });
}

/** Finds a Chrome/Chromium binary: CHROME_PATH, PATH names, then Playwright's browser cache. */
export function findChrome(env = process.env) {
  if (env.CHROME_PATH && existsSync(env.CHROME_PATH)) return env.CHROME_PATH;
  for (const dir of (env.PATH || "").split(path.delimiter)) {
    for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]) {
      const candidate = path.join(dir, name);
      if (dir && existsSync(candidate)) return candidate;
    }
  }
  const caches = [env.PLAYWRIGHT_BROWSERS_PATH, path.join(os.homedir(), ".cache", "ms-playwright"), "/home/sandbox/.cache/ms-playwright"].filter(Boolean);
  for (const cache of caches) {
    if (!existsSync(cache)) continue;
    for (const entry of readdirSync(cache).filter((name) => /^chromium(_headless_shell)?-/.test(name)).sort().reverse()) {
      for (const rel of ["chrome-linux/chrome", "chrome-linux64/chrome", "chrome-linux/headless_shell", "chrome-headless-shell-linux64/chrome-headless-shell"]) {
        const candidate = path.join(cache, entry, rel);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

async function launchOnce(executable, flags) {
  const profile = mkdtempSync(path.join(os.tmpdir(), "enter-chrome-"));
  const child = spawn(
    executable,
    ["--headless=new", ...flags, "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", "--hide-scrollbars", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  // Unlike `exit`, `close` also waits for inherited stdio to stop writing.
  const closed = new Promise((resolve) => child.once("close", resolve));
  let closing;
  function close() {
    if (!closing) closing = (async () => {
      const deadline = performance.now() + 5000;
      async function withinDeadline(operation) {
        let timer;
        try {
          await Promise.race([
            operation,
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error("Chrome cleanup timed out")), Math.max(0, deadline - performance.now()));
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      }
      child.kill("SIGKILL");
      await withinDeadline(closed);
      await withinDeadline(rm(profile, { recursive: true, force: true }));
    })();
    return closing;
  }
  let timer;
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let output = "";
      timer = setTimeout(() => reject(new Error(`Chrome did not expose a DevTools endpoint: ${output.slice(-300)}`)), 20000);
      child.stderr.on("data", (chunk) => {
        output += chunk;
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
        if (match) resolve(match[1]);
      });
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`Chrome exited early (${code}): ${output.slice(-300)}`)));
    });
    return { endpoint, close };
  } catch (error) {
    try { await close(); }
    catch (cleanupError) { throw new AggregateError([error, cleanupError], "Chrome startup and cleanup failed", { cause: error }); }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Chrome names the sandbox in every startup failure it has for a missing one.
const SANDBOX_UNAVAILABLE = /sandbox/i;

/**
 * Launches headless Chrome whose page traffic can only go through the owned
 * loopback proxy at `proxyOrigin` (see loopbackTransport): project code runs
 * in this browser, so it must not resolve names or reach other addresses.
 * Chrome's sandbox stays on. Only when Chrome itself reports that no sandbox
 * is usable (root, or a VM/container without user namespaces such as the
 * Enter sandbox) is it relaunched with --no-sandbox; the network confinement
 * applies either way.
 */
export async function launchChrome(executable, { proxyOrigin } = {}) {
  if (!proxyOrigin) throw new Error("Chrome must be launched with the owned loopback proxy (proxyOrigin)");
  const confinement = confinedChromeFlags(proxyOrigin);
  try { return await launchOnce(executable, confinement); }
  catch (error) {
    if (!SANDBOX_UNAVAILABLE.test(error.message)) throw error;
    return launchOnce(executable, ["--no-sandbox", ...confinement]);
  }
}

/**
 * Chrome confined to one served site: an owned proxy admits only GET/HEAD to
 * `siteOrigin`; everything else (other hosts, other loopback ports, IP
 * literals, DNS) is refused. `limits` scales the proxy's request/byte budget.
 */
export async function launchConfinedChrome(executable, siteOrigin, { limits } = {}) {
  const transport = await loopbackTransport(`${siteOrigin}/`, { limits });
  let browser;
  try { browser = await launchChrome(executable, { proxyOrigin: transport.origin }); }
  catch (error) { await transport.close(); throw error; }
  let closing;
  return { endpoint: browser.endpoint, transport,
    close() {
      closing ||= (async () => { try { await browser.close(); } finally { await transport.close(); } })();
      return closing;
    } };
}

export class Cdp {
  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("DevTools connection failed")), { once: true });
    });
    return new Cdp(socket);
  }

  #seq = 0;
  #pending = new Map();
  #listeners = new Set();

  constructor(socket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.#pending.has(message.id)) {
        const { resolve, reject } = this.#pending.get(message.id);
        this.#pending.delete(message.id);
        if (message.error) reject(new Error(`${message.error.message}`));
        else resolve(message.result);
      } else if (message.method) {
        for (const listener of this.#listeners) listener(message);
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.#seq;
    this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
  }

  on(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  close() {
    this.socket.close();
  }
}
