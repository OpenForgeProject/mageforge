/**
 * CSP-safe Alpine.js component bootstrap and local fallback loader.
 *
 * Keeps `inspector.phtml` free of inline `<script>` blocks and prevents
 * `@alpinejs/csp` (used by Hyvä Checkout under strict CSP) from evaluating
 * `x-data` on MageForge root elements before their `Alpine.data()` factories
 * have been registered.
 */

let fallbackScheduled = false;

function hasAlpineScriptTag() {
  return Boolean(
    document.querySelector(
      'script[src*="alpine"], script[data-mageforge-alpine-fallback]',
    ),
  );
}

/**
 * Load the bundled local Alpine.js script only when the active theme does not
 * provide Alpine.js itself (e.g. Luma / Blank).
 *
 * @param {string} fallbackUrl
 */
export function ensureAlpineFallback(fallbackUrl) {
  if (!fallbackUrl || fallbackScheduled) {
    return;
  }
  fallbackScheduled = true;

  const loadIfMissing = () => {
    if (typeof window.Alpine !== "undefined" || hasAlpineScriptTag()) {
      return;
    }

    const alpineScript = document.createElement("script");
    alpineScript.src = fallbackUrl;
    alpineScript.defer = true;
    alpineScript.setAttribute("data-mageforge-alpine-fallback", "1");
    alpineScript.onerror = () => {
      console.error("[MageForge Inspector] Failed to load bundled Alpine.js");
    };
    document.head.appendChild(alpineScript);
  };

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      () => setTimeout(loadIfMissing, 0),
      { once: true },
    );
  } else {
    setTimeout(loadIfMissing, 0);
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
  const firstEl = document.querySelector(selector);
  const fallbackUrl = firstEl?.getAttribute("data-alpine-url") || "";
  ensureAlpineFallback(fallbackUrl);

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
