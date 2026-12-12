// Inline script rendered first in <head> for dev servers and preview builds.
// It is the Next.js counterpart of vite-plugin-enter-dev's message listener:
// early error/console/resource capture for the Sandbox collector, the
// `inject-script` bridge used by the visual editor, and `enter:preview-update`
// build signals derived from the Next.js HMR socket (`/_next/hmr`).

// Exact editor origins allowed to post `inject-script` (frontend
// apps/enter-home: lib/app-origin/enterWebHosts.ts and .env.*). Never a
// wildcard: published sites (*.prod.enter.pro), snapshot previews
// (*.preview.enter.pro, *.preview.enterapp.pro), live previews and other
// user-content hosts can iframe a victim preview. Loopback (any port, http or
// https) is always accepted for local editor development.
export const DEFAULT_EDITOR_ORIGINS = Object.freeze([
  "https://enter.converge.ai",
  "https://beta.enter.converge.ai",
  "https://enter.pro",
  "https://www.enter.pro",
  "https://beta.enter.pro",
  "https://converge-app.dev.knoffice.tech",
  "https://codia-web.preview.dev.knoffice.tech",
]);

// Hosts that serve user-authored content; refused even from ENTER_EDITOR_ORIGINS.
const USER_CONTENT_HOST = /(^|\.)(prod\.enter\.pro|preview\.enter\.pro|preview\.enterapp\.pro|live-preview\.enter\.pro|live-preview\.enterapp\.pro|preview-beta\.enter\.pro|preview-beta\.enterapp\.pro|prod\.enterapp\.pro|preview-version\.dev\.knoffice\.tech|pages\.dev|workers\.dev)$|-preview\.dev\.knoffice\.tech$/;

function exactHttpsOrigin(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.hostname.includes("*")) return null;
  if ((url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return null;
  if (USER_CONTENT_HOST.test(url.hostname)) return null;
  return url.origin;
}

/**
 * Editor origins for the preview bridge. ENTER_EDITOR_ORIGINS (comma-separated
 * exact https origins, read at build/dev-server start) replaces the default
 * list; invalid, wildcard or user-content entries are dropped, and a value with
 * no valid entry keeps the defaults.
 */
export function editorOrigins(env = process.env) {
  const configured = String(env.ENTER_EDITOR_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
  const origins = [...new Set(configured.map(exactHttpsOrigin).filter(Boolean))];
  return origins.length ? origins : [...DEFAULT_EDITOR_ORIGINS];
}

export function buildPreviewInstrumentationScript(origins = DEFAULT_EDITOR_ORIGINS) {
  const list = JSON.stringify([...origins]).replace(/</g, "\\u003c");
  return PREVIEW_SCRIPT.replace("__ENTER_EDITOR_ORIGINS__", () => list);
}

const PREVIEW_SCRIPT = `(function () {
  if (window.__enterPreviewInstrumentation__) return;
  window.__enterPreviewInstrumentation__ = true;
  window.__earlyErrors__ = [];
  window.__earlyConsoleLogs__ = [];

  var limitWorkerErrors = function () {
    var workerErrors = window.__earlyErrors__.filter(function (e) { return e.type === 'worker'; });
    if (workerErrors.length > 100) {
      window.__earlyErrors__.splice(window.__earlyErrors__.indexOf(workerErrors[0]), 1);
    }
  };
  var earlyWorkerErrorHandler = function (event) {
    var detail = event.detail;
    if (!detail || typeof detail.url !== 'string' || typeof detail.message !== 'string') return;
    window.__earlyErrors__.push(Object.assign({}, detail, { type: 'worker' }));
    limitWorkerErrors();
  };
  window.addEventListener('enter:worker-error', earlyWorkerErrorHandler);
  if (window.Worker && !window.__enterWorkerErrorsInstalled__) {
    window.Worker = new Proxy(window.Worker, {
      construct: function (target, args, newTarget) {
        var worker = Reflect.construct(target, args, newTarget);
        var url = typeof args[0] === 'string' ? args[0]
          : args[0] instanceof URL ? URL.prototype.toString.call(args[0]) : '[unknown worker URL]';
        worker.addEventListener('error', function (event) {
          window.dispatchEvent(new CustomEvent('enter:worker-error', { detail: {
            url: url, message: event.message || '', timestamp: Date.now(),
            stack: (event.error && event.error.stack) || (event.filename
              ? 'at ' + event.filename + ':' + event.lineno + ':' + event.colno : undefined)
          } }));
        });
        return worker;
      }
    });
    window.__enterWorkerErrorsInstalled__ = true;
  }

  var earlyErrorHandler = function (event) {
    var target = event.target;
    if (target && ['SCRIPT', 'LINK', 'IMG'].indexOf(target.tagName) !== -1) {
      var isStylesheet = target.tagName === 'LINK' &&
        String(target.rel || '').toLowerCase().split(/\\s+/).indexOf('stylesheet') !== -1;
      window.__earlyErrors__.push({
        type: 'resource',
        resourceType: target.tagName === 'SCRIPT' ? 'script' : target.tagName === 'IMG' ? 'image' : isStylesheet ? 'stylesheet' : 'link',
        url: target.currentSrc || target.src || target.href || '',
        timestamp: Date.now()
      });
      return;
    }
    if (target !== window && !event.message && !event.error) return;
    window.__earlyErrors__.push({
      type: 'error', message: event.message, filename: event.filename, lineno: event.lineno, colno: event.colno,
      error: event.error ? { name: event.error.name, message: event.error.message, stack: event.error.stack } : null,
      timestamp: Date.now()
    });
  };
  window.addEventListener('error', earlyErrorHandler, true);

  var earlyRejectionHandler = function (event) {
    var reason = event.reason;
    window.__earlyErrors__.push({
      type: 'unhandledrejection',
      reason: reason instanceof Error ? { name: reason.name, message: reason.message, stack: reason.stack } : String(reason),
      timestamp: Date.now()
    });
  };
  window.addEventListener('unhandledrejection', earlyRejectionHandler, true);

  var originalConsoleError = console.error;
  var originalConsoleWarn = console.warn;
  var serialize = function (arg) {
    if (arg instanceof Error) return { name: arg.name, message: arg.message, stack: arg.stack };
    try { return String(arg); } catch (e) { return '[Unstringifiable]'; }
  };
  console.error = function () {
    var args = Array.prototype.slice.call(arguments);
    originalConsoleError.apply(console, args);
    window.__earlyConsoleLogs__.push({ type: 'error', args: args.map(serialize), timestamp: Date.now() });
  };
  console.warn = function () {
    var args = Array.prototype.slice.call(arguments);
    originalConsoleWarn.apply(console, args);
    window.__earlyConsoleLogs__.push({ type: 'warn', args: args.map(serialize), timestamp: Date.now() });
  };

  window.__cleanupEarlyErrorHandlers__ = function () {
    window.removeEventListener('enter:worker-error', earlyWorkerErrorHandler);
    window.removeEventListener('error', earlyErrorHandler, true);
    window.removeEventListener('unhandledrejection', earlyRejectionHandler, true);
    console.error = originalConsoleError;
    console.warn = originalConsoleWarn;
    delete window.__cleanupEarlyErrorHandlers__;
  };

  var editorOrigins = __ENTER_EDITOR_ORIGINS__;
  var allowedEditorOrigin = function (origin) {
    var url;
    try { url = new URL(String(origin)); } catch (error) { return false; }
    var host = url.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      return url.protocol === 'http:' || url.protocol === 'https:';
    }
    return url.protocol === 'https:' && editorOrigins.indexOf(url.origin) !== -1;
  };

  window.addEventListener('message', function (event) {
    if (!event.data || event.data.type !== 'inject-script') return;
    // 预览页会被任意站点嵌入，只有编辑器父窗口能注入脚本。
    if (!window.parent || event.source !== window.parent) return;
    if (!allowedEditorOrigin(event.origin)) return;
    try {
      var script = document.createElement('script');
      script.textContent = event.data.script;
      document.head.appendChild(script);
    } catch (error) {
      console.error('Failed to execute injector script:', error);
    }
  });

  var notifyPreviewUpdate = function (trigger) {
    var detail = { trigger: trigger };
    window.__enterPreviewUpdate__ = detail;
    window.dispatchEvent(new CustomEvent('enter:preview-update', { detail: detail }));
  };
  window.__enterNotifyPreviewUpdate__ = notifyPreviewUpdate;

  var isHmrSocket = function (url) {
    try {
      var path = new URL(String(url), window.location.href).pathname;
      return /\\/_next\\/(webpack-)?hmr$/.test(path);
    } catch (e) { return false; }
  };
  var hmrSignal = function (message) {
    var kind = message && (message.type || message.action);
    if (kind === 'building' || kind === 'reloadPage' || kind === 'serverComponentChanges') return 'build-start';
    if (kind === 'serverError') return 'build-error';
    if (kind === 'built' || kind === 'sync') {
      return message.errors && message.errors.length ? 'build-error' : 'build-end';
    }
    return null;
  };
  if (window.WebSocket && !window.__enterHmrObserverInstalled__) {
    var NativeWebSocket = window.WebSocket;
    var seenSync = false;
    var lastSignal = null;
    var lastSignalAt = 0;
    window.WebSocket = new Proxy(NativeWebSocket, {
      construct: function (target, args, newTarget) {
        var socket = Reflect.construct(target, args, newTarget);
        if (isHmrSocket(args[0])) {
          socket.addEventListener('message', function (event) {
            if (typeof event.data !== 'string') return;
            var message;
            try { message = JSON.parse(event.data); } catch (e) { return; }
            var signal = hmrSignal(message);
            if (!signal) return;
            var kind = message.type || message.action;
            if (kind === 'sync' && !seenSync) {
              seenSync = true;
              if (signal === 'build-end') return;
            }
            var now = Date.now();
            if (signal === lastSignal && now - lastSignalAt < 100) return;
            lastSignal = signal;
            lastSignalAt = now;
            notifyPreviewUpdate(signal);
          });
        }
        return socket;
      }
    });
    window.__enterHmrObserverInstalled__ = true;
  }
})();`;

export const previewInstrumentationScript = buildPreviewInstrumentationScript(editorOrigins());
