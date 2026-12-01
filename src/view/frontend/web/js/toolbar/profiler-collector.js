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

function normalizeLoafScript(s) {
  return {
    sourceURL: s.sourceURL || "",
    shortSource: shortenResourceUrl(s.sourceURL),
    functionName: s.sourceFunctionName || "",
    invoker: s.invoker || "",
    invokerType: s.invokerType || "",
    duration: Math.round(s.duration || 0),
    forcedLayoutMs: Math.round(s.forcedStyleAndLayoutDuration || 0),
  };
}

function classifyResourceKind(resource) {
  const lower = (resource.name || "").toLowerCase();
  const initType = resource.initiatorType || "other";
  if (initType === "link" || lower.includes(".css")) return "CSS";
  if (initType === "script" || lower.includes(".js")) return "JS";
  if (/\.(woff2?|ttf|otf)(\?|$)/.test(lower)) return "FONT";
  return initType.toUpperCase();
}

function computeEventPhases(entry) {
  const procStart = entry.processingStart || entry.startTime;
  const procEnd = entry.processingEnd || entry.startTime;
  const inputDelay = Math.max(0, procStart - entry.startTime);
  const processingTime = Math.max(0, procEnd - procStart);
  const presentationDelay = Math.max(
    0,
    entry.duration - inputDelay - processingTime,
  );
  return { inputDelay, processingTime, presentationDelay };
}

function intervalsOverlap(startA, endA, startB, endB, marginMs = 8) {
  return startA < endB + marginMs && endA > startB - marginMs;
}

class PerformanceCollector {
  constructor() {
    /** @type {Array<object>} Long task entries (>50ms) */
    this.longTasks = [];
    /** @type {Array<object>} Long animation frame entries (Chrome 123+) */
    this.loafEntries = [];
    /** @type {Array<{startTime: number, endTime: number}>} MageForge-only LoAF intervals */
    this.ignoredIntervals = [];
    /** @type {Array<object>} Slow interaction entries (worst retained) */
    this.interactions = [];
    /** @type {{value: number, element: Element|null}|null} */
    this.lcp = null;
    /** @type {number|null} */
    this.fcp = null;
    /** @type {number} Official max session-window CLS */
    this.cls = 0;
    this._clsSessionValue = 0;
    this._clsSessionFirstTime = -1;
    this._clsSessionLastTime = -1;
    /** @type {number} Timestamp cutoff when user clicks "Clear Recorded" */
    this.clearedAt = 0;
    this._clearedInteractionBaseline = 0;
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
    if (supported.includes("long-animation-frame")) {
      this._observe("long-animation-frame", { buffered: true }, (entries) =>
        this._onLoafEntries(entries),
      );
    }
    if (supported.includes("longtask")) {
      this._observe("longtask", { buffered: true }, (entries) =>
        this._onLongTaskEntries(entries),
      );
    }
    if (supported.includes("event")) {
      this._observe(
        "event",
        { buffered: true, durationThreshold: 40 },
        (entries) => this._onEventEntries(entries),
      );
    }
    this._startCoreWebVitalsObservers(supported);
  }

  _startCoreWebVitalsObservers(supported) {
    if (supported.includes("largest-contentful-paint")) {
      this._observe("largest-contentful-paint", { buffered: true }, (entries) =>
        this._onLcpEntries(entries),
      );
    }
    if (supported.includes("paint")) {
      this._observe("paint", { buffered: true }, (entries) =>
        this._onPaintEntries(entries),
      );
    }
    if (supported.includes("layout-shift")) {
      this._observe("layout-shift", { buffered: true }, (entries) =>
        this._onLayoutShiftEntries(entries),
      );
    }
  }

  _onLoafEntries(entries) {
    for (const entry of entries) {
      const parsed = this._parseLoafEntry(entry);
      if (!parsed) continue;
      this.loafEntries.push(parsed);
      if (this.loafEntries.length > 80) this.loafEntries.shift();
    }
    this._scheduleNotify();
  }

  _parseLoafEntry(entry) {
    if (this.paused || entry.startTime < this.clearedAt) return null;
    const blockingDuration =
      typeof entry.blockingDuration === "number" ? entry.blockingDuration : 0;
    // Throttled background frames can span 1000ms with blockingDuration === 0
    if (blockingDuration <= 0) return null;

    const scripts = Array.isArray(entry.scripts) ? entry.scripts : [];
    const shopScripts = scripts
      .filter((s) => !isMageForgeUrl(s.sourceURL))
      .map(normalizeLoafScript)
      .sort((a, b) => b.duration - a.duration);

    if (scripts.length > 0 && shopScripts.length === 0) {
      this._recordIgnoredInterval(
        entry.startTime,
        entry.startTime + entry.duration,
      );
      return null;
    }

    const scriptsTotal = shopScripts.reduce((sum, s) => sum + s.duration, 0);
    const effectiveDuration = Math.max(
      Math.round(blockingDuration + 50),
      scriptsTotal,
    );

    return {
      startTime: entry.startTime,
      frameDuration: entry.duration,
      duration: Math.min(entry.duration, effectiveDuration),
      blockingDuration,
      scripts: shopScripts,
    };
  }

  _recordIgnoredInterval(startTime, endTime) {
    this.ignoredIntervals.push({ startTime, endTime });
    if (this.ignoredIntervals.length > 80) this.ignoredIntervals.shift();
  }

  _onLongTaskEntries(entries) {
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
  }

  _onEventEntries(entries) {
    let updated = false;
    for (const entry of entries) {
      if (this._recordInteractionEntry(entry)) updated = true;
    }
    if (updated) this._scheduleNotify();
  }

  _recordInteractionEntry(entry) {
    if (this.paused || entry.startTime < this.clearedAt) return false;
    if (!entry.interactionId || entry.interactionId <= 0) return false;
    if (isMageForgeNode(entry.target)) return false;

    const record = {
      interactionId: entry.interactionId,
      name: entry.name,
      startTime: entry.startTime,
      duration: entry.duration,
      ...computeEventPhases(entry),
      target: entry.target || null,
    };

    const prev = this._seenInteractions.get(entry.interactionId);
    if (prev && record.duration <= prev.duration) return false;

    this._seenInteractions.set(entry.interactionId, record);
    const worstFirst = Array.from(this._seenInteractions.values()).sort(
      (a, b) => b.duration - a.duration,
    );
    if (worstFirst.length > 50) {
      const dropped = worstFirst.slice(50);
      dropped.forEach((d) => this._seenInteractions.delete(d.interactionId));
    }
    this.interactions = worstFirst.slice(0, 50);
    return true;
  }

  _onLcpEntries(entries) {
    const last = entries[entries.length - 1];
    if (!last || isMageForgeNode(last.element)) return;
    this.lcp = {
      value: last.renderTime || last.loadTime || last.startTime,
      element: last.element || null,
    };
    this._scheduleNotify();
  }

  _onPaintEntries(entries) {
    for (const entry of entries) {
      if (entry.name === "first-contentful-paint") {
        this.fcp = entry.startTime;
        this._scheduleNotify();
      }
    }
  }

  _onLayoutShiftEntries(entries) {
    for (const entry of entries) {
      if (entry.hadRecentInput) continue;
      const sources = entry.sources || [];
      const onlyInternal =
        sources.length > 0 && sources.every((s) => isMageForgeNode(s.node));
      if (!onlyInternal) this._accumulateClsShift(entry);
    }
    this._scheduleNotify();
  }

  _accumulateClsShift(entry) {
    const withinGap =
      this._clsSessionFirstTime >= 0 &&
      entry.startTime - this._clsSessionLastTime < 1000 &&
      entry.startTime - this._clsSessionFirstTime < 5000;

    if (withinGap) {
      this._clsSessionValue += entry.value;
    } else {
      this._clsSessionFirstTime = entry.startTime;
      this._clsSessionValue = entry.value;
    }
    this._clsSessionLastTime = entry.startTime;
    if (this._clsSessionValue > this.cls) {
      this.cls = this._clsSessionValue;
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
    this._clearedInteractionBaseline =
      typeof performance.interactionCount === "number"
        ? performance.interactionCount
        : 0;
    this.longTasks = [];
    this.loafEntries = [];
    this.ignoredIntervals = [];
    this.interactions = [];
    this._seenInteractions.clear();
    this._scheduleNotify();
  }

  _isLongTaskSuppressed(lt, loafBlockers) {
    const ltEnd = lt.startTime + lt.duration;
    const inIgnored = this.ignoredIntervals.some((iv) =>
      intervalsOverlap(lt.startTime, ltEnd, iv.startTime, iv.endTime),
    );
    if (inIgnored) return true;

    return loafBlockers.some((f) => {
      const fEnd = f.startTime + (f.frameDuration || f.duration);
      return intervalsOverlap(lt.startTime, ltEnd, f.startTime, fEnd);
    });
  }

  /**
   * Merge Long Tasks and Long Animation Frames into deduplicated Main-Thread Blockers.
   *
   * @returns {Array<object>}
   */
  getMergedBlockers() {
    const blockers = [];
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

    this.longTasks.forEach((lt) => {
      if (this._isLongTaskSuppressed(lt, loafBlockers)) return;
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
      .map((r) => ({
        url: r.name,
        shortUrl: shortenResourceUrl(r.name),
        kind: classifyResourceKind(r),
        duration: Math.round(r.duration || 0),
        transferSize: r.transferSize || r.encodedBodySize || 0,
        startTime: Math.round(r.startTime || 0),
      }))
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

  _computeInpPercentile(sortedInteractions) {
    if (sortedInteractions.length === 0) return null;
    const browserCount =
      typeof performance.interactionCount === "number"
        ? Math.max(
            0,
            performance.interactionCount - this._clearedInteractionBaseline,
          )
        : 0;
    const totalInteractions = Math.max(sortedInteractions.length, browserCount);
    // Web Vitals p98: ignore 1 outlier per 50 total interactions
    const p98Index = Math.min(
      sortedInteractions.length - 1,
      Math.floor(totalInteractions / 50),
    );
    return Math.round(sortedInteractions[p98Index].duration);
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
    const inp = this._computeInpPercentile(sortedInteractions);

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
