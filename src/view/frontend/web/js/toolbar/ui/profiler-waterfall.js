/**
 * MageForge DevTools – Staggered TTFB & LCP Timeline Waterfall Chart
 *
 * Renders an interactive multi-row timeline waterfall (with vertical time
 * gridlines, TTFB/FCP/LCP milestone markers, zoom stepper, scope switcher,
 * LCP bracket callout, hover telemetry readout, and colour legend) from W3C
 * Navigation Timing, Resource Timing, Paint, and LCP entries.
 */

import { buildWaterfallDetailDrawer } from "./profiler-waterfall-details.js";

const ZOOM_STEPS = [1, 2, 4];

const SCOPE_OPTIONS = [
  ["all", "All"],
  ["ttfb", "TTFB"],
  ["lcp", "LCP"],
];

const NICE_AXIS_STEPS = [
  5, 10, 20, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500,
  2000, 2500, 5000,
];

const waterfallState = {
  scope: "all",
  zoomIndex: 0,
  scrollLeft: 0,
  selectedRowKey: null,
  selectedPhaseKey: "",
};

let viewportResizeObserver = null;

function applyViewportScroll(wfViewport) {
  if (!wfViewport || wfViewport.clientWidth <= 0) return false;
  if (waterfallState.scrollLeft > 0) {
    wfViewport.scrollLeft = waterfallState.scrollLeft;
  }
  waterfallState.scrollLeft = wfViewport.scrollLeft;
  return true;
}

function restoreSavedFocus(rootEl, savedState) {
  if (!savedState?.focusAttr || !savedState.focusValue) return true;
  const candidates = rootEl.querySelectorAll(`[${savedState.focusAttr}]`);
  const match = [...candidates].find(
    (el) => el.getAttribute(savedState.focusAttr) === savedState.focusValue,
  );
  if (!match || match.disabled || match.getClientRects().length === 0) {
    return false;
  }
  match.focus({ preventScroll: true });
  return true;
}

function bindViewportScrollPersistence(viewport) {
  viewportResizeObserver?.disconnect();
  viewportResizeObserver = null;

  viewport.addEventListener(
    "scroll",
    () => {
      if (viewport.clientWidth > 0) {
        waterfallState.scrollLeft = viewport.scrollLeft;
      }
    },
    { passive: true },
  );

  if (typeof ResizeObserver === "undefined") return;

  let wasVisible = viewport.clientWidth > 0;
  viewportResizeObserver = new ResizeObserver(() => {
    const isVisible = viewport.clientWidth > 0;
    if (isVisible && !wasVisible) {
      applyViewportScroll(viewport);
    }
    wasVisible = isVisible;
  });
  viewportResizeObserver.observe(viewport);
}

export function captureProfilerFocusAndScroll(rootEl) {
  if (!rootEl) return null;
  const wfViewport = rootEl.querySelector(".mageforge-wf-viewport");
  if (wfViewport && wfViewport.clientWidth > 0) {
    waterfallState.scrollLeft = wfViewport.scrollLeft;
  }

  const active = document.activeElement;
  if (!active || !rootEl.contains(active)) {
    return { focusAttr: "", focusValue: "" };
  }

  const focusOwner = active.closest(
    "[data-wf-focus-id], [data-profiler-focus-id]",
  );
  if (!focusOwner) return { focusAttr: "", focusValue: "" };

  const focusAttr = focusOwner.hasAttribute("data-wf-focus-id")
    ? "data-wf-focus-id"
    : "data-profiler-focus-id";
  return {
    focusAttr,
    focusValue: focusOwner.getAttribute(focusAttr) || "",
  };
}

export function restoreProfilerFocusAndScroll(rootEl, savedState) {
  if (!rootEl) return;
  const wfViewport = rootEl.querySelector(".mageforge-wf-viewport");
  const scrollApplied = applyViewportScroll(wfViewport);
  if (wfViewport && !scrollApplied && waterfallState.scrollLeft > 0) {
    requestAnimationFrame(() => applyViewportScroll(wfViewport));
  }

  if (!restoreSavedFocus(rootEl, savedState)) {
    requestAnimationFrame(() => restoreSavedFocus(rootEl, savedState));
  }
}

function clampPct(value) {
  return Math.min(100, Math.max(0, value));
}

function computeNiceDomainMs(rawMaxMs) {
  const padded = Math.max(20, Math.ceil(rawMaxMs * 1.06));
  const found = NICE_AXIS_STEPS.find((step) => step * 4 >= padded);
  if (found) return found * 4;
  return Math.ceil(padded / 400) * 400;
}

function formatDetailLine(label, startMs, endMs, durationMs, referenceMs) {
  const pct = Math.round((durationMs / Math.max(1, referenceMs)) * 100);
  return `${label} · ${startMs} ms → ${endMs} ms · ${durationMs} ms (${pct}%)`;
}

function buildRedirectRow(nav) {
  const countLabel = nav.redirectCount > 0 ? ` (${nav.redirectCount}×)` : "";
  return {
    key: "redirect",
    label: "Redirect",
    dotColor: "red",
    startMs: nav.redirectStartMs,
    endMs: nav.redirectEndMs,
    durationMs: nav.redirectMs,
    callout: nav.redirectMs > 0 ? `${nav.redirectMs} ms${countLabel}` : "0 ms",
    segments: [{ label: "Redirect", ms: nav.redirectMs, color: "red" }],
  };
}

function buildDnsTlsSegments(nav) {
  const parts = [
    { label: "DNS Lookup", ms: nav.dnsMs, color: "green" },
    { label: "TCP Handshake", ms: nav.tcpMs, color: "teal" },
    { label: "TLS Negotiation", ms: nav.tlsMs, color: "cyan" },
  ].filter((part) => part.ms > 0);

  if (parts.length > 0) return parts;
  return [{ label: "Keep-Alive / Reused Socket", ms: 0, color: "teal" }];
}

function buildDnsAndTlsRow(nav) {
  const durationMs = nav.dnsMs + nav.connectMs;
  const startMs = nav.dnsMs > 0 ? nav.dnsStartMs : nav.connectStartMs;
  const endMs = Math.max(startMs, nav.connectEndMs);
  return {
    key: "dns-tls",
    label: "DNS + TLS",
    dotColor: "teal",
    startMs,
    endMs,
    durationMs,
    callout: durationMs > 0 ? `${durationMs} ms` : "0 ms · reused",
    segments: buildDnsTlsSegments(nav),
  };
}

function buildDnsOnlyRow(nav) {
  return {
    key: "dns",
    label: "DNS Lookup",
    dotColor: "green",
    startMs: nav.dnsStartMs,
    endMs: nav.dnsEndMs,
    durationMs: nav.dnsMs,
    callout: nav.dnsMs > 0 ? `${nav.dnsMs} ms` : "0 ms · cached",
    segments: [{ label: "DNS Lookup", ms: nav.dnsMs, color: "green" }],
  };
}

function buildConnectOnlyRow(nav) {
  const parts = [
    { label: "TCP Handshake", ms: nav.tcpMs, color: "teal" },
    { label: "TLS Negotiation", ms: nav.tlsMs, color: "cyan" },
  ].filter((part) => part.ms > 0);

  return {
    key: "connect",
    label: "TCP + TLS",
    dotColor: "cyan",
    startMs: nav.connectStartMs,
    endMs: nav.connectEndMs,
    durationMs: nav.connectMs,
    callout: nav.connectMs > 0 ? `${nav.connectMs} ms` : "0 ms · reused",
    segments:
      parts.length > 0
        ? parts
        : [{ label: "Socket Reused", ms: 0, color: "cyan" }],
  };
}

function buildBackendRow(nav) {
  const segColor = nav.backendMs >= 150 ? "backend-hot" : "backend";
  return {
    key: "backend",
    label: "Backend / FPC Wait",
    dotColor: "orange",
    startMs: nav.requestStartMs,
    endMs: nav.responseStartMs,
    durationMs: nav.backendMs,
    callout: `${nav.backendMs} ms`,
    segments: [
      { label: "Backend / FPC Wait", ms: nav.backendMs, color: segColor },
    ],
  };
}

function buildHtmlDownloadRow(nav) {
  return {
    key: "download",
    label: "HTML Download",
    dotColor: "amber",
    startMs: nav.responseStartMs,
    endMs: nav.responseEndMs,
    durationMs: nav.downloadMs,
    callout: `${nav.downloadMs} ms`,
    segments: [{ label: "HTML Download", ms: nav.downloadMs, color: "amber" }],
  };
}

function buildRenderBlockingRow(renderBlocking) {
  const starts = renderBlocking.map((r) => r.startTime);
  const ends = renderBlocking.map((r) => r.endTime ?? r.startTime + r.duration);
  const startMs = Math.min(...starts);
  const endMs = Math.max(...ends);
  const durationMs = Math.max(0, endMs - startMs);
  const previewNames = renderBlocking
    .slice(0, 2)
    .map((r) => r.shortUrl)
    .join(", ");

  return {
    key: "blocking",
    label: `Blocking (${renderBlocking.length})`,
    dotColor: "blue",
    startMs,
    endMs,
    durationMs,
    callout: `${durationMs} ms`,
    segments: [
      {
        label: `Render-Blocking (${previewNames})`,
        ms: durationMs,
        color: "blue",
      },
    ],
  };
}

function buildLcpPostTtfbSegments(lcp) {
  const parts = [
    {
      label: "2. Resource Load Delay",
      ms: lcp.loadDelayMs,
      color: "amber",
      phaseKey: "lcp-2",
    },
    {
      label: "3. Resource Load Duration",
      ms: lcp.loadDurationMs,
      color: "pink",
      phaseKey: "lcp-3",
    },
    {
      label: "4. Element Render Delay",
      ms: lcp.renderDelayMs,
      color: "purple",
      phaseKey: "lcp-4",
    },
  ].filter((part) => part.ms > 0);

  if (parts.length > 0) return parts;
  return [
    {
      label: "Element Render",
      ms: 0,
      color: "purple",
      phaseKey: "lcp-4",
    },
  ];
}

function buildLcpCascadeRow(lcp) {
  const postTtfbMs = Math.max(0, lcp.totalMs - lcp.ttfbMs);
  return {
    key: "lcp-cascade",
    label: "LCP Render",
    dotColor: "purple",
    startMs: lcp.ttfbMs,
    endMs: lcp.totalMs,
    durationMs: postTtfbMs,
    leadInMs: lcp.ttfbMs,
    callout: `+${postTtfbMs} ms`,
    segments: buildLcpPostTtfbSegments(lcp),
  };
}

function buildLcpPhaseRows(lcp) {
  const t1 = lcp.ttfbMs;
  const t2 = t1 + lcp.loadDelayMs;
  const t3 = t2 + lcp.loadDurationMs;
  return [
    {
      key: "lcp-1",
      label: "1. TTFB",
      dotColor: "blue",
      startMs: 0,
      endMs: t1,
      durationMs: lcp.ttfbMs,
      callout: `${lcp.ttfbMs} ms`,
      segments: [{ label: "1. TTFB", ms: lcp.ttfbMs, color: "blue" }],
    },
    {
      key: "lcp-2",
      label: "2. Load Delay",
      dotColor: "amber",
      startMs: t1,
      endMs: t2,
      durationMs: lcp.loadDelayMs,
      callout: `${lcp.loadDelayMs} ms`,
      segments: [
        {
          label: "2. Resource Load Delay",
          ms: lcp.loadDelayMs,
          color: "amber",
        },
      ],
    },
    {
      key: "lcp-3",
      label: "3. Load Duration",
      dotColor: "pink",
      startMs: t2,
      endMs: t3,
      durationMs: lcp.loadDurationMs,
      callout: `${lcp.loadDurationMs} ms`,
      segments: [
        {
          label: "3. Resource Load Duration",
          ms: lcp.loadDurationMs,
          color: "pink",
        },
      ],
    },
    {
      key: "lcp-4",
      label: "4. Render Delay",
      dotColor: "purple",
      startMs: t3,
      endMs: lcp.totalMs,
      durationMs: lcp.renderDelayMs,
      callout: `${lcp.renderDelayMs} ms`,
      segments: [
        {
          label: "4. Element Render Delay",
          ms: lcp.renderDelayMs,
          color: "purple",
        },
      ],
    },
  ];
}

function collectRowsForScope(snap, scope) {
  const nav = snap.navigation;
  if (scope === "ttfb") {
    return [
      buildRedirectRow(nav),
      buildDnsOnlyRow(nav),
      buildConnectOnlyRow(nav),
      buildBackendRow(nav),
      buildHtmlDownloadRow(nav),
    ];
  }

  if (scope === "lcp") {
    return snap.lcpDetails ? buildLcpPhaseRows(snap.lcpDetails) : [];
  }

  const rows = [];
  if (nav.redirectMs > 0 || nav.redirectCount > 0) {
    rows.push(buildRedirectRow(nav));
  }
  rows.push(buildDnsAndTlsRow(nav));
  rows.push(buildBackendRow(nav));
  rows.push(buildHtmlDownloadRow(nav));
  if (snap.renderBlocking?.length > 0) {
    rows.push(buildRenderBlockingRow(snap.renderBlocking));
  }
  if (snap.lcpDetails) {
    rows.push(buildLcpCascadeRow(snap.lcpDetails));
  }
  return rows;
}

function computeRawMaxMs(snap, rows, scope) {
  const rowMax = rows.reduce((max, r) => Math.max(max, r.endMs), 1);
  if (scope === "ttfb") {
    return Math.max(rowMax, snap.navigation.responseEndMs || 1);
  }
  if (scope === "lcp") {
    return Math.max(rowMax, snap.lcpDetails?.totalMs || 1);
  }
  return Math.max(
    rowMax,
    snap.navigation.responseEndMs || 1,
    snap.fcp || 0,
    snap.lcpDetails?.totalMs || 0,
  );
}

function collectMilestones(snap, domainMs, scope) {
  const markers = [];
  const ttfb = snap.navigation.ttfb;
  if (ttfb > 0 && ttfb <= domainMs) {
    markers.push({ label: "TTFB", ms: ttfb, tone: "cyan" });
  }
  if (scope !== "ttfb" && snap.fcp > 0 && snap.fcp <= domainMs) {
    markers.push({ label: "FCP", ms: snap.fcp, tone: "green" });
  }
  const lcpMs = snap.lcpDetails?.totalMs;
  if (scope !== "ttfb" && lcpMs > 0 && lcpMs <= domainMs) {
    markers.push({ label: "LCP", ms: lcpMs, tone: "purple" });
  }
  return markers;
}

function collectLegendItems(snap, scope) {
  const nav = snap.navigation;
  const lcp = snap.lcpDetails;

  if (scope === "lcp" && lcp) {
    return [
      {
        label: "1. TTFB",
        ms: lcp.ttfbMs,
        color: "blue",
        refMs: lcp.totalMs,
        targetKey: "lcp-1",
      },
      {
        label: "2. Load Delay",
        ms: lcp.loadDelayMs,
        color: "amber",
        refMs: lcp.totalMs,
        targetKey: "lcp-2",
      },
      {
        label: "3. Load Duration",
        ms: lcp.loadDurationMs,
        color: "pink",
        refMs: lcp.totalMs,
        targetKey: "lcp-3",
      },
      {
        label: "4. Render Delay",
        ms: lcp.renderDelayMs,
        color: "purple",
        refMs: lcp.totalMs,
        targetKey: "lcp-4",
      },
    ];
  }

  const totalNav = Math.max(1, nav.responseEndMs);
  const items = [];
  if (nav.redirectMs > 0 || scope === "ttfb") {
    items.push({
      label: "Redirect",
      ms: nav.redirectMs,
      color: "red",
      refMs: totalNav,
      targetKey: "redirect",
    });
  }
  items.push(
    {
      label: "DNS + TLS",
      ms: nav.dnsMs + nav.connectMs,
      color: "teal",
      refMs: totalNav,
      targetKey: scope === "ttfb" ? "connect" : "dns-tls",
    },
    {
      label: "Backend / FPC",
      ms: nav.backendMs,
      color: "orange",
      refMs: totalNav,
      targetKey: "backend",
    },
    {
      label: "HTML Download",
      ms: nav.downloadMs,
      color: "amber",
      refMs: totalNav,
      targetKey: "download",
    },
  );
  if (scope === "all" && lcp) {
    items.push(
      {
        label: "LCP Load",
        ms: lcp.loadDelayMs + lcp.loadDurationMs,
        color: "pink",
        refMs: lcp.totalMs,
        targetKey: "lcp-cascade",
        phaseKey: "lcp-3",
      },
      {
        label: "LCP Render",
        ms: lcp.renderDelayMs,
        color: "purple",
        refMs: lcp.totalMs,
        targetKey: "lcp-cascade",
        phaseKey: "lcp-4",
      },
    );
  }
  return items;
}

function buildZoomControlGroup(onChange) {
  const group = document.createElement("div");
  group.className = "mageforge-wf-control-group";

  const decBtn = document.createElement("button");
  decBtn.type = "button";
  decBtn.className = "mageforge-wf-ctrl-btn";
  decBtn.dataset.wfFocusId = "zoom-dec";
  decBtn.textContent = "‹";
  decBtn.title = "Zoom out timeline";

  const zoomReadout = document.createElement("button");
  zoomReadout.type = "button";
  zoomReadout.className = "mageforge-wf-ctrl-btn is-readout";
  zoomReadout.dataset.wfFocusId = "zoom-readout";
  zoomReadout.title = "Cycle horizontal zoom (1× / 2× / 4×)";

  const incBtn = document.createElement("button");
  incBtn.type = "button";
  incBtn.className = "mageforge-wf-ctrl-btn";
  incBtn.dataset.wfFocusId = "zoom-inc";
  incBtn.textContent = "›";
  incBtn.title = "Zoom in timeline";

  const syncZoomButtons = () => {
    const activeBefore = document.activeElement;
    decBtn.disabled = waterfallState.zoomIndex === 0;
    incBtn.disabled = waterfallState.zoomIndex >= ZOOM_STEPS.length - 1;
    zoomReadout.textContent = `${ZOOM_STEPS[waterfallState.zoomIndex]}×`;
    if (waterfallState.zoomIndex === 0) {
      waterfallState.scrollLeft = 0;
    }
    if (
      (activeBefore === decBtn && decBtn.disabled) ||
      (activeBefore === incBtn && incBtn.disabled)
    ) {
      zoomReadout.focus({ preventScroll: true });
    }
  };
  syncZoomButtons();

  decBtn.onclick = (e) => {
    e.stopPropagation();
    waterfallState.zoomIndex = Math.max(0, waterfallState.zoomIndex - 1);
    syncZoomButtons();
    onChange();
  };
  zoomReadout.onclick = (e) => {
    e.stopPropagation();
    waterfallState.zoomIndex =
      (waterfallState.zoomIndex + 1) % ZOOM_STEPS.length;
    syncZoomButtons();
    onChange();
  };
  incBtn.onclick = (e) => {
    e.stopPropagation();
    waterfallState.zoomIndex = Math.min(
      ZOOM_STEPS.length - 1,
      waterfallState.zoomIndex + 1,
    );
    syncZoomButtons();
    onChange();
  };

  group.appendChild(decBtn);
  group.appendChild(zoomReadout);
  group.appendChild(incBtn);
  return group;
}

function buildScopeControlGroup(hasLcp, onChange) {
  const group = document.createElement("div");
  group.className = "mageforge-wf-control-group";
  const buttons = [];

  const syncScopeButtons = () => {
    buttons.forEach(({ key, btn }) => {
      btn.classList.toggle("is-active", waterfallState.scope === key);
    });
  };

  SCOPE_OPTIONS.forEach(([key, label]) => {
    if (key === "lcp" && !hasLcp) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mageforge-wf-ctrl-btn";
    btn.dataset.wfFocusId = `scope:${key}`;
    btn.textContent = label;
    btn.onclick = (e) => {
      e.stopPropagation();
      waterfallState.scope = key;
      syncScopeButtons();
      onChange();
    };
    buttons.push({ key, btn });
    group.appendChild(btn);
  });

  syncScopeButtons();
  return group;
}

export function buildWaterfallSectionHeader(hasLcp, onStateChange) {
  const bar = document.createElement("div");
  bar.className = "mageforge-wf-section-bar";

  const heading = document.createElement("p");
  heading.className = "mageforge-section-heading mageforge-wf-heading";
  heading.textContent = "TTFB Waterfall & LCP 4-Phase Breakdown";
  bar.appendChild(heading);

  const controls = document.createElement("div");
  controls.className = "mageforge-wf-controls";
  controls.appendChild(buildZoomControlGroup(onStateChange));
  controls.appendChild(buildScopeControlGroup(hasLcp, onStateChange));
  bar.appendChild(controls);

  return bar;
}

function appendGridLinesAndMilestones(
  trackEl,
  milestones,
  domainMs,
  showBadge,
) {
  [0, 25, 50, 75, 100].forEach((pct) => {
    const line = document.createElement("span");
    line.className = "mageforge-wf-gridline";
    line.style.left = `${pct}%`;
    trackEl.appendChild(line);
  });

  milestones.forEach((m) => {
    const pct = clampPct((m.ms / domainMs) * 100);
    const marker = document.createElement("span");
    marker.className = `mageforge-wf-milestone mageforge-wf-milestone--${m.tone}`;
    marker.style.left = `${pct}%`;
    marker.title = `${m.label}: ${m.ms} ms`;

    if (showBadge) {
      const tag = document.createElement("span");
      tag.className = "mageforge-wf-milestone-tag";
      tag.textContent = m.label;
      marker.appendChild(tag);
    }
    trackEl.appendChild(marker);
  });
}

function buildAxisRulerRow(domainMs, milestones) {
  const row = document.createElement("div");
  row.className = "mageforge-wf-ruler-row";

  const labelSpacer = document.createElement("div");
  labelSpacer.className = "mageforge-wf-label-cell mageforge-wf-ruler-label";
  labelSpacer.textContent = "Phase";
  row.appendChild(labelSpacer);

  const track = document.createElement("div");
  track.className = "mageforge-wf-track-cell mageforge-wf-ruler-track";

  [0, 0.25, 0.5, 0.75, 1].forEach((ratio) => {
    const tick = document.createElement("span");
    tick.className =
      "mageforge-wf-tick" +
      (ratio === 0 ? " is-start" : ratio === 1 ? " is-end" : "");
    tick.style.left = `${ratio * 100}%`;
    tick.textContent = `${Math.round(domainMs * ratio)} ms`;
    track.appendChild(tick);
  });

  appendGridLinesAndMilestones(track, milestones, domainMs, true);
  row.appendChild(track);
  return row;
}

function positionCalloutElement(callout, startPct, endPct, hasLeadIn) {
  if (endPct <= 84) {
    callout.style.left = `${endPct}%`;
    callout.classList.add("is-after");
  } else if (!hasLeadIn && startPct >= 22) {
    callout.style.right = `${100 - startPct}%`;
    callout.classList.add("is-before");
  } else {
    callout.style.right = `${Math.max(1, 100 - endPct)}%`;
    callout.classList.add("is-inside");
  }
}

function appendRowSegments(capsule, row, referenceMs, callbacks) {
  const totalSegMs = row.segments.reduce((sum, s) => sum + s.ms, 0);
  let offsetMs = row.startMs;

  row.segments.forEach((seg) => {
    const segEl = document.createElement("span");
    segEl.className = `mageforge-wf-seg mageforge-wf-seg--${seg.color}`;
    const widthShare =
      totalSegMs > 0 ? (seg.ms / totalSegMs) * 100 : 100 / row.segments.length;
    segEl.style.width = `${Math.max(4, widthShare)}%`;

    const segStart = offsetMs;
    const segEnd = offsetMs + seg.ms;
    offsetMs = segEnd;
    const summary = formatDetailLine(
      seg.label,
      segStart,
      segEnd,
      seg.ms,
      referenceMs,
    );
    segEl.title = `${summary} — click for details`;
    segEl.addEventListener("mouseenter", () =>
      callbacks.onHover(summary, row.dotColor),
    );
    if (seg.phaseKey) {
      segEl.addEventListener("click", (e) => {
        e.stopPropagation();
        callbacks.onSelect(row.key, seg.phaseKey);
      });
    }
    capsule.appendChild(segEl);
  });
}

function attachRowInteractions(rowEl, row, rowSummary, callbacks) {
  rowEl.setAttribute("role", "button");
  rowEl.setAttribute("tabindex", "0");
  rowEl.dataset.rowKey = row.key;
  rowEl.dataset.wfFocusId = `row:${row.key}`;
  rowEl.addEventListener("mouseenter", () =>
    callbacks.onHover(rowSummary, row.dotColor),
  );
  rowEl.addEventListener("click", (e) => {
    e.stopPropagation();
    callbacks.onSelect(row.key, "");
  });
  rowEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onSelect(row.key, "");
    }
  });
}

function buildWaterfallRowEl(
  row,
  domainMs,
  milestones,
  referenceMs,
  callbacks,
) {
  const rowEl = document.createElement("div");
  rowEl.className = "mageforge-wf-row";

  const rowSummary = formatDetailLine(
    row.label,
    row.startMs,
    row.endMs,
    row.durationMs,
    referenceMs,
  );
  attachRowInteractions(rowEl, row, rowSummary, callbacks);

  const labelCell = document.createElement("div");
  labelCell.className = "mageforge-wf-label-cell";
  const dot = document.createElement("span");
  dot.className = `mageforge-waterfall-dot mageforge-waterfall-dot--${row.dotColor}`;
  const lblText = document.createElement("span");
  lblText.className = "mageforge-wf-label-text";
  lblText.textContent = row.label;
  lblText.title = `${rowSummary} — click for details`;
  labelCell.appendChild(dot);
  labelCell.appendChild(lblText);
  rowEl.appendChild(labelCell);

  const trackCell = document.createElement("div");
  trackCell.className = "mageforge-wf-track-cell";
  appendGridLinesAndMilestones(trackCell, milestones, domainMs, false);

  if (row.leadInMs > 0) {
    const leadIn = document.createElement("div");
    leadIn.className = "mageforge-wf-lead-in";
    leadIn.style.left = "0%";
    leadIn.style.width = `${clampPct((row.leadInMs / domainMs) * 100)}%`;
    leadIn.title = `1. TTFB: 0 ms → ${row.leadInMs} ms (${row.leadInMs} ms) — click for details`;
    leadIn.addEventListener("click", (e) => {
      e.stopPropagation();
      callbacks.onSelect(row.key, "lcp-1");
    });
    trackCell.appendChild(leadIn);
  }

  const startPct = clampPct((row.startMs / domainMs) * 100);
  const rawWidthPct = (row.durationMs / domainMs) * 100;
  const widthPct =
    row.durationMs > 0
      ? Math.min(100 - startPct, Math.max(1.2, rawWidthPct))
      : 0.6;
  const endPct = clampPct(startPct + widthPct);

  const capsule = document.createElement("div");
  capsule.className =
    "mageforge-wf-bar-capsule" + (row.durationMs === 0 ? " is-zero" : "");
  capsule.style.left = `${startPct}%`;
  capsule.style.width = `${widthPct}%`;
  appendRowSegments(capsule, row, referenceMs, callbacks);
  trackCell.appendChild(capsule);

  const callout = document.createElement("span");
  callout.className = "mageforge-wf-callout";
  callout.textContent = row.callout;
  positionCalloutElement(callout, startPct, endPct, Boolean(row.leadInMs > 0));
  trackCell.appendChild(callout);

  rowEl.appendChild(trackCell);
  return rowEl;
}

function appendBracketElement(track, modifier, leftPct, widthPct, text) {
  const bracket = document.createElement("div");
  bracket.className = `mageforge-wf-bracket mageforge-wf-bracket--${modifier}`;
  bracket.style.left = `${leftPct}%`;
  bracket.style.width = `${widthPct}%`;
  const span = document.createElement("span");
  span.textContent = text;
  bracket.appendChild(span);
  track.appendChild(bracket);
}

function buildLcpBracketRow(lcp, domainMs, milestones) {
  const row = document.createElement("div");
  row.className = "mageforge-wf-bracket-row";

  const labelSpacer = document.createElement("div");
  labelSpacer.className = "mageforge-wf-label-cell";
  row.appendChild(labelSpacer);

  const track = document.createElement("div");
  track.className = "mageforge-wf-track-cell mageforge-wf-bracket-track";
  appendGridLinesAndMilestones(track, milestones, domainMs, false);

  const ttfbPct = clampPct((lcp.ttfbMs / domainMs) * 100);
  const lcpPct = clampPct((lcp.totalMs / domainMs) * 100);
  const postWidth = Math.max(0, lcpPct - ttfbPct);

  if (ttfbPct >= 14 && postWidth >= 14) {
    appendBracketElement(track, "ttfb", 0, ttfbPct, `TTFB ${lcp.ttfbMs} ms`);
    appendBracketElement(
      track,
      "lcp",
      ttfbPct,
      postWidth,
      `LCP ${lcp.totalMs} ms`,
    );
  } else if (lcpPct >= 12) {
    appendBracketElement(track, "lcp", 0, lcpPct, `LCP ${lcp.totalMs} ms`);
  }

  row.appendChild(track);
  return row;
}

function buildLegendStrip(items, onSelect) {
  const legend = document.createElement("div");
  legend.className = "mageforge-waterfall-legend mageforge-wf-legend-grid";

  items.forEach((item) => {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "mageforge-waterfall-legend-item is-interactive";
    cell.dataset.wfFocusId = `legend:${item.targetKey}:${item.phaseKey || "root"}`;
    cell.onclick = (e) => {
      e.stopPropagation();
      if (item.targetKey) onSelect(item.targetKey, item.phaseKey || "");
    };

    const lbl = document.createElement("span");
    lbl.className = "mageforge-waterfall-legend-label";
    const dot = document.createElement("span");
    dot.className = `mageforge-waterfall-dot mageforge-waterfall-dot--${item.color}`;
    const txt = document.createElement("span");
    txt.textContent = item.label;
    lbl.appendChild(dot);
    lbl.appendChild(txt);

    const pct = Math.round((item.ms / Math.max(1, item.refMs)) * 100);
    const val = document.createElement("span");
    val.className = "mageforge-waterfall-legend-val";
    val.textContent = `${item.ms} ms (${pct}%)`;

    cell.appendChild(lbl);
    cell.appendChild(val);
    legend.appendChild(cell);
  });

  return legend;
}

function createSelectionController(rows, snap, detailHost, rowElements) {
  const sync = () => {
    const selectedRow = rows.find(
      (r) => r.key === waterfallState.selectedRowKey,
    );
    rowElements.forEach((el) => {
      const active =
        Boolean(selectedRow) && el.dataset.rowKey === selectedRow.key;
      el.classList.toggle("is-selected", active);
      el.setAttribute("aria-expanded", active ? "true" : "false");
    });

    detailHost.replaceChildren();
    if (!selectedRow) return;

    const drawer = buildWaterfallDetailDrawer(
      snap,
      selectedRow,
      waterfallState.selectedPhaseKey,
      () => {
        waterfallState.selectedRowKey = null;
        waterfallState.selectedPhaseKey = "";
        sync();
      },
    );
    if (drawer) detailHost.appendChild(drawer);
  };

  const select = (rowKey, phaseKey = "") => {
    const same =
      waterfallState.selectedRowKey === rowKey &&
      waterfallState.selectedPhaseKey === phaseKey;
    waterfallState.selectedRowKey = same ? null : rowKey;
    waterfallState.selectedPhaseKey = same ? "" : phaseKey;
    sync();
  };

  return { sync, select };
}

export function buildWaterfallChartBody(snap) {
  const activeScope =
    waterfallState.scope === "lcp" && !snap.lcpDetails
      ? "all"
      : waterfallState.scope;
  const rows = collectRowsForScope(snap, activeScope);
  const rawMaxMs = computeRawMaxMs(snap, rows, activeScope);
  const domainMs = computeNiceDomainMs(rawMaxMs);
  const milestones = collectMilestones(snap, domainMs, activeScope);
  const referenceMs =
    activeScope === "ttfb"
      ? Math.max(1, snap.navigation.responseEndMs)
      : Math.max(1, snap.lcpDetails?.totalMs || snap.navigation.responseEndMs);

  const fragment = document.createDocumentFragment();

  const defaultReadout =
    "Click any waterfall bar to inspect resources & diagnostics · Hover for timestamps";
  const readoutEl = document.createElement("div");
  readoutEl.className = "mageforge-wf-readout";
  const readoutDot = document.createElement("span");
  readoutDot.className =
    "mageforge-waterfall-dot mageforge-waterfall-dot--cyan";
  const readoutText = document.createElement("span");
  readoutText.textContent = defaultReadout;
  readoutEl.appendChild(readoutDot);
  readoutEl.appendChild(readoutText);

  const setHoverDetail = (text, color = "cyan") => {
    readoutDot.className = `mageforge-waterfall-dot mageforge-waterfall-dot--${color}`;
    readoutText.textContent = text;
  };

  const detailHost = document.createElement("div");
  detailHost.className = "mageforge-wf-detail-host";
  const rowElements = [];
  const controller = createSelectionController(
    rows,
    snap,
    detailHost,
    rowElements,
  );

  const viewport = document.createElement("div");
  viewport.className = "mageforge-wf-viewport";
  viewport.addEventListener("mouseleave", () =>
    setHoverDetail(defaultReadout, "cyan"),
  );
  bindViewportScrollPersistence(viewport);

  const zoomFactor = ZOOM_STEPS[waterfallState.zoomIndex] || 1;
  const canvas = document.createElement("div");
  canvas.className = "mageforge-wf-canvas";
  if (zoomFactor > 1) {
    canvas.style.width = `${zoomFactor * 100}%`;
  }

  const callbacks = {
    onHover: setHoverDetail,
    onSelect: controller.select,
  };
  canvas.appendChild(buildAxisRulerRow(domainMs, milestones));
  rows.forEach((row) => {
    const rowEl = buildWaterfallRowEl(
      row,
      domainMs,
      milestones,
      referenceMs,
      callbacks,
    );
    rowElements.push(rowEl);
    canvas.appendChild(rowEl);
  });
  if (activeScope === "all" && snap.lcpDetails) {
    canvas.appendChild(
      buildLcpBracketRow(snap.lcpDetails, domainMs, milestones),
    );
  }

  controller.sync();
  viewport.appendChild(canvas);
  fragment.appendChild(viewport);
  fragment.appendChild(readoutEl);
  fragment.appendChild(detailHost);
  fragment.appendChild(
    buildLegendStrip(collectLegendItems(snap, activeScope), controller.select),
  );

  return fragment;
}
