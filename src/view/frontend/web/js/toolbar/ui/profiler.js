/**
 * MageForge DevTools – Main-Thread & Browser Performance Profiler UI
 *
 * Renders live Core Web Vitals, Total Blocking Time (TBT), Long Tasks (>50 ms)
 * with Chromium LoAF script/function/reflow attribution, Render-Blocking
 * network resources, and slow user interactions (INP) with 1-click handoff
 * to the Magento Block Inspector.
 */

import { performanceCollector } from "../profiler-collector.js";
import { getReadableSelector } from "../audits/highlight.js";
import { ICON_PROFILER } from "./constants.js";
import {
  buildAjaxMonitorSection,
  buildClsCulpritsSection,
  buildTtfbAndLcpSection,
} from "./profiler-sections.js";
import {
  captureProfilerFocusAndScroll,
  restoreProfilerFocusAndScroll,
} from "./profiler-waterfall.js";

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "cached / 0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getMetricTone(value, goodMax, warnMax) {
  if (value === null || value === undefined) return "neutral";
  if (value <= goodMax) return "good";
  if (value <= warnMax) return "warn";
  return "poor";
}

function formatMsOrDash(value, withSpace = true) {
  if (value === null || value === undefined) return "—";
  return withSpace ? `${value} ms` : `${value}ms`;
}

function getInteractionCardClasses(duration) {
  if (duration > 500) {
    return {
      cardMod: "mageforge-profiler-card--error",
      pillMod: "mageforge-template-pill--danger",
    };
  }
  if (duration > 200) {
    return {
      cardMod: "mageforge-profiler-card--warn",
      pillMod: "mageforge-template-pill--theme",
    };
  }
  return {
    cardMod: "",
    pillMod: "mageforge-template-pill--overridden",
  };
}

function dispatchInspectElement(element) {
  window.dispatchEvent(
    new CustomEvent("mageforge:toolbar:inspect-element", {
      detail: { element, scrollIntoView: true, openPanel: true },
    }),
  );
}

export const profilerMethods = {
  /**
   * Subscribe to live PerformanceCollector updates for rail badge & open panel.
   */
  initProfilerSubscription() {
    this._profilerFilter = "all";
    this._unsubscribeProfiler = performanceCollector.subscribe((snap) => {
      this._updateProfilerNavBadge(snap);
      if (this.menuOpen && this.activeTab === "profiler") {
        this.renderProfilerContent(snap);
      }
    });
    this._updateProfilerNavBadge(performanceCollector.getSnapshot());
  },

  destroyProfilerSubscription() {
    if (this._unsubscribeProfiler) {
      this._unsubscribeProfiler();
      this._unsubscribeProfiler = null;
    }
  },

  _updateProfilerNavBadge(snap) {
    if (!this.menu) return;
    const container = this.menu.querySelector(
      '[data-tab-badges-for="profiler"]',
    );
    if (!container) return;
    const errBadge = container.querySelector('[data-type="errors"]');
    const warnBadge = container.querySelector('[data-type="warnings"]');
    const okBadge = container.querySelector('[data-type="count"]');

    if (errBadge) errBadge.style.display = "none";
    if (warnBadge) warnBadge.style.display = "none";
    if (okBadge) okBadge.style.display = "none";

    const count = snap.blockers.length;
    if (count === 0) return;

    if (snap.tbt >= 300 || snap.maxTask >= 150) {
      if (errBadge) {
        errBadge.textContent = String(count);
        errBadge.style.display = "inline-flex";
      }
    } else if (warnBadge) {
      warnBadge.textContent = String(count);
      warnBadge.style.display = "inline-flex";
    }
  },

  /**
   * Build the Profiler panel wrapper (filter bar + scrollable body).
   *
   * @returns {HTMLDivElement}
   */
  _buildProfilerPanel() {
    const wrapper = document.createElement("div");
    wrapper.className = "mageforge-inspector-panel-view";

    const filterBar = document.createElement("div");
    filterBar.className = "mageforge-filter-bar";
    this._profilerFilterBar = filterBar;

    const body = document.createElement("div");
    body.className = "mageforge-tab-panel-body";
    this._profilerScrollTop = 0;
    body.addEventListener(
      "scroll",
      () => {
        if (body.clientHeight > 0) {
          this._profilerScrollTop = body.scrollTop;
        }
      },
      { passive: true },
    );
    this._profilerBodyEl = body;

    wrapper.appendChild(filterBar);
    wrapper.appendChild(body);

    return wrapper;
  },

  /**
   * Clear recorded live tasks/interactions to isolate a fresh user interaction.
   */
  clearProfilerRecorded() {
    performanceCollector.clearRecorded();
    const snap = performanceCollector.getSnapshot();
    this._updateProfilerNavBadge(snap);
    this.renderProfilerContent(snap);
  },

  _getProfilerFilterOptions(snap) {
    return [
      ["all", "All"],
      ["ttfb-lcp", "TTFB & LCP"],
      ["blockers", `Main-Thread (${snap.blockers.length})`],
      ["cls", `CLS (${snap.clsCulprits.length})`],
      ["ajax", `AJAX (${snap.ajaxRequests.length})`],
      ["blocking-res", `Blocking (${snap.renderBlocking.length})`],
      ["inp", `INP (${snap.interactions.length})`],
    ];
  },

  _appendFilteredProfilerSections(body, snap, activeFilter) {
    const buildEmpty = (msg) => this._buildProfilerEmptyNote(msg);
    const sections = [
      ["ttfb-lcp", () => buildTtfbAndLcpSection(snap, buildEmpty)],
      ["blockers", () => this._buildBlockersSection(snap)],
      ["cls", () => buildClsCulpritsSection(snap, buildEmpty)],
      ["ajax", () => buildAjaxMonitorSection(snap, buildEmpty)],
      ["blocking-res", () => this._buildRenderBlockingSection(snap)],
      ["inp", () => this._buildInteractionsSection(snap)],
    ];

    sections.forEach(([key, buildFn]) => {
      if (activeFilter === "all" || activeFilter === key) {
        body.appendChild(buildFn());
      }
    });
  },

  _restoreProfilerBodyScroll(body, targetScrollTop) {
    if (body.clientHeight > 0) {
      body.scrollTop = targetScrollTop;
      this._profilerScrollTop = body.scrollTop;
    } else if (targetScrollTop > 0) {
      requestAnimationFrame(() => {
        if (body.clientHeight > 0) {
          body.scrollTop = targetScrollTop;
          this._profilerScrollTop = body.scrollTop;
        }
      });
    }
  },

  /**
   * Render complete Profiler view from current snapshot.
   */
  renderProfilerContent(snapshot = null) {
    const snap = snapshot || performanceCollector.getSnapshot();
    this._updateProfilerNavBadge(snap);

    if (!this._profilerBodyEl || !this._profilerFilterBar) return;

    const panelRoot =
      this._profilerBodyEl.parentElement || this._profilerBodyEl;
    const savedUiState = captureProfilerFocusAndScroll(panelRoot);
    const prevBodyScrollTop =
      this._profilerBodyEl.clientHeight > 0
        ? this._profilerBodyEl.scrollTop
        : (this._profilerScrollTop ?? 0);

    this._profilerFilterBar.innerHTML = "";
    const pills = document.createElement("div");
    pills.className = "mageforge-filter-pills";
    const activeFilter = this._profilerFilter || "all";

    this._getProfilerFilterOptions(snap).forEach(([key, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "mageforge-filter-pill" + (activeFilter === key ? " is-active" : "");
      btn.dataset.profilerFocusId = `filter:${key}`;
      btn.textContent = label;
      btn.onclick = (e) => {
        e.stopPropagation();
        this._profilerFilter = key;
        this.renderProfilerContent(snap);
      };
      pills.appendChild(btn);
    });
    this._profilerFilterBar.appendChild(pills);

    const body = this._profilerBodyEl;
    body.innerHTML = "";
    body.appendChild(this._buildProfilerKpiGrid(snap));
    this._appendFilteredProfilerSections(body, snap, activeFilter);

    this._restoreProfilerBodyScroll(body, prevBodyScrollTop);
    restoreProfilerFocusAndScroll(panelRoot, savedUiState);
  },

  _getProfilerKpiDefinitions(snap) {
    const canInspectLcp = Boolean(snap.lcpElement?.isConnected);
    return [
      {
        label: "TBT (Blocking)",
        value: `${snap.tbt} ms`,
        sub: `${snap.blockers.length} task${snap.blockers.length !== 1 ? "s" : ""} > 50 ms`,
        tone: getMetricTone(snap.tbt, 199, 599),
      },
      {
        label: "Max Long Task",
        value: `${snap.maxTask} ms`,
        sub:
          snap.totalForcedLayoutMs > 0
            ? `Reflow: ${snap.totalForcedLayoutMs} ms`
            : "threshold: 50 ms",
        tone: getMetricTone(snap.maxTask, 50, 149),
      },
      {
        label: "INP (Interaction)",
        value: formatMsOrDash(snap.inp),
        sub:
          snap.inp !== null
            ? `${snap.interactions.length} recorded`
            : "interact with page",
        tone: getMetricTone(snap.inp, 200, 500),
      },
      {
        label: "LCP",
        value: formatMsOrDash(snap.lcp),
        sub: canInspectLcp ? "Inspect LCP ↗" : "largest paint",
        tone: getMetricTone(snap.lcp, 2500, 4000),
        onClick: canInspectLcp
          ? () => dispatchInspectElement(snap.lcpElement)
          : null,
      },
      {
        label: "CLS",
        value: String(snap.cls),
        sub: "layout shift",
        tone: getMetricTone(snap.cls, 0.1, 0.25),
      },
      {
        label: "TTFB · FCP",
        value: formatMsOrDash(snap.ttfb, false),
        sub: `FCP: ${formatMsOrDash(snap.fcp)}`,
        tone: getMetricTone(snap.ttfb, 800, 1800),
      },
    ];
  },

  _createProfilerKpiCard({ label, value, sub, tone, onClick }) {
    const card = document.createElement(onClick ? "button" : "div");
    if (onClick) {
      card.type = "button";
      card.dataset.profilerFocusId = `kpi:${label}`;
      card.onclick = (e) => {
        e.stopPropagation();
        onClick();
      };
    }
    card.className =
      `mageforge-profiler-kpi mageforge-profiler-kpi--${tone}` +
      (onClick ? " is-clickable" : "");

    const valEl = document.createElement("span");
    valEl.className = "mageforge-profiler-kpi-value";
    valEl.textContent = value;

    const lblEl = document.createElement("span");
    lblEl.className = "mageforge-profiler-kpi-label";
    lblEl.textContent = label;

    const subEl = document.createElement("span");
    subEl.className = "mageforge-profiler-kpi-sub";
    subEl.textContent = sub;

    card.appendChild(valEl);
    card.appendChild(lblEl);
    card.appendChild(subEl);
    return card;
  },

  _buildProfilerKpiGrid(snap) {
    const grid = document.createElement("div");
    grid.className = "mageforge-profiler-kpi-grid";
    this._getProfilerKpiDefinitions(snap).forEach((def) => {
      grid.appendChild(this._createProfilerKpiCard(def));
    });
    return grid;
  },

  _buildBlockerScriptRow(script) {
    const sRow = document.createElement("div");
    sRow.className = "mageforge-profiler-script-row";

    const srcEl = document.createElement("span");
    srcEl.className = "mageforge-profiler-script-src";
    const fnText = script.functionName ? ` · ${script.functionName}()` : "";
    const invText =
      script.invoker && script.invoker !== script.sourceURL
        ? ` [${script.invoker}]`
        : "";
    srcEl.textContent = `${script.shortSource}${fnText}${invText}`;
    srcEl.title = script.sourceURL
      ? `${script.sourceURL} (click to copy)`
      : "Inline script";
    if (script.sourceURL) {
      srcEl.onclick = (e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(script.sourceURL);
      };
    }

    const sDur = document.createElement("span");
    sDur.className = "mageforge-profiler-script-dur";
    sDur.textContent = `${script.duration} ms`;

    sRow.appendChild(srcEl);
    sRow.appendChild(sDur);
    return sRow;
  },

  _buildBlockerCard(blocker, maxDur) {
    const isCritical = blocker.duration >= 150;
    const card = document.createElement("div");
    card.className =
      "mageforge-profiler-card " +
      (isCritical
        ? "mageforge-profiler-card--error"
        : "mageforge-profiler-card--warn");

    const top = document.createElement("div");
    top.className = "mageforge-profiler-card-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "mageforge-profiler-card-badges";

    const durPill = document.createElement("span");
    durPill.className =
      "mageforge-template-pill " +
      (isCritical
        ? "mageforge-template-pill--danger"
        : "mageforge-template-pill--theme");
    durPill.textContent = `${Math.round(blocker.duration)} ms task`;
    titleGroup.appendChild(durPill);

    const blockPill = document.createElement("span");
    blockPill.className =
      "mageforge-template-pill mageforge-template-pill--vendor";
    blockPill.textContent = `+${Math.round(blocker.blockingDuration)} ms blocking`;
    titleGroup.appendChild(blockPill);

    if (blocker.forcedLayoutMs > 0) {
      const reflowPill = document.createElement("span");
      reflowPill.className =
        "mageforge-template-pill mageforge-template-pill--danger";
      reflowPill.textContent = `Forced Reflow: ${blocker.forcedLayoutMs} ms`;
      titleGroup.appendChild(reflowPill);
    }

    const timeEl = document.createElement("span");
    timeEl.className = "mageforge-profiler-timestamp";
    timeEl.textContent = `@ ${Math.round(blocker.startTime)} ms`;

    top.appendChild(titleGroup);
    top.appendChild(timeEl);
    card.appendChild(top);

    const barTrack = document.createElement("div");
    barTrack.className = "mageforge-complexity-bar";
    const barFill = document.createElement("div");
    barFill.className =
      "mageforge-complexity-bar-fill " + (isCritical ? "high" : "medium");
    barFill.style.width = `${Math.min(100, Math.max(8, Math.round((blocker.duration / maxDur) * 100)))}%`;
    barTrack.appendChild(barFill);
    card.appendChild(barTrack);

    if (blocker.scripts?.length > 0) {
      const scriptsWrap = document.createElement("div");
      scriptsWrap.className = "mageforge-profiler-scripts";
      blocker.scripts.slice(0, 3).forEach((s) => {
        scriptsWrap.appendChild(this._buildBlockerScriptRow(s));
      });
      card.appendChild(scriptsWrap);
    }

    return card;
  },

  _buildBlockersSection(snap) {
    const section = document.createElement("div");
    section.className = "mageforge-profiler-section";

    const heading = document.createElement("p");
    heading.className = "mageforge-section-heading";
    heading.textContent = snap.capabilities.loaf
      ? `Main-Thread Blockers > 50 ms (${snap.blockers.length}) · LoAF Script Attribution`
      : `Main-Thread Blockers > 50 ms (${snap.blockers.length})`;
    section.appendChild(heading);

    if (!snap.capabilities.longtask && !snap.capabilities.loaf) {
      section.appendChild(
        this._buildProfilerEmptyNote(
          "Long Task & LoAF APIs are only exposed in Chromium-based browsers (Chrome, Edge, Brave, Arc).",
        ),
      );
      return section;
    }

    if (snap.blockers.length === 0) {
      section.appendChild(
        this._buildProfilerEmptyNote(
          "No main-thread blockers (> 50 ms) detected! The main thread stayed responsive.",
        ),
      );
      return section;
    }

    const maxDur = Math.max(200, snap.maxTask);
    const list = document.createElement("div");
    list.className = "mageforge-profiler-list";
    snap.blockers.slice(0, 25).forEach((b) => {
      list.appendChild(this._buildBlockerCard(b, maxDur));
    });
    section.appendChild(list);
    return section;
  },

  _buildRenderBlockingSection(snap) {
    const section = document.createElement("div");
    section.className = "mageforge-profiler-section";

    const heading = document.createElement("p");
    heading.className = "mageforge-section-heading";
    heading.textContent = `Render-Blocking Resources (${snap.renderBlocking.length})`;
    section.appendChild(heading);

    if (!snap.capabilities.renderBlockingStatus) {
      section.appendChild(
        this._buildProfilerEmptyNote(
          "ResourceTiming.renderBlockingStatus is not exposed by this browser.",
        ),
      );
      return section;
    }

    if (snap.renderBlocking.length === 0) {
      section.appendChild(
        this._buildProfilerEmptyNote(
          "Zero render-blocking network requests reported by Resource Timing API.",
        ),
      );
      return section;
    }

    const list = document.createElement("div");
    list.className = "mageforge-profiler-list";

    snap.renderBlocking.forEach((res) => {
      const row = document.createElement("div");
      row.className = "mageforge-block-row";
      row.title = `${res.url} (click to copy URL)`;
      row.onclick = (e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(res.url);
      };

      const main = document.createElement("div");
      main.className = "mageforge-block-row-main";

      const top = document.createElement("div");
      top.className = "mageforge-block-row-top";

      const kindPill = document.createElement("span");
      kindPill.className =
        "mageforge-template-pill mageforge-template-pill--vendor";
      kindPill.textContent = res.kind;

      const urlSpan = document.createElement("span");
      urlSpan.className = "mageforge-block-row-template";
      urlSpan.textContent = res.shortUrl;

      top.appendChild(kindPill);
      top.appendChild(urlSpan);
      main.appendChild(top);

      const badges = document.createElement("div");
      badges.className = "mageforge-block-row-badges";

      const sizePill = document.createElement("span");
      sizePill.className =
        "mageforge-template-pill mageforge-template-pill--vendor";
      sizePill.textContent = formatBytes(res.transferSize);

      const durPill = document.createElement("span");
      durPill.className =
        "mageforge-template-pill " +
        (res.duration >= 150
          ? "mageforge-template-pill--danger"
          : "mageforge-template-pill--theme");
      durPill.textContent = `${res.duration} ms`;

      badges.appendChild(sizePill);
      badges.appendChild(durPill);

      row.appendChild(main);
      row.appendChild(badges);
      list.appendChild(row);
    });

    section.appendChild(list);
    return section;
  },

  _buildInteractionCard(item) {
    const { cardMod, pillMod } = getInteractionCardClasses(item.duration);
    const card = document.createElement("div");
    card.className = `mageforge-profiler-card ${cardMod}`.trim();

    const top = document.createElement("div");
    top.className = "mageforge-profiler-card-header";

    const left = document.createElement("div");
    left.className = "mageforge-profiler-card-badges";

    const typePill = document.createElement("span");
    typePill.className =
      "mageforge-template-pill mageforge-template-pill--vendor";
    typePill.textContent = item.name;
    left.appendChild(typePill);

    const durPill = document.createElement("span");
    durPill.className = `mageforge-template-pill ${pillMod}`;
    durPill.textContent = `${Math.round(item.duration)} ms`;
    left.appendChild(durPill);

    if (item.target) {
      const selSpan = document.createElement("span");
      selSpan.className = "mageforge-profiler-script-src";
      selSpan.textContent = getReadableSelector(item.target);
      left.appendChild(selSpan);
    }
    top.appendChild(left);

    if (item.target?.isConnected) {
      const inspectBtn = document.createElement("button");
      inspectBtn.type = "button";
      inspectBtn.className = "mageforge-finding-inspect-btn";
      inspectBtn.textContent = "Inspect";
      inspectBtn.onclick = (e) => {
        e.stopPropagation();
        dispatchInspectElement(item.target);
      };
      top.appendChild(inspectBtn);
    }

    card.appendChild(top);

    const phases = document.createElement("div");
    phases.className = "mageforge-profiler-phases";
    phases.textContent = `Input Delay: ${Math.round(item.inputDelay)} ms · Processing: ${Math.round(item.processingTime)} ms · Presentation: ${Math.round(item.presentationDelay)} ms`;
    card.appendChild(phases);

    return card;
  },

  _buildInteractionsSection(snap) {
    const section = document.createElement("div");
    section.className = "mageforge-profiler-section";

    const heading = document.createElement("p");
    heading.className = "mageforge-section-heading";
    heading.textContent = `Slow User Interactions / INP >= 40 ms (${snap.interactions.length})`;
    section.appendChild(heading);

    if (snap.interactions.length === 0) {
      section.appendChild(
        this._buildProfilerEmptyNote(
          "Click menus, filters, or buttons on the storefront to profile interaction latency (Input Delay · JS Processing · Presentation).",
        ),
      );
      return section;
    }

    const list = document.createElement("div");
    list.className = "mageforge-profiler-list";
    snap.interactions.forEach((item) => {
      list.appendChild(this._buildInteractionCard(item));
    });
    section.appendChild(list);
    return section;
  },

  _buildProfilerEmptyNote(message) {
    const note = document.createElement("div");
    note.className = "mageforge-profiler-empty";
    note.innerHTML = `<span class="mageforge-profiler-empty-icon">${ICON_PROFILER}</span><span></span>`;
    note.querySelector("span:last-child").textContent = message;
    return note;
  },
};
