import http from "node:http";
import https from "node:https";
import { createHash, X509Certificate } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { regularBytes, regularTree } from "../runtime-files.mjs";
import { canonicalAuditPath } from "./audit-path.mjs";

export function exactLoopbackUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw Object.assign(new Error("Supply an explicit exact loopback HTTP URL"), { code: "AUDIT_TARGET_INVALID" }); }
  const invalid = () => Object.assign(new Error("Audit target must be an exact loopback HTTP URL with explicit port and concrete path, without credentials, query, fragment or encoded separators"), { code: "AUDIT_TARGET_INVALID" });
  if (typeof value !== "string" || !/^http:\/\/(?:127\.0\.0\.1|\[::1\]):[0-9]+\//.test(value) ||
      !value.startsWith(url.origin + "/") || url.protocol !== "http:" || url.username || url.password || url.search || url.hash) throw invalid();
  try {
    if (canonicalAuditPath(value.slice(url.origin.length)) !== url.pathname) throw invalid();
  } catch { throw invalid(); }
  return url;
}

export function artifactDigest(directory) {
  const hash = createHash("sha256");
  for (const file of regularTree(directory, { omitMaps: false, allowUnicodeNames: true, maxFiles: 10000, maxBytes: 256 * 1024 * 1024 }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const data = regularBytes(file.filename, 256 * 1024 * 1024);
    hash.update(`${file.name}\0${data.length}\0`).update(data).update("\0");
  }
  return hash.digest("hex");
}

export function canonicalLogicalOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Logical audit origin must be a canonical host-verified HTTPS origin"); }
  if (typeof value !== "string" || url.protocol !== "https:" || value !== url.origin || url.username || url.password || !/^[a-z0-9.-]+$/i.test(url.hostname) || !url.hostname.includes(".") || isIP(url.hostname) || url.hostname.endsWith(".localhost")) throw new Error("Logical audit origin must be a canonical host-verified HTTPS origin");
  return url.origin;
}

// The build normalizes ENTER_SITE_ORIGIN (site-env normalizeOrigin), so compare
// the same normalized form: only a bare "/" path and letter case are folded.
function injectedOrigin(value) {
  const url = new URL(String(value).trim());
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) throw new Error("not an origin");
  return canonicalLogicalOrigin(url.origin);
}

export function verifiedLogicalOrigin(site, env = process.env) {
  if (!env.ENTER_SITE_ORIGIN || site?.origin_source !== "platform") return null;
  try {
    const origin = injectedOrigin(env.ENTER_SITE_ORIGIN);
    return origin === site.origin ? origin : null;
  } catch { return null; }
}

function ephemeralTls(logicalOrigin, directory) {
  if (!directory) throw new Error("An owned TLS directory is required for logical audit mapping");
  mkdirSync(directory, { mode: 0o700 });
  const cleanup = () => rmSync(directory, { recursive: true, force: true });
  const key = path.join(directory, "key.pem"), cert = path.join(directory, "cert.pem");
  const hostname = new URL(logicalOrigin).hostname;
  const result = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-noenc", "-sha256", "-days", "1", "-subj", "/CN=Enter-Local-Audit", "-addext", `subjectAltName=DNS:${hostname}`, "-keyout", key, "-out", cert], {
    timeout: 10000, stdio: "ignore", env: { PATH: process.env.PATH || "", HOME: directory, TMPDIR: directory, OPENSSL_CONF: "/dev/null" },
  });
  if (result.error || result.status !== 0) {
    cleanup();
    throw Object.assign(new Error("OpenSSL is required for ephemeral local HTTPS audit mapping; install the trusted image's openssl package"), { code: "AUDIT_TLS_UNAVAILABLE" });
  }
  chmodSync(key, 0o600); chmodSync(cert, 0o600);
  const certificate = readFileSync(cert);
  const spki = createHash("sha256").update(new X509Certificate(certificate).publicKey.export({ type: "spki", format: "der" })).digest("base64");
  return { key: readFileSync(key), cert: certificate, spki, cleanup };
}

// Chrome flags that keep page code on the owned loopback proxy: no name resolves
// except loopback literals, loopback itself is proxied (<-loopback>), WebRTC
// cannot send unproxied UDP, and background services stay off.
export const CHROME_NETWORK_CONFINEMENT = Object.freeze([
  "--disable-background-networking", "--disable-component-update", "--disable-quic", "--dns-prefetch-disable",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE ::1", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
  "--proxy-bypass-list=<-loopback>",
]);

/** Confinement flags plus the owned proxy (an exact loopback origin from loopbackTransport). */
export function confinedChromeFlags(proxyOrigin, { spki = null } = {}) {
  const proxy = exactLoopbackUrl(`${proxyOrigin}/`).origin;
  return [...CHROME_NETWORK_CONFINEMENT, `--proxy-server=${proxy}`, ...(spki ? [`--ignore-certificate-errors-spki-list=${spki}`] : [])];
}

// The logical URL never selects a destination socket: every connection goes to the owned listener.
// `limits` bounds one audit by default; a multi-page caller scales it to its page count.
export async function loopbackTransport(target, { logicalOrigin = null, tlsDirectory, limits: { requests: maxRequests = 2048, bytes: maxBytes = 64 * 1024 * 1024 } = {} } = {}) {
  const physical = exactLoopbackUrl(target);
  const origin = logicalOrigin ? canonicalLogicalOrigin(logicalOrigin) : physical.origin;
  const logical = new URL(origin), stats = { allowed: 0, blocked: 0, bytes: 0, tls_connections: 0 };
  const sockets = new Set(), upstreams = new Set();
  const tls = logicalOrigin ? ephemeralTls(origin, tlsDirectory) : null;
  const block = response => { stats.blocked++; response.writeHead(403, { "Content-Type": "text/plain" }).end("Outside exact owned audit mapping"); };
  const forward = (request, response, tunnel = false) => {
    let requested;
    try { requested = new URL(request.url, tunnel ? origin : undefined); } catch { block(response); return; }
    if (requested.origin !== origin || requested.username || requested.password || requested.hash || !["GET", "HEAD"].includes(request.method) || (tunnel && request.headers.host !== logical.host) || stats.allowed >= maxRequests || stats.bytes >= maxBytes) { block(response); return; }
    stats.allowed++;
    const headers = { ...request.headers, host: logical.host, "x-forwarded-host": logical.host, "x-forwarded-proto": logical.protocol.slice(0, -1) };
    for (const key of ["authorization", "cookie", "proxy-authorization", "proxy-connection", "forwarded"]) delete headers[key];
    const upstream = http.request(physical, {
      path: `${requested.pathname}${requested.search}`,
      method: request.method,
      headers,
      timeout: 10000,
    });
    upstreams.add(upstream); upstream.once("close", () => upstreams.delete(upstream));
    upstream.on("response", incoming => {
      if (incoming.headers.location) {
        let destination;
        try { destination = new URL(incoming.headers.location, requested); } catch { incoming.destroy(); block(response); return; }
        if (destination.origin !== origin || destination.username || destination.password) { incoming.destroy(); block(response); return; }
      }
      response.writeHead(incoming.statusCode, incoming.headers);
      incoming.on("data", chunk => { stats.bytes += chunk.length; if (stats.bytes > maxBytes) { incoming.destroy(); response.destroy(); } });
      incoming.on("error", () => response.destroy()); incoming.pipe(response);
    });
    upstream.on("timeout", () => upstream.destroy());
    upstream.on("error", () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    request.on("aborted", () => upstream.destroy()); response.on("close", () => { if (!response.writableEnded) upstream.destroy(); }); upstream.end();
  };
  const server = http.createServer((request, response) => forward(request, response));
  const secure = tls ? https.createServer({ key: tls.key, cert: tls.cert, minVersion: "TLSv1.2" }, (request, response) => forward(request, response, true)) : null;
  secure?.on("tlsClientError", (_error, socket) => socket.destroy());
  server.on("connect", (request, socket, head) => {
    if (!secure || request.url !== `${logical.hostname}:${logical.port || 443}`) { stats.blocked++; socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); return; }
    stats.tls_connections++; socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length) socket.unshift(head);
    secure.emit("connection", socket);
  });
  const track = socket => {
    sockets.add(socket);
    // CONNECT takes the socket out of the HTTP parser. Chrome can close it during the TLS handshake.
    socket.on("error", () => socket.destroy());
    socket.once("close", () => sockets.delete(socket));
  };
  server.on("connection", track); secure?.on("secureConnection", track);
  try { await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); }); }
  catch (error) { tls?.cleanup(); throw error; }
  let closing;
  return { origin: `http://127.0.0.1:${server.address().port}`, logicalOrigin: logicalOrigin || null, spki: tls?.spki || null, stats,
    close() {
      closing ||= (async () => {
        for (const upstream of upstreams) upstream.destroy(); for (const socket of sockets) socket.destroy();
        await new Promise(resolve => server.close(resolve)); tls?.cleanup();
      })();
      return closing;
    } };
}

export function fetchThroughAuditTransport(request, proxyOrigin) {
  const proxy = exactLoopbackUrl(`${proxyOrigin}/`);
  return new Promise((resolve, reject) => {
    const headers = Object.fromEntries(request.headers);
    for (const key of ["authorization", "cookie", "proxy-authorization"]) delete headers[key];
    const outgoing = http.request(proxy, { path: request.url, method: request.method, headers, signal: request.signal, timeout: 10000 });
    outgoing.on("error", reject); outgoing.on("timeout", () => outgoing.destroy(new Error("Owned audit mapping timed out")));
    outgoing.on("response", incoming => {
      let length = 0; const chunks = [];
      incoming.on("error", reject);
      incoming.on("data", chunk => { length += chunk.length; if (length > 4 * 1024 * 1024) incoming.destroy(new Error("AUDIT_RESPONSE_LIMIT: local response budget exceeded")); else chunks.push(chunk); });
      incoming.on("end", () => {
        try {
          let body = Buffer.concat(chunks); const encoding = incoming.headers["content-encoding"];
          const options = { maxOutputLength: 4 * 1024 * 1024 };
          if (encoding === "gzip") body = gunzipSync(body, options);
          else if (encoding === "br") body = brotliDecompressSync(body, options);
          else if (encoding === "deflate") body = inflateSync(body, options);
          const responseHeaders = new Headers();
          for (let i = 0; i < incoming.rawHeaders.length; i += 2) responseHeaders.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
          const noBody = request.method === "HEAD" || [204, 205, 304].includes(incoming.statusCode);
          const response = new Response(noBody ? null : body, { status: incoming.statusCode, statusText: incoming.statusMessage, headers: responseHeaders });
          Object.defineProperty(response, "url", { value: request.url }); resolve(response);
        } catch (error) { reject(error); }
      });
    });
    outgoing.end();
  });
}
