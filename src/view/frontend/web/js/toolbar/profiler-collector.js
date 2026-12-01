/**
 * MageForge DevTools – Browser Main-Thread & Performance Telemetry Collector
 *
 * Uses native W3C / Chromium PerformanceObserver APIs (with graceful fallback
 * across browsers):
 *   - Long Animation Frames (`long-animation-frame`, Chrome 123+): culprit JS
 *     script URL, function name, invoker, blockingDuration & forced reflow time
 *   - Long Tasks (`longtask`, > 50 ms): Total Blocking Time (TBT) & max task
 *   - Event Timing (`event`): live INP & slow user interactions with DOM target
 *   - Resource Timing (`resource`): actual `renderBlockingStatus === "blocking"`
 *   - Navigation / Paint / LCP / Layout Shift: TTFB, FCP, LCP (with element), CLS
 *
 * Automatically filters out MageForge's own scripts and UI interactions so
 * reported blockers reflect genuine storefront bottlenecks.
 */

const MAGEFORGE_ASSET_MARKER = "OpenForgeProject_MageForge";

function isMageForgeUrl(url) {
  return typeof url === "string" && url.includes(MAGEFORGE_ASSET_MARKER);
}

function isMageForgeNode(node) {
  if (!node || typeof node.closest !== "function") return false;
  return Boolean(
    node.closest(
      ".mageforge-toolbar, .mageforge-inspector, .mageforge-inspector-hover-hud, .mageforge-tab-order-overlay",
    ),
  );
}

function shortenResourceUrl(url) {
  if (!url) return "inline / internal";
  try {
    const parsed = new URL(url, location.origin);
    const file = parsed.pathname.split("/").filter(Boolean).pop() || "/";
    if (parsed.origin === location.origin) {
      const segments = parsed.pathname.split("/").filter(Boolean);
      const tail = segments.slice(-2).join("/");
      return tail || file;
    }
    return `${parsed.hostname}/${file}`;
  } catch (_) {
    return url.slice(-48);
  }
}

class PerformanceCollector {
  constructor() {
    /** @type {Array<object>} Long task entries (>50ms) */
    this.longTasks = [];
    /** @type {Array<object>} Long animation frame entries (Chrome 123+) */
    this.loafEntries = [];
    /** @type {Array<object>} Slow interaction entries */
    this.interactions = [];
    /** @type {{value: number, element: Element|null}|null} */
    this.lcp = null;
    /** @type {number|null} */
    this.fcp = null;
    /** @type {number} */
    this.cls = 0;
    /** @type {number} Timestamp cutoff when user clicks "Clear Recorded" */
    this.clearedAt = 0;
    /** @type {boolean} Pause recording while MageForge runs its own batch audits */
    this.paused = false;
    /** @type {Map<number, object>} Deduplicated INP interactions by interactionId */
    this._seenInteractions = new Map();
    /** @type {PerformanceObserver[]} */
    this._observers = [];
    /** @type {Set<function>} */
    this._listeners = new Set();
    this._started = false;
    this._notifyTimer = null;
  }

  start() {
    if (this._started || typeof PerformanceObserver === "undefined") return;
    this._started = true;

    const supported = PerformanceObserver.supportedEntryTypes || [];

    // 1. Long Animation Frames (LoAF — script & forced layout attribution)
    if (supported.includes("long-animation-frame")) {
      this._observe("long-animation-frame", { buffered: true }, (entries) => {
        for (const entry of entries) {
          if (this.paused || entry.startTime < this.clearedAt) continue;
          const scripts = Array.isArray(entry.scripts) ? entry.scripts : [];
          // Skip frames caused purely by MageForge DevTools scripts
          if (
            scripts.length > 0 &&
            scripts.every((s) => isMageForgeUrl(s.sourceURL))
          ) {
            continue;
          }
          const shopScripts = scripts
            .filter((s) => !isMageForgeUrl(s.sourceURL))
            .map((s) => ({
              sourceURL: s.sourceURL || "",
              shortSource: shortenResourceUrl(s.sourceURL),
              functionName: s.sourceFunctionName || "",
              invoker: s.invoker || "",
              invokerType: s.invokerType || "",
              duration: Math.round(s.duration || 0),
              forcedLayoutMs: Math.round(s.forcedStyleAndLayoutDuration || 0),
            }))
            .sort((a, b) => b.duration - a.duration);

          const blockingDuration =
            typeof entry.blockingDuration === "number"
              ? entry.blockingDuration
              : 0;
          // In Chromium's LoAF spec, throttled/background frames can span 1000ms
          // with blockingDuration === 0; only frames with actual main-thread
          // blocking work (> 0ms) are real Main-Thread Blockers.
          if (blockingDuration <= 0) continue;

          const scriptsTotal = shopScripts.reduce(
            (sum, s) => sum + s.duration,
            0,
          );
          const effectiveTaskDuration = Math.max(
            Math.round(blockingDuration + 50),
            scriptsTotal,
          );

          this.loafEntries.push({
            startTime: entry.startTime,
            frameDuration: entry.duration,
            duration: Math.min(entry.duration, effectiveTaskDuration),
            blockingDuration,
            scripts: shopScripts,
          });
          if (this.loafEntries.length > 80) this.loafEntries.shift();
        }
        this._scheduleNotify();
      });
    }

    // 2. Long Tasks (> 50ms)
    if (supported.includes("longtask")) {
      this._observe("longtask", { buffered: true }, (entries) => {
        for (const entry of entries) {
          if (this.paused || entry.startTime < this.clearedAt) continue;
          const attr = entry.attribution?.[0];
          this.longTasks.push({
            startTime: entry.startTime,
            duration: entry.duration,
            blockingDuration: Math.max(0, entry.duration - 50),
            containerName: attr?.containerName || attr?.name || "",
            containerSrc: attr?.containerSrc || "",
          });
          if (this.longTasks.length > 100) this.longTasks.shift();
        }
        this._scheduleNotify();
      });
    }

    // 3. Event Timing (Official Web Vitals INP: discrete interactions with interactionId > 0)
    if (supported.includes("event")) {
      this._observe(
        "event",
        { buffered: true, durationThreshold: 40 },
        (entries) => {
          let updated = false;
          for (const entry of entries) {
            if (this.paused || entry.startTime < this.clearedAt) continue;
            // Official INP spec: only discrete keyboard/click/tap interactions have interactionId > 0
            if (!entry.interactionId || entry.interactionId <= 0) continue;
            if (isMageForgeNode(entry.target)) continue;

            const inputDelay = Math.max(
              0,
              (entry.processingStart || entry.startTime) - entry.startTime,
            );
            const processingTime = Math.max(
              0,
              (entry.processingEnd || entry.startTime) -
                (entry.processingStart || entry.startTime),
            );
            const presentationDelay = Math.max(
              0,
              entry.duration - inputDelay - processingTime,
            );
            const record = {
              interactionId: entry.interactionId,
              name: entry.name,
              startTime: entry.startTime,
              duration: entry.duration,
              inputDelay,
              processingTime,
              presentationDelay,
              target: entry.target || null,
            };

            // Deduplicate multi-event interactions (e.g. pointerdown + pointerup + click share interactionId)
            const prev = this._seenInteractions.get(entry.interactionId);
            if (!prev || record.duration > prev.duration) {
              this._seenInteractions.set(entry.interactionId, record);
              this.interactions = Array.from(
                this._seenInteractions.values(),
              ).slice(-50);
              updated = true;
            }
          }
          if (updated) this._scheduleNotify();
        },
      );
    }

    // 4. Largest Contentful Paint
    if (supported.includes("largest-contentful-paint")) {
      this._observe(
        "largest-contentful-paint",
        { buffered: true },
        (entries) => {
          const last = entries[entries.length - 1];
          if (last && !isMageForgeNode(last.element)) {
            this.lcp = {
              value: last.renderTime || last.loadTime || last.startTime,
              element: last.element || null,
            };
            this._scheduleNotify();
          }
        },
      );
    }

    // 5. First Contentful Paint
    if (supported.includes("paint")) {
      this._observe("paint", { buffered: true }, (entries) => {
        for (const entry of entries) {
          if (entry.name === "first-contentful-paint") {
            this.fcp = entry.startTime;
            this._scheduleNotify();
          }
        }
      });
    }

    // 6. Cumulative Layout Shift
    if (supported.includes("layout-shift")) {
      this._observe("layout-shift", { buffered: true }, (entries) => {
        for (const entry of entries) {
          if (entry.hadRecentInput) continue;
          const sources = entry.sources || [];
          if (
            sources.length > 0 &&
            sources.every((s) => isMageForgeNode(s.node))
          ) {
            continue;
          }
          this.cls += entry.value;
        }
        this._scheduleNotify();
      });
    }
  }

  _observe(type, opts, callback) {
    try {
      const obs = new PerformanceObserver((list) =>
        callback(list.getEntries()),
      );
      obs.observe({ type, ...opts });
      this._observers.push(obs);
    } catch (_) {
      // Browser may reject specific options (e.g. durationThreshold); retry minimal
      try {
        const obs = new PerformanceObserver((list) =>
          callback(list.getEntries()),
        );
        obs.observe({ entryTypes: [type] });
        this._observers.push(obs);
      } catch (__) {
        // Unsupported entryType
      }
    }
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _scheduleNotify() {
    if (this._notifyTimer) return;
    this._notifyTimer = setTimeout(() => {
      this._notifyTimer = null;
      this._listeners.forEach((fn) => {
        try {
          fn(this.getSnapshot());
        } catch (_) {}
      });
    }, 180);
  }

  /**
   * Clear live recorded blockers & interactions to profile a fresh user action.
   */
  clearRecorded() {
    this.clearedAt = performance.now();
    this.longTasks = [];
    this.loafEntries = [];
    this.interactions = [];
    this._seenInteractions.clear();
    this._scheduleNotify();
  }

  /**
   * Merge Long Tasks and Long Animation Frames into deduplicated Main-Thread Blockers.
   *
   * @returns {Array<object>}
   */
  getMergedBlockers() {
    const blockers = [];

    // Prefer LoAF entries where blockingDuration > 0 or duration > 50ms
    const loafBlockers = this.loafEntries.filter(
      (f) => f.duration > 50 || f.blockingDuration > 0,
    );

    loafBlockers.forEach((f) => {
      blockers.push({
        kind: "loaf",
        startTime: f.startTime,
        duration: f.duration,
        blockingDuration: f.blockingDuration,
        scripts: f.scripts,
        forcedLayoutMs: f.scripts.reduce(
          (sum, s) => sum + (s.forcedLayoutMs || 0),
          0,
        ),
      });
    });

    // Add longtask entries that do not overlap an already-captured LoAF frame
    this.longTasks.forEach((lt) => {
      const ltEnd = lt.startTime + lt.duration;
      const overlapsLoaf = loafBlockers.some((f) => {
        const fEnd = f.startTime + f.duration;
        return lt.startTime < fEnd + 8 && ltEnd > f.startTime - 8;
      });
      if (!overlapsLoaf) {
        blockers.push({
          kind: "longtask",
          startTime: lt.startTime,
          duration: lt.duration,
          blockingDuration: lt.blockingDuration,
          scripts: lt.containerSrc
            ? [
                {
                  sourceURL: lt.containerSrc,
                  shortSource: shortenResourceUrl(lt.containerSrc),
                  functionName: "",
                  invoker: lt.containerName || "",
                  invokerType: "container",
                  duration: Math.round(lt.duration),
                  forcedLayoutMs: 0,
                },
              ]
            : [],
          forcedLayoutMs: 0,
        });
      }
    });

    return blockers.sort((a, b) => b.duration - a.duration);
  }

  /**
   * Collect render-blocking CSS/JS/font resources reported by the browser.
   *
   * @returns {Array<object>}
   */
  getRenderBlockingResources() {
    if (typeof performance === "undefined" || !performance.getEntriesByType) {
      return [];
    }
    const entries = performance.getEntriesByType("resource") || [];
    return entries
      .filter(
        (r) => r.renderBlockingStatus === "blocking" && !isMageForgeUrl(r.name),
      )
      .map((r) => {
        const lower = (r.name || "").toLowerCase();
        let kind = r.initiatorType || "other";
        if (kind === "link" || lower.includes(".css")) kind = "CSS";
        else if (kind === "script" || lower.includes(".js")) kind = "JS";
        else if (/\.(woff2?|ttf|otf)(\?|$)/.test(lower)) kind = "FONT";
        else kind = kind.toUpperCase();

        return {
          url: r.name,
          shortUrl: shortenResourceUrl(r.name),
          kind,
          duration: Math.round(r.duration || 0),
          transferSize: r.transferSize || r.encodedBodySize || 0,
          startTime: Math.round(r.startTime || 0),
        };
      })
      .sort((a, b) => b.duration - a.duration);
  }

  /**
   * Read Navigation Timing breakdown (TTFB, DOM Interactive, Load).
   */
  getNavigationTimings() {
    const nav = performance.getEntriesByType?.("navigation")?.[0];
    if (!nav) return { ttfb: null, domInteractive: null, load: null };
    return {
      ttfb:
        nav.responseStart > 0
          ? Math.round(nav.responseStart - nav.requestStart)
          : null,
      domInteractive:
        nav.domInteractive > 0 ? Math.round(nav.domInteractive) : null,
      load: nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : null,
    };
  }

  /**
   * Compute full snapshot of Main-Thread Blockers, Render-Blocking assets, INP & CWV.
   */
  getSnapshot() {
    const supported =
      (typeof PerformanceObserver !== "undefined" &&
        PerformanceObserver.supportedEntryTypes) ||
      [];
    const blockers = this.getMergedBlockers();
    const tbt = Math.round(
      blockers.reduce((sum, b) => sum + (b.blockingDuration || 0), 0),
    );
    const maxTask = blockers.length
      ? Math.round(Math.max(...blockers.map((b) => b.duration)))
      : 0;
    const totalForcedLayoutMs = blockers.reduce(
      (sum, b) => sum + (b.forcedLayoutMs || 0),
      0,
    );

    const sortedInteractions = [...this.interactions].sort(
      (a, b) => b.duration - a.duration,
    );
    const inp = sortedInteractions.length
      ? Math.round(sortedInteractions[0].duration)
      : null;

    const renderBlocking = this.getRenderBlockingResources();
    const nav = this.getNavigationTimings();

    return {
      capabilities: {
        loaf: supported.includes("long-animation-frame"),
        longtask: supported.includes("longtask"),
        event: supported.includes("event"),
        renderBlockingStatus:
          typeof PerformanceResourceTiming !== "undefined" &&
          "renderBlockingStatus" in PerformanceResourceTiming.prototype,
      },
      tbt,
      maxTask,
      totalForcedLayoutMs,
      inp,
      lcp: this.lcp ? Math.round(this.lcp.value) : null,
      lcpElement: this.lcp?.element || null,
      fcp: this.fcp !== null ? Math.round(this.fcp) : null,
      cls: Number(this.cls.toFixed(3)),
      ttfb: nav.ttfb,
      blockers,
      renderBlocking,
      interactions: sortedInteractions.slice(0, 15),
    };
  }
}

export const performanceCollector = new PerformanceCollector();
performanceCollector.start();
