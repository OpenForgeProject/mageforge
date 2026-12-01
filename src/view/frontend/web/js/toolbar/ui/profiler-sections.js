/**
 * MageForge DevTools – Extended Profiler Diagnostic Sections
 *
 * Renders:
 *   1. TTFB & Navigation Waterfall + Server-Timing headers
 *   2. Official 4-part LCP Phase Breakdown + Magento Block attribution
 *   3. Layout Shift (CLS) Culprit DOM nodes mapped to Magento .phtml blocks
 *   4. Runtime Magento AJAX / GraphQL / customer-data request monitor
 */

import { getReadableSelector } from "../audits/highlight.js";

function formatPayloadBytes(bytes) {
  if (!bytes || bytes <= 0) return "cached / 0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function createPill(text, modifier = "vendor") {
  const span = document.createElement("span");
  span.className = `mageforge-template-pill mageforge-template-pill--${modifier}`;
  span.textContent = text;
  return span;
}

function emitPreviewElement(element) {
  window.dispatchEvent(
    new CustomEvent("mageforge:toolbar:preview-element", {
      detail: { element },
    }),
  );
}

function emitInspectElement(element) {
  emitPreviewElement(null);
  window.dispatchEvent(
    new CustomEvent("mageforge:toolbar:inspect-element", {
      detail: { element, scrollIntoView: true, openPanel: true },
    }),
  );
}

function buildWaterfallBarAndLegend(phases, totalMs) {
  const safeTotal = Math.max(1, totalMs);
  const bar = document.createElement("div");
  bar.className = "mageforge-waterfall-bar";

  const legend = document.createElement("div");
  legend.className = "mageforge-waterfall-legend";

  phases.forEach((phase) => {
    const pct = Math.max(0, Math.round((phase.ms / safeTotal) * 100));
    if (phase.ms > 0) {
      const seg = document.createElement("div");
      seg.className = `mageforge-waterfall-seg mageforge-waterfall-seg--${phase.color}`;
      seg.style.width = `${Math.max(3, pct)}%`;
      seg.title = `${phase.label}: ${phase.ms} ms (${pct}%)`;
      bar.appendChild(seg);
    }

    const item = document.createElement("div");
    item.className = "mageforge-waterfall-legend-item";

    const lbl = document.createElement("span");
    lbl.className = "mageforge-waterfall-legend-label";
    const dot = document.createElement("span");
    dot.className = `mageforge-waterfall-dot mageforge-waterfall-dot--${phase.color}`;
    const txt = document.createElement("span");
    txt.textContent = phase.label;
    lbl.appendChild(dot);
    lbl.appendChild(txt);

    const val = document.createElement("span");
    val.className = "mageforge-waterfall-legend-val";
    val.textContent = `${phase.ms} ms (${pct}%)`;

    item.appendChild(lbl);
    item.appendChild(val);
    legend.appendChild(item);
  });

  return { bar, legend };
}

function attachBlockAttributionRow(card, targetEl, blockInfo) {
  const inspectTarget = blockInfo?.blockEl?.isConnected
    ? blockInfo.blockEl
    : targetEl;
  if (!inspectTarget?.isConnected && !blockInfo) return;

  const row = document.createElement("div");
  row.className = "mageforge-profiler-meta-row";

  const ref = document.createElement("div");
  ref.className = "mageforge-profiler-block-ref";

  if (blockInfo?.isOverride) {
    ref.appendChild(createPill("Override", "overridden"));
  } else if (blockInfo?.module) {
    ref.appendChild(createPill(blockInfo.module, "vendor"));
  }

  const label = document.createElement("span");
  label.textContent =
    blockInfo?.shortTemplate ||
    blockInfo?.alias ||
    getReadableSelector(inspectTarget);
  label.title = blockInfo?.template || label.textContent;
  ref.appendChild(label);
  row.appendChild(ref);

  if (inspectTarget?.isConnected) {
    row.addEventListener("mouseenter", () => emitPreviewElement(inspectTarget));
    row.addEventListener("mouseleave", () => emitPreviewElement(null));

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mageforge-finding-inspect-btn";
    btn.textContent = "Inspect Block";
    btn.onclick = (e) => {
      e.stopPropagation();
      emitInspectElement(inspectTarget);
    };
    row.appendChild(btn);
  }

  card.appendChild(row);
}

function getTtfbCardModifier(ttfb) {
  if (ttfb === null) return "";
  if (ttfb > 1800) return "mageforge-profiler-card--error";
  if (ttfb > 800) return "mageforge-profiler-card--warn";
  return "";
}

function appendTtfbMetadataBadges(badges, nav) {
  const pillMod =
    nav.ttfb > 1800 ? "danger" : nav.ttfb > 800 ? "theme" : "overridden";
  badges.appendChild(createPill(`TTFB ${nav.ttfb} ms`, pillMod));

  if (nav.protocol) {
    badges.appendChild(createPill(nav.protocol.toUpperCase(), "vendor"));
  }
  if (nav.redirectCount > 0) {
    badges.appendChild(
      createPill(
        `${nav.redirectCount} Redirect (${nav.redirectMs} ms)`,
        "danger",
      ),
    );
  }
  if (nav.decodedBodySize > 0) {
    const htmlWarn = nav.decodedBodySize > 512 * 1024 ? "theme" : "vendor";
    badges.appendChild(
      createPill(
        `HTML ${formatPayloadBytes(nav.transferSize)} / ${formatPayloadBytes(nav.decodedBodySize)}`,
        htmlWarn,
      ),
    );
  }
}

function appendServerTimingRow(card, serverTiming) {
  if (!serverTiming || serverTiming.length === 0) return;
  const row = document.createElement("div");
  row.className = "mageforge-profiler-meta-row";

  const badges = document.createElement("div");
  badges.className = "mageforge-profiler-card-badges";
  badges.appendChild(createPill("Server-Timing", "vendor"));

  serverTiming.slice(0, 6).forEach((st) => {
    const desc = st.description ? ` (${st.description})` : "";
    const dur = st.duration > 0 ? `: ${st.duration} ms` : "";
    badges.appendChild(createPill(`${st.name}${desc}${dur}`, "theme"));
  });

  row.appendChild(badges);
  card.appendChild(row);
}

function buildTtfbWaterfallCard(nav) {
  const card = document.createElement("div");
  card.className =
    `mageforge-profiler-card ${getTtfbCardModifier(nav.ttfb)}`.trim();

  const header = document.createElement("div");
  header.className = "mageforge-profiler-card-header";
  const badges = document.createElement("div");
  badges.className = "mageforge-profiler-card-badges";
  appendTtfbMetadataBadges(badges, nav);
  header.appendChild(badges);

  const right = document.createElement("span");
  right.className = "mageforge-profiler-timestamp";
  right.textContent = `Backend Wait: ${nav.backendMs} ms`;
  header.appendChild(right);
  card.appendChild(header);

  const networkSetupMs = nav.dnsMs + nav.connectMs;
  const totalResponseMs = Math.max(
    1,
    nav.redirectMs + networkSetupMs + nav.backendMs + nav.downloadMs,
  );
  const { bar, legend } = buildWaterfallBarAndLegend(
    [
      { label: "Redirect", ms: nav.redirectMs, color: "red" },
      { label: "DNS + TLS", ms: networkSetupMs, color: "cyan" },
      { label: "Backend / FPC Wait", ms: nav.backendMs, color: "blue" },
      { label: "HTML Download", ms: nav.downloadMs, color: "purple" },
    ],
    totalResponseMs,
  );

  card.appendChild(bar);
  card.appendChild(legend);
  appendServerTimingRow(card, nav.serverTiming);
  return card;
}

function getLcpCardModifier(totalMs) {
  if (totalMs > 4000) return "mageforge-profiler-card--error";
  if (totalMs > 2500) return "mageforge-profiler-card--warn";
  return "";
}

function buildLcpBreakdownCard(lcp) {
  const card = document.createElement("div");
  card.className =
    `mageforge-profiler-card ${getLcpCardModifier(lcp.totalMs)}`.trim();

  const header = document.createElement("div");
  header.className = "mageforge-profiler-card-header";
  const badges = document.createElement("div");
  badges.className = "mageforge-profiler-card-badges";

  const pillMod =
    lcp.totalMs > 4000 ? "danger" : lcp.totalMs > 2500 ? "theme" : "overridden";
  badges.appendChild(createPill(`LCP ${lcp.totalMs} ms`, pillMod));
  badges.appendChild(
    createPill(
      lcp.shortUrl ? `Image · ${lcp.shortUrl}` : "Text / DOM Element",
      "vendor",
    ),
  );
  if (lcp.isLazyImg) {
    badges.appendChild(createPill('loading="lazy" on LCP!', "danger"));
  }
  if (lcp.fetchPriority === "high") {
    badges.appendChild(createPill('fetchpriority="high"', "overridden"));
  }

  header.appendChild(badges);
  card.appendChild(header);

  const { bar, legend } = buildWaterfallBarAndLegend(
    [
      { label: "1. TTFB", ms: lcp.ttfbMs, color: "blue" },
      { label: "2. Resource Load Delay", ms: lcp.loadDelayMs, color: "amber" },
      {
        label: "3. Resource Load Duration",
        ms: lcp.loadDurationMs,
        color: "cyan",
      },
      {
        label: "4. Element Render Delay",
        ms: lcp.renderDelayMs,
        color: "purple",
      },
    ],
    lcp.totalMs,
  );

  card.appendChild(bar);
  card.appendChild(legend);
  attachBlockAttributionRow(card, lcp.element, lcp.blockInfo);
  return card;
}

export function buildTtfbAndLcpSection(snap, buildEmptyNote) {
  const section = document.createElement("div");
  section.className = "mageforge-profiler-section";

  const heading = document.createElement("p");
  heading.className = "mageforge-section-heading";
  heading.textContent = "TTFB Waterfall & LCP 4-Phase Breakdown";
  section.appendChild(heading);

  const nav = snap.navigation;
  if (!nav || nav.ttfb === null) {
    section.appendChild(
      buildEmptyNote("Navigation timing metrics are not yet available."),
    );
    return section;
  }

  const list = document.createElement("div");
  list.className = "mageforge-profiler-list";
  list.appendChild(buildTtfbWaterfallCard(nav));

  if (snap.lcpDetails) {
    list.appendChild(buildLcpBreakdownCard(snap.lcpDetails));
  }
  section.appendChild(list);
  return section;
}

function buildClsCulpritCard(item) {
  const isPoor = item.score >= 0.1;
  const isWarn = item.score >= 0.025;
  const card = document.createElement("div");
  card.className =
    "mageforge-profiler-card " +
    (isPoor
      ? "mageforge-profiler-card--error"
      : isWarn
        ? "mageforge-profiler-card--warn"
        : "");

  const top = document.createElement("div");
  top.className = "mageforge-profiler-card-header";
  const badges = document.createElement("div");
  badges.className = "mageforge-profiler-card-badges";

  const scoreMod = isPoor ? "danger" : isWarn ? "theme" : "overridden";
  badges.appendChild(createPill(`+${item.score.toFixed(4)} CLS`, scoreMod));

  const deltaText = `${item.shifts} shift${item.shifts !== 1 ? "s" : ""} · ΔY ${item.maxDy}px${item.maxDx > 0 ? ` · ΔX ${item.maxDx}px` : ""}`;
  badges.appendChild(createPill(deltaText, "vendor"));

  const sel = document.createElement("span");
  sel.className = "mageforge-profiler-script-src";
  sel.textContent = getReadableSelector(item.node);
  badges.appendChild(sel);

  top.appendChild(badges);
  card.appendChild(top);

  attachBlockAttributionRow(card, item.node, item.blockInfo);
  return card;
}

export function buildClsCulpritsSection(snap, buildEmptyNote) {
  const section = document.createElement("div");
  section.className = "mageforge-profiler-section";

  const heading = document.createElement("p");
  heading.className = "mageforge-section-heading";
  heading.textContent = `Layout Shift (CLS) Culprits & Magento Blocks (${snap.clsCulprits.length})`;
  section.appendChild(heading);

  if (snap.clsCulprits.length === 0) {
    const emptyMsg =
      snap.cls > 0
        ? `Layout shifts occurred (CLS ${snap.cls}), but the browser did not report attributable DOM source nodes.`
        : "Zero unexpected layout shifts recorded (CLS 0). All visible blocks stayed stable.";
    section.appendChild(buildEmptyNote(emptyMsg));
    return section;
  }

  const list = document.createElement("div");
  list.className = "mageforge-profiler-list";
  snap.clsCulprits.forEach((item) => {
    list.appendChild(buildClsCulpritCard(item));
  });
  section.appendChild(list);
  return section;
}

function getAjaxKindModifier(kind) {
  if (kind === "customer-data" || kind === "GraphQL") return "theme";
  if (kind === "3rd-Party") return "danger";
  return "vendor";
}

function getAjaxDurationModifier(duration) {
  if (duration >= 500) return "danger";
  if (duration >= 200) return "theme";
  return "vendor";
}

function buildAjaxRequestRow(req) {
  const row = document.createElement("div");
  row.className = "mageforge-block-row";
  row.title = `${req.url} (click to copy URL)`;
  row.onclick = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(req.url);
  };

  const main = document.createElement("div");
  main.className = "mageforge-block-row-main";
  const top = document.createElement("div");
  top.className = "mageforge-block-row-top";

  top.appendChild(createPill(req.kind, getAjaxKindModifier(req.kind)));

  const urlSpan = document.createElement("span");
  urlSpan.className = "mageforge-block-row-template";
  urlSpan.textContent = req.shortUrl;
  top.appendChild(urlSpan);
  main.appendChild(top);

  const badges = document.createElement("div");
  badges.className = "mageforge-block-row-badges";

  if (req.status > 0) {
    const statusMod = req.status >= 400 ? "danger" : "overridden";
    badges.appendChild(createPill(String(req.status), statusMod));
  }
  badges.appendChild(
    createPill(
      formatPayloadBytes(req.transferSize || req.decodedBodySize),
      "vendor",
    ),
  );
  badges.appendChild(
    createPill(`${req.duration} ms`, getAjaxDurationModifier(req.duration)),
  );

  row.appendChild(main);
  row.appendChild(badges);
  return row;
}

export function buildAjaxMonitorSection(snap, buildEmptyNote) {
  const section = document.createElement("div");
  section.className = "mageforge-profiler-section";

  const heading = document.createElement("p");
  heading.className = "mageforge-section-heading";
  heading.textContent = `Magento AJAX, GraphQL & customer-data (${snap.ajaxRequests.length})`;
  section.appendChild(heading);

  if (snap.ajaxRequests.length === 0) {
    section.appendChild(
      buildEmptyNote(
        "No runtime XHR / Fetch requests recorded yet (trigger minicart, search, or customer-data).",
      ),
    );
    return section;
  }

  const list = document.createElement("div");
  list.className = "mageforge-profiler-list";
  snap.ajaxRequests.forEach((req) => {
    list.appendChild(buildAjaxRequestRow(req));
  });
  section.appendChild(list);
  return section;
}
