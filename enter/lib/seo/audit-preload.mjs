// Installed before SEOmator imports: constrain Node fetch and its Playwright browser.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { CHROME_NETWORK_CONFINEMENT, canonicalLogicalOrigin, exactLoopbackUrl, fetchThroughAuditTransport } from "./audit-network.mjs";

const origin = process.env.ENTER_AUDIT_LOGICAL_ORIGIN ? canonicalLogicalOrigin(process.env.ENTER_AUDIT_LOGICAL_ORIGIN) : exactLoopbackUrl(process.env.ENTER_AUDIT_TARGET).origin;
const proxyOrigin = exactLoopbackUrl(`${process.env.ENTER_AUDIT_BROWSER_TRANSPORT}/`).origin;
let requests = 0, bytes = 0;
globalThis.fetch = async (input, init = {}) => {
  let request = new Request(input, init);
  const follow = request.redirect === "follow";
  for (let redirects = 0; redirects <= 5; redirects++) {
    const url = new URL(request.url);
    if (url.origin !== origin || url.username || url.password || !["GET", "HEAD"].includes(request.method) || ++requests > 2048) throw new Error("AUDIT_NETWORK_BLOCKED: outside exact loopback target or request budget");
    const headers = new Headers(request.headers);
    for (const name of ["authorization", "cookie", "proxy-authorization"]) headers.delete(name);
    const response = await fetchThroughAuditTransport(new Request(request, { headers, redirect: "manual" }), proxyOrigin);
    if (follow && [301, 302, 303, 307, 308].includes(response.status) && response.headers.has("location")) {
      const destination = new URL(response.headers.get("location"), request.url);
      await response.body?.cancel();
      if (destination.origin !== origin) throw new Error("AUDIT_NETWORK_BLOCKED: foreign redirect");
      request = new Request(destination, { headers, method: request.method, signal: request.signal });
      continue;
    }
    if (!response.body || request.method === "HEAD") return response;
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
      bytes += chunk.length; size += chunk.length;
      if (size > 4 * 1024 * 1024 || bytes > 64 * 1024 * 1024) throw new Error("AUDIT_RESPONSE_LIMIT: local response budget exceeded");
      chunks.push(chunk);
    }
    const result = new Response(Buffer.concat(chunks), { status: response.status, statusText: response.statusText, headers: response.headers });
    Object.defineProperty(result, "url", { value: response.url });
    Object.defineProperty(result, "redirected", { value: redirects > 0 });
    return result;
  }
  throw new Error("AUDIT_NETWORK_BLOCKED: redirect budget exceeded");
};

const require = createRequire(pathToFileURL(process.env.ENTER_AUDIT_TOOL_CLI));
const { chromium } = require("playwright");
const launch = chromium.launch.bind(chromium);
chromium.launch = options => launch({ ...options, executablePath: process.env.CHROME_PATH,
  proxy: { server: process.env.ENTER_AUDIT_BROWSER_TRANSPORT, bypass: "<-loopback>" },
  // Playwright's proxy option sets --proxy-server; the confinement flags are shared with every Enter Chrome launch.
  args: [...(options?.args || []), ...CHROME_NETWORK_CONFINEMENT, "--no-first-run", ...(process.env.ENTER_AUDIT_TLS_SPKI ? [`--ignore-certificate-errors-spki-list=${process.env.ENTER_AUDIT_TLS_SPKI}`] : [])],
});
