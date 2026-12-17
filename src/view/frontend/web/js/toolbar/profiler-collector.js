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

const MAGEFORGE_UI_ROOT_SELECTOR =
  ".mageforge-toolbar, .mageforge-toolbar-root, .mageforge-inspector, .mageforge-inspector-hover-hud, .mageforge-tab-order-overlay, .mageforge-audit-overlay";

const MAGEFORGE_DETACHED_UI_SELECTOR = [
  ".mageforge-filter-pill",
  ".mageforge-filter-pills",
  ".mageforge-wf-controls",
  ".mageforge-wf-ctrl-btn",
  ".mageforge-wf-viewport",
  ".mageforge-wf-detail",
  ".mageforge-wf-detail-close",
  ".mageforge-waterfall-legend",
  ".mageforge-finding-inspect-btn",
  ".mageforge-profiler-kpi-grid",
  ".mageforge-profiler-section",
  ".mageforge-block-list",
  ".mageforge-dashboard-categories",
  ".mageforge-dashboard-issues",
  ".mageforge-tabs-container",
  ".mageforge-info-section",
].join(", ");

function isMageForgeUrl(url) {
  return typeof url === "string" && url.includes(MAGEFORGE_ASSET_MARKER);
}

function isMageForgeNode(node) {
  if (!node || typeof node.closest !== "function") return false;
  if (node.closest(MAGEFORGE_UI_ROOT_SELECTOR)) return true;
  return (
    !node.isConnected && Boolean(node.closest(MAGEFORGE_DETACHED_UI_SELECTOR))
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

function resolveBlockingDomHint(url, kind) {
  if (typeof document === "undefined" || !url) return null;
  if (kind === "CSS") {
    const link = [...document.querySelectorAll('link[rel="stylesheet"]')].find(
      (el) => el.href === url,
    );
    if (!link) return null;
    return {
      location: link.closest("head") ? "<head>" : "<body>",
      media: link.getAttribute("media") || "all",
      missingDefer: false,
    };
  }
  if (kind === "JS") {
    const script = [...document.querySelectorAll("script[src]")].find(
      (el) => el.src === url,
    );
    if (!script) return null;
    return {
      location: script.closest("head") ? "<head>" : "<body>",
      media: "",
      missingDefer: !script.defer && !script.async && script.type !== "module",
    };
  }
  return null;
}

function classifyAjaxKind(url) {
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.origin !== location.origin) return "3rd-Party";
    const p = parsed.pathname.toLowerCase();
    if (p.includes("/customer/section/load")) return "customer-data";
    if (p.includes("/graphql")) return "GraphQL";
    if (p.includes("/rest/")) return "REST";
    if (p.includes("/checkout/")) return "Checkout";
    return "AJAX";
  } catch (_) {
    return "AJAX";
  }
}

function shortenTemplateName(tpl) {
  if (!tpl) return "";
  const parts = tpl.split("/");
  return parts.slice(-2).join("/");
}

function resolveMagentoBlockInfo(node) {
  if (!node || typeof node.closest !== "function") return null;
  const blockEl = node.closest("[data-mageforge-block]");
  const raw = blockEl?.getAttribute("data-mageforge-block");
  if (!raw) return null;

  try {
    const data = JSON.parse(raw);
    const tpl = data.template || "";
    return {
      blockEl,
      alias: data.alias || "",
      module: data.module || "",
      template: tpl,
      shortTemplate: shortenTemplateName(tpl),
      isOverride: data.override === "1" || tpl.startsWith("app/design/"),
    };
  } catch (_) {
    return null;
  }
}

function computeRectDelta(source) {
  const prev = source.previousRect;
  const curr = source.currentRect;
  if (!prev || !curr) return { dx: 0, dy: 0 };
  return {
    dx: Math.round(Math.abs(curr.left - prev.left)),
    dy: Math.round(Math.abs(curr.top - prev.top)),
  };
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

function spanMs(endVal, startVal) {
  return Math.max(0, Math.round((endVal || 0) - (startVal || 0)));
}

function roundTimingMs(val) {
  return Math.max(0, Math.round(val || 0));
}

function mapRenderBlockingEntry(r) {
  const startTime = roundTimingMs(r.startTime);
  const duration = roundTimingMs(r.duration);
  const kind = classifyResourceKind(r);
  return {
    url: r.name,
    shortUrl: shortenResourceUrl(r.name),
    kind,
    duration,
    transferSize: r.transferSize || r.encodedBodySize || 0,
    decodedBodySize: r.decodedBodySize || 0,
    protocol: r.nextHopProtocol || "",
    waitMs: spanMs(r.responseStart, r.requestStart),
    downloadMs: spanMs(r.responseEnd, r.responseStart),
    startTime,
    endTime:
      r.responseEnd > 0 ? roundTimingMs(r.responseEnd) : startTime + duration,
    domHint: resolveBlockingDomHint(r.name, kind),
  };
}

function extractLcpResourceMeta(res) {
  if (!res) {
    return {
      resourceTransferSize: 0,
      resourceDecodedSize: 0,
      resourceProtocol: "",
    };
  }
  return {
    resourceTransferSize: res.transferSize || res.encodedBodySize || 0,
    resourceDecodedSize: res.decodedBodySize || 0,
    resourceProtocol: res.nextHopProtocol || "",
  };
}

function extractLcpDomMeta(el) {
  if (!el) {
    return { isLazyImg: false, fetchPriority: "", tagName: "", decoding: "" };
  }
  const isLazyImg =
    el.tagName === "IMG" &&
    (el.loading === "lazy" || el.getAttribute("loading") === "lazy");
  return {
    isLazyImg,
    fetchPriority: el.getAttribute?.("fetchpriority") || "",
    tagName: el.tagName?.toLowerCase() || "",
    decoding: el.getAttribute?.("decoding") || "",
  };
}

function computeLcpPhaseDurations(totalMs, ttfbMs, res) {
  if (!res) {
    return {
      loadDelayMs: 0,
      loadDurationMs: 0,
      renderDelayMs: Math.max(0, totalMs - ttfbMs),
    };
  }
  const boundedStart = Math.min(
    totalMs,
    Math.max(ttfbMs, Math.round(res.startTime || 0)),
  );
  const boundedEnd = Math.min(
    totalMs,
    Math.max(boundedStart, Math.round(res.responseEnd || 0)),
  );
  return {
    loadDelayMs: boundedStart - ttfbMs,
    loadDurationMs: boundedEnd - boundedStart,
    renderDelayMs: totalMs - boundedEnd,
  };
}

function computeTcpAndTlsMs(nav) {
  if (nav.secureConnectionStart > 0) {
    return {
      tcpMs: spanMs(nav.secureConnectionStart, nav.connectStart),
      tlsMs: spanMs(nav.connectEnd, nav.secureConnectionStart),
    };
  }
  return {
    tcpMs: spanMs(nav.connectEnd, nav.connectStart),
    tlsMs: 0,
  };
}

function normalizeServerTiming(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((st) => ({
    name: st.name || "server",
    duration: Math.round(st.duration || 0),
    description: st.description || "",
  }));
}

function emptyNavigationTimings() {
  return {
    ttfb: null,
    redirectMs: 0,
    redirectCount: 0,
    redirectStartMs: 0,
    redirectEndMs: 0,
    fetchStartMs: 0,
    dnsMs: 0,
    dnsStartMs: 0,
    dnsEndMs: 0,
    connectMs: 0,
    tcpMs: 0,
    tlsMs: 0,
    connectStartMs: 0,
    connectEndMs: 0,
    backendMs: 0,
    requestStartMs: 0,
    responseStartMs: 0,
    downloadMs: 0,
    responseEndMs: 0,
    totalResponseEndMs: 0,
    protocol: "",
    transferSize: 0,
    decodedBodySize: 0,
    deliveryType: "",
    serverTiming: [],
    domInteractive: null,
    load: null,
  };
}

function isTrackableAjaxEntry(r, clearedAt) {
  const isXhrOrFetch =
    r.initiatorType === "fetch" || r.initiatorType === "xmlhttprequest";
  return isXhrOrFetch && r.startTime >= clearedAt && !isMageForgeUrl(r.name);
}

function mapAjaxResourceEntry(r) {
  return {
    url: r.name,
    shortUrl: shortenResourceUrl(r.name),
    kind: classifyAjaxKind(r.name),
    status: r.responseStatus || 0,
    duration: Math.round(r.duration || 0),
    transferSize: r.transferSize || r.encodedBodySize || 0,
    decodedBodySize: r.decodedBodySize || 0,
    startTime: Math.round(r.startTime || 0),
  };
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
    /** @type {Map<Element, {node: Element, score: number, shifts: number, maxDx: number, maxDy: number}>} */
    this._clsCulprits = new Map();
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
    if (supported.includes("resource")) {
      this._observe("resource", {}, (entries) =>
        this._onResourceEntries(entries),
      );
    }
  }

  _onResourceEntries(entries) {
    const hasRelevantAjax = entries.some(
      (r) =>
        (r.initiatorType === "fetch" || r.initiatorType === "xmlhttprequest") &&
        r.startTime >= this.clearedAt &&
        !isMageForgeUrl(r.name),
    );
    if (hasRelevantAjax) this._scheduleNotify();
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
      url: last.url || "",
      size: last.size || 0,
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
      if (this.paused || entry.startTime < this.clearedAt) continue;
      if (entry.hadRecentInput || entry.value <= 0) continue;
      const sources = entry.sources || [];
      const onlyInternal =
        sources.length > 0 && sources.every((s) => isMageForgeNode(s.node));
      if (onlyInternal) continue;
      this._accumulateClsShift(entry);
      this._recordClsSources(entry);
    }
    this._scheduleNotify();
  }

  _recordClsSources(entry) {
    const valid = (entry.sources || []).filter(
      (s) => s.node && s.node.nodeType === 1 && !isMageForgeNode(s.node),
    );
    if (valid.length === 0) return;

    const perSourceScore = entry.value / valid.length;
    for (const src of valid) {
      const { dx, dy } = computeRectDelta(src);
      const existing = this._clsCulprits.get(src.node);
      if (existing) {
        existing.score += perSourceScore;
        existing.shifts += 1;
        existing.maxDx = Math.max(existing.maxDx, dx);
        existing.maxDy = Math.max(existing.maxDy, dy);
      } else {
        this._clsCulprits.set(src.node, {
          node: src.node,
          score: perSourceScore,
          shifts: 1,
          maxDx: dx,
          maxDy: dy,
        });
      }
    }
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
      try {
        const obs = new PerformanceObserver((list) =>
          callback(list.getEntries()),
        );
        obs.observe({ type });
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
    this.cls = 0;
    this._clsSessionValue = 0;
    this._clsSessionFirstTime = -1;
    this._clsSessionLastTime = -1;
    this._clsCulprits.clear();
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
      .map(mapRenderBlockingEntry)
      .sort((a, b) => b.duration - a.duration);
  }

  /**
   * Read Navigation Timing breakdown (TTFB phases, protocol, HTML payload & Server-Timing).
   */
  getNavigationTimings() {
    const nav = performance.getEntriesByType?.("navigation")?.[0];
    if (!nav) return emptyNavigationTimings();

    const { tcpMs, tlsMs } = computeTcpAndTlsMs(nav);
    const responseEndMs = roundTimingMs(nav.responseEnd);

    return {
      ttfb: nav.responseStart > 0 ? Math.round(nav.responseStart) : null,
      redirectMs: spanMs(nav.redirectEnd, nav.redirectStart),
      redirectCount: nav.redirectCount || 0,
      redirectStartMs: roundTimingMs(nav.redirectStart),
      redirectEndMs: roundTimingMs(nav.redirectEnd),
      fetchStartMs: roundTimingMs(nav.fetchStart),
      dnsMs: spanMs(nav.domainLookupEnd, nav.domainLookupStart),
      dnsStartMs: roundTimingMs(nav.domainLookupStart),
      dnsEndMs: roundTimingMs(nav.domainLookupEnd),
      connectMs: spanMs(nav.connectEnd, nav.connectStart),
      tcpMs,
      tlsMs,
      connectStartMs: roundTimingMs(nav.connectStart),
      connectEndMs: roundTimingMs(nav.connectEnd),
      backendMs: spanMs(nav.responseStart, nav.requestStart),
      requestStartMs: roundTimingMs(nav.requestStart),
      responseStartMs: roundTimingMs(nav.responseStart),
      downloadMs: spanMs(nav.responseEnd, nav.responseStart),
      responseEndMs,
      totalResponseEndMs: Math.max(1, responseEndMs || 1),
      protocol: nav.nextHopProtocol || "",
      transferSize: nav.transferSize || 0,
      decodedBodySize: nav.decodedBodySize || 0,
      deliveryType: nav.deliveryType || "",
      serverTiming: normalizeServerTiming(nav.serverTiming),
      domInteractive:
        nav.domInteractive > 0 ? Math.round(nav.domInteractive) : null,
      load: nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : null,
    };
  }

  _findMatchingLcpResource(url, lcpTime) {
    if (!url || !performance.getEntriesByType) return null;
    const entries = performance.getEntriesByType("resource") || [];
    return (
      entries.find((r) => r.name === url && r.responseEnd <= lcpTime + 24) ||
      entries.find((r) => r.name === url) ||
      null
    );
  }

  /**
   * Compute Google's 4-part LCP breakdown + Magento Block & DOM attribute hints.
   */
  getLcpDetails(nav) {
    if (!this.lcp) return null;
    const totalMs = Math.max(1, Math.round(this.lcp.value));
    const ttfbMs = Math.min(totalMs, Math.max(0, nav.ttfb ?? 0));
    const res = this._findMatchingLcpResource(this.lcp.url, this.lcp.value);
    const { loadDelayMs, loadDurationMs, renderDelayMs } =
      computeLcpPhaseDurations(totalMs, ttfbMs, res);
    const el = this.lcp.element;

    return {
      totalMs,
      ttfbMs,
      loadDelayMs,
      loadDurationMs,
      renderDelayMs,
      url: this.lcp.url || "",
      shortUrl: this.lcp.url ? shortenResourceUrl(this.lcp.url) : "",
      isResourceBacked: Boolean(res || this.lcp.url),
      ...extractLcpDomMeta(el),
      ...extractLcpResourceMeta(res),
      element: el,
      blockInfo: resolveMagentoBlockInfo(el),
    };
  }

  /**
   * Return top CLS culprit DOM nodes mapped to their enclosing Magento blocks.
   */
  getClsCulprits() {
    return Array.from(this._clsCulprits.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map((item) => ({
        node: item.node,
        score: Number(item.score.toFixed(4)),
        shifts: item.shifts,
        maxDx: item.maxDx,
        maxDy: item.maxDy,
        blockInfo: resolveMagentoBlockInfo(item.node),
      }));
  }

  /**
   * Collect live Magento XHR / Fetch / GraphQL / customer-data requests.
   */
  getAjaxRequests() {
    if (typeof performance === "undefined" || !performance.getEntriesByType) {
      return [];
    }
    const entries = performance.getEntriesByType("resource") || [];
    return entries
      .filter((r) => isTrackableAjaxEntry(r, this.clearedAt))
      .map(mapAjaxResourceEntry)
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 20);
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
    const lcpDetails = this.getLcpDetails(nav);
    const clsCulprits = this.getClsCulprits();
    const ajaxRequests = this.getAjaxRequests();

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
      lcpDetails,
      fcp: this.fcp !== null ? Math.round(this.fcp) : null,
      cls: Number(this.cls.toFixed(3)),
      clsCulprits,
      ttfb: nav.ttfb,
      navigation: nav,
      blockers,
      renderBlocking,
      ajaxRequests,
      interactions: sortedInteractions.slice(0, 15),
    };
  }
}

export const performanceCollector = new PerformanceCollector();
performanceCollector.start();
