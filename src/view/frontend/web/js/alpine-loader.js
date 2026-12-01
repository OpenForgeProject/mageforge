/**
 * CSP-safe Alpine.js component bootstrap and local fallback loader.
 *
 * Keeps `inspector.phtml` free of inline `<script>` blocks and prevents
 * `@alpinejs/csp` (used by Hyvä Checkout under strict CSP) from evaluating
 * `x-data` on MageForge root elements before their `Alpine.data()` factories
 * have been registered.
 */

const LOCAL_ALPINE_URL = new URL("./lib/alpine.min.js", import.meta.url).href;
const ALPINE_RUNTIME_FILE_PATTERN =
  /^alpine(?:js)?(?:\d+)?(?:-csp|\.csp)?(?:\.esm)?(?:\.min)?\.m?js$/i;
const ALPINE_PACKAGE_PATH_PATTERN = /\/(?:@alpinejs\/csp|alpinejs)(?:@|\/)/i;

let fallbackScheduled = false;

function isAlpineRuntimeScript(script) {
  const rawSrc = script.getAttribute("src");
  if (!rawSrc || rawSrc.includes("OpenForgeProject_MageForge/")) {
    return false;
  }

  try {
    const pathname = new URL(rawSrc, window.location.href).pathname;
    const filename = pathname.split("/").pop() || "";
    return (
      ALPINE_RUNTIME_FILE_PATTERN.test(filename) ||
      ALPINE_PACKAGE_PATH_PATTERN.test(pathname)
    );
  } catch {
    return false;
  }
}

function findCandidateAlpineScripts() {
  return Array.from(
    document.querySelectorAll(
      "script[src]:not([data-mageforge-alpine-fallback])",
    ),
  ).filter(isAlpineRuntimeScript);
}

function injectLocalAlpineFallback() {
  if (
    typeof window.Alpine !== "undefined" ||
    document.querySelector("script[data-mageforge-alpine-fallback]")
  ) {
    return;
  }

  const alpineScript = document.createElement("script");
  alpineScript.src = LOCAL_ALPINE_URL;
  alpineScript.defer = true;
  alpineScript.setAttribute("data-mageforge-alpine-fallback", "1");
  alpineScript.onerror = () => {
    console.error("[MageForge Inspector] Failed to load bundled Alpine.js");
  };
  document.head.appendChild(alpineScript);
}

function resolveAlpineOrLoadFallback() {
  if (typeof window.Alpine !== "undefined") {
    return;
  }

  const candidates = findCandidateAlpineScripts();
  if (candidates.length === 0 || document.readyState === "complete") {
    injectLocalAlpineFallback();
    return;
  }

  const recheckAfterLoad = () => setTimeout(injectLocalAlpineFallback, 0);
  candidates.forEach((script) => {
    script.addEventListener("load", recheckAfterLoad, { once: true });
    script.addEventListener("error", recheckAfterLoad, { once: true });
  });
  window.addEventListener("load", recheckAfterLoad, { once: true });
}

/**
 * Load the bundled local Alpine.js script only when the active theme does not
 * provide Alpine.js itself (e.g. Luma / Blank).
 */
export function ensureAlpineFallback() {
  if (fallbackScheduled || typeof window.Alpine !== "undefined") {
    return;
  }
  fallbackScheduled = true;

  const scheduleCheck = () => setTimeout(resolveAlpineOrLoadFallback, 0);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scheduleCheck, {
      once: true,
    });
  } else {
    scheduleCheck();
  }
}

/**
 * Register an Alpine.data() component and initialize matching `[x-data]` roots
 * regardless of whether Alpine.js (standard or CSP build) executes before or
 * after this ES module.
 *
 * @param {string} name
 * @param {() => object} factory
 */
export function bootstrapAlpineComponent(name, factory) {
  const selector = `[x-data="${name}"]`;
  ensureAlpineFallback();

  const registerAndUnignore = () => {
    Alpine.data(name, factory);
    document.querySelectorAll(selector).forEach((el) => {
      el.removeAttribute("x-ignore");
      delete el._x_ignore;
    });
  };

  if (typeof Alpine !== "undefined") {
    registerAndUnignore();
    queueMicrotask(() => {
      document.querySelectorAll(selector).forEach((el) => {
        if (!el._x_dataStack && typeof Alpine.initTree === "function") {
          Alpine.initTree(el);
        }
      });
    });
  } else {
    document.addEventListener("alpine:init", registerAndUnignore, {
      once: true,
    });
  }
}
