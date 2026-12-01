/**
 * MageForge DevTools – Interactive Waterfall Drill-Down Inspector
 *
 * Renders contextual diagnostics, sub-phase breakdowns, render-blocking
 * CSS/JS asset tables, LCP element/resource inspection, and Magento/Hyvä
 * optimization guidance when a user clicks any row or segment in the
 * TTFB & LCP Waterfall chart.
 */

import { getReadableSelector } from "../audits/highlight.js";

function formatBytes(bytes) {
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

function buildDetailHeader(title, dotColor, windowText, onClose) {
  const header = document.createElement("div");
  header.className = "mageforge-wf-detail-header";

  const left = document.createElement("div");
  left.className = "mageforge-wf-detail-title-group";

  const dot = document.createElement("span");
  dot.className = `mageforge-waterfall-dot mageforge-waterfall-dot--${dotColor}`;

  const titleEl = document.createElement("span");
  titleEl.className = "mageforge-wf-detail-title";
  titleEl.textContent = title;

  const badge = createPill(windowText, "vendor");
  left.appendChild(dot);
  left.appendChild(titleEl);
  left.appendChild(badge);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "mageforge-wf-detail-close";
  closeBtn.dataset.wfFocusId = "detail-close";
  closeBtn.textContent = "×";
  closeBtn.title = "Close phase details";
  closeBtn.setAttribute("aria-label", "Close phase details");
  closeBtn.onclick = (e) => {
    e.stopPropagation();
    onClose();
  };

  header.appendChild(left);
  header.appendChild(closeBtn);
  return header;
}

function buildDetailDesc(text) {
  const p = document.createElement("p");
  p.className = "mageforge-wf-detail-desc";
  p.textContent = text;
  return p;
}

function buildKvGrid(items) {
  const grid = document.createElement("div");
  grid.className = "mageforge-wf-detail-kv-grid";

  items.forEach(({ label, value, tone }) => {
    const cell = document.createElement("div");
    cell.className = "mageforge-wf-detail-kv";

    const lbl = document.createElement("span");
    lbl.className = "mageforge-wf-detail-kv-label";
    lbl.textContent = label;

    const val = document.createElement("span");
    val.className =
      "mageforge-wf-detail-kv-val" +
      (tone ? ` mageforge-wf-detail-kv-val--${tone}` : "");
    val.textContent = value;

    cell.appendChild(lbl);
    cell.appendChild(val);
    grid.appendChild(cell);
  });

  return grid;
}

function buildDetailTip(text, tone = "info") {
  const tip = document.createElement("div");
  tip.className = `mageforge-wf-detail-tip mageforge-wf-detail-tip--${tone}`;
  tip.textContent = text;
  return tip;
}

function buildRedirectBody(nav) {
  const frag = document.createDocumentFragment();
  frag.appendChild(
    buildDetailDesc(
      "HTTP 301/302/307 redirects executed before the browser could request the final Magento document URL.",
    ),
  );
  frag.appendChild(
    buildKvGrid([
      {
        label: "Redirect Hops",
        value: `${nav.redirectCount}`,
        tone: nav.redirectCount > 0 ? "poor" : "good",
      },
      {
        label: "Added Latency",
        value: `${nav.redirectMs} ms`,
        tone: nav.redirectMs > 0 ? "warn" : "good",
      },
      {
        label: "Timing Window",
        value: `${nav.redirectStartMs} → ${nav.redirectEndMs} ms`,
      },
    ]),
  );

  const tipText =
    nav.redirectMs > 0 || nav.redirectCount > 0
      ? "Magento tip: Check web/unsecure/base_url vs HTTPS, trailing-slash rules, store-code redirects, or multi-hop Catalog URL Rewrites."
      : "Direct single-hop navigation — zero redirect latency added to TTFB.";
  frag.appendChild(
    buildDetailTip(tipText, nav.redirectMs > 0 ? "warn" : "good"),
  );
  return frag;
}

function buildNetworkSetupBody(nav) {
  const frag = document.createDocumentFragment();
  const totalMs = nav.dnsMs + nav.connectMs;
  frag.appendChild(
    buildDetailDesc(
      "Domain name lookup, TCP socket connection, and TLS handshake before sending the HTTP request.",
    ),
  );
  frag.appendChild(
    buildKvGrid([
      {
        label: "DNS Lookup",
        value: nav.dnsMs > 0 ? `${nav.dnsMs} ms` : "0 ms (cached)",
      },
      {
        label: "TCP Handshake",
        value: `${nav.tcpMs} ms`,
      },
      {
        label: "TLS Handshake",
        value: nav.tlsMs > 0 ? `${nav.tlsMs} ms` : "0 ms (reused)",
      },
      {
        label: "Protocol",
        value: (nav.protocol || "http").toUpperCase(),
        tone: nav.protocol === "h2" || nav.protocol === "h3" ? "good" : "",
      },
    ]),
  );

  const tipText =
    totalMs === 0
      ? "Existing HTTP/2 or Keep-Alive connection was reused with zero DNS/TLS overhead."
      : totalMs > 100
        ? "High connection setup cost: enable HTTP/2 or HTTP/3 (QUIC), TLS 1.3 session resumption, and CDN edge termination."
        : "Cold connection handshake completed within normal latency bounds.";
  frag.appendChild(buildDetailTip(tipText, totalMs > 100 ? "warn" : "good"));
  return frag;
}

function classifyBackendProfile(backendMs) {
  if (backendMs < 100) return { label: "Edge / Varnish Hit", tone: "good" };
  if (backendMs <= 350) return { label: "Warm FPC / App", tone: "warn" };
  return { label: "Uncached PHP / Slow", tone: "poor" };
}

function appendServerTimingList(frag, serverTiming) {
  if (!serverTiming || serverTiming.length === 0) return;
  const list = document.createElement("div");
  list.className = "mageforge-wf-detail-list";

  serverTiming.forEach((st) => {
    const item = document.createElement("div");
    item.className = "mageforge-wf-detail-item";

    const left = document.createElement("div");
    left.className = "mageforge-wf-detail-item-main";
    left.appendChild(createPill("Server-Timing", "vendor"));
    const nameEl = document.createElement("span");
    nameEl.className = "mageforge-wf-detail-mono";
    nameEl.textContent = st.description
      ? `${st.name} · ${st.description}`
      : st.name;
    left.appendChild(nameEl);

    const right = createPill(`${st.duration} ms`, "theme");
    item.appendChild(left);
    item.appendChild(right);
    list.appendChild(item);
  });

  frag.appendChild(list);
}

function buildBackendBody(nav) {
  const frag = document.createDocumentFragment();
  const profile = classifyBackendProfile(nav.backendMs);
  const ttfbShare = Math.round(
    (nav.backendMs / Math.max(1, nav.ttfb || 1)) * 100,
  );

  frag.appendChild(
    buildDetailDesc(
      "Server think time (requestStart → responseStart) waiting for Varnish/Fastly, Magento Full Page Cache, or PHP layout rendering to emit the first byte.",
    ),
  );
  frag.appendChild(
    buildKvGrid([
      {
        label: "Backend Wait",
        value: `${nav.backendMs} ms`,
        tone: profile.tone,
      },
      {
        label: "Share of TTFB",
        value: `${ttfbShare}% of ${nav.ttfb} ms`,
      },
      {
        label: "Cache Profile",
        value: profile.label,
        tone: profile.tone,
      },
    ]),
  );

  appendServerTimingList(frag, nav.serverTiming);

  const tipText =
    nav.backendMs > 350
      ? 'Magento tip: Check layout XML for cacheable="false" blocks (disables FPC for the entire page), verify X-Magento-Cache-Debug: HIT, and profile slow observers/plugins.'
      : "Backend response arrived quickly. Expose Server-Timing headers in Nginx/Varnish/Magento to break this bar into DB & app sub-metrics.";
  frag.appendChild(
    buildDetailTip(tipText, nav.backendMs > 350 ? "warn" : "info"),
  );
  return frag;
}

function computeCompressionLabel(transferSize, decodedSize) {
  if (!decodedSize || decodedSize <= 0) return "—";
  if (!transferSize || transferSize <= 0) return "Local / Cached";
  if (transferSize >= decodedSize) return "Uncompressed";
  const savedPct = Math.round((1 - transferSize / decodedSize) * 100);
  return `${savedPct}% saved (Brotli/Gzip)`;
}

function buildHtmlDownloadBody(nav) {
  const frag = document.createDocumentFragment();
  const isLargeHtml = nav.decodedBodySize > 512 * 1024;

  frag.appendChild(
    buildDetailDesc(
      "Time spent downloading the HTML document stream from first byte (responseStart) to responseEnd.",
    ),
  );
  frag.appendChild(
    buildKvGrid([
      { label: "Transfer Size", value: formatBytes(nav.transferSize) },
      {
        label: "Decoded HTML",
        value: formatBytes(nav.decodedBodySize),
        tone: isLargeHtml ? "warn" : "good",
      },
      {
        label: "Compression",
        value: computeCompressionLabel(nav.transferSize, nav.decodedBodySize),
      },
      {
        label: "DOM Interactive",
        value: nav.domInteractive ? `${nav.domInteractive} ms` : "—",
      },
    ]),
  );

  const tipText = isLargeHtml
    ? "Decoded HTML exceeds 512 KB: audit deeply nested mega-menus, inline JSON/Alpine state payloads, and unpaginated product carousels."
    : "HTML payload size and transfer streaming are lean.";
  frag.appendChild(buildDetailTip(tipText, isLargeHtml ? "warn" : "good"));
  return frag;
}

function appendDomHintBadges(container, res) {
  const hint = res.domHint;
  if (!hint) return;
  container.appendChild(createPill(hint.location, "vendor"));
  if (res.kind === "CSS" && hint.media) {
    container.appendChild(createPill(`media="${hint.media}"`, "vendor"));
  }
  if (hint.missingDefer) {
    container.appendChild(createPill("missing defer/async", "danger"));
  }
}

function buildBlockingResourceItem(res) {
  const item = document.createElement("div");
  item.className = "mageforge-wf-detail-item";

  const main = document.createElement("div");
  main.className = "mageforge-wf-detail-item-main";

  const kindMod = res.kind === "JS" ? "danger" : "theme";
  main.appendChild(createPill(res.kind, kindMod));

  const urlEl = document.createElement("span");
  urlEl.className = "mageforge-wf-detail-mono";
  urlEl.textContent = res.shortUrl;
  urlEl.title = res.url;
  main.appendChild(urlEl);

  appendDomHintBadges(main, res);

  const badges = document.createElement("div");
  badges.className = "mageforge-wf-detail-item-badges";
  badges.appendChild(
    createPill(formatBytes(res.transferSize || res.decodedBodySize), "vendor"),
  );
  badges.appendChild(
    createPill(
      `${res.startTime}→${res.endTime} ms (${res.duration} ms)`,
      res.duration >= 100 ? "danger" : "overridden",
    ),
  );

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "mageforge-finding-inspect-btn";
  copyBtn.dataset.wfFocusId = `detail-copy:${res.url}`;
  copyBtn.textContent = "Copy URL";
  copyBtn.onclick = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(res.url);
    copyBtn.textContent = "Copied ✓";
    setTimeout(() => {
      copyBtn.textContent = "Copy URL";
    }, 1200);
  };
  badges.appendChild(copyBtn);

  item.appendChild(main);
  item.appendChild(badges);
  return item;
}

function buildRenderBlockingBody(snap) {
  const frag = document.createDocumentFragment();
  const assets = snap.renderBlocking || [];
  const cssCount = assets.filter((a) => a.kind === "CSS").length;
  const jsCount = assets.filter((a) => a.kind === "JS").length;

  frag.appendChild(
    buildDetailDesc(
      `Browser rendering (FCP & LCP) was paused until ${assets.length} render-blocking resource${assets.length !== 1 ? "s" : ""} (${cssCount} CSS, ${jsCount} JS) finished downloading and parsing.`,
    ),
  );

  const list = document.createElement("div");
  list.className = "mageforge-wf-detail-list";
  assets.forEach((res) => {
    list.appendChild(buildBlockingResourceItem(res));
  });
  frag.appendChild(list);

  frag.appendChild(
    buildDetailTip(
      'Magento / Hyvä tip: Keep Tailwind CSS purged, move print/non-critical styles to media="print" or async preload, and ensure all <script> tags carry defer or type="module".',
      jsCount > 0 ? "warn" : "info",
    ),
  );
  return frag;
}

function buildLcpPhasesSublist(lcp, activePhaseKey) {
  const t1 = lcp.ttfbMs;
  const t2 = t1 + lcp.loadDelayMs;
  const t3 = t2 + lcp.loadDurationMs;
  const phases = [
    {
      key: "lcp-1",
      label: "1. Time to First Byte (TTFB)",
      window: `0 → ${t1} ms`,
      ms: lcp.ttfbMs,
      color: "blue",
    },
    {
      key: "lcp-2",
      label: "2. Resource Load Delay",
      window: `${t1} → ${t2} ms`,
      ms: lcp.loadDelayMs,
      color: "amber",
    },
    {
      key: "lcp-3",
      label: "3. Resource Load Duration",
      window: `${t2} → ${t3} ms`,
      ms: lcp.loadDurationMs,
      color: "pink",
    },
    {
      key: "lcp-4",
      label: "4. Element Render Delay",
      window: `${t3} → ${lcp.totalMs} ms`,
      ms: lcp.renderDelayMs,
      color: "purple",
    },
  ];

  const list = document.createElement("div");
  list.className = "mageforge-wf-detail-list";

  phases.forEach((p) => {
    const row = document.createElement("div");
    row.className =
      "mageforge-wf-detail-item" +
      (activePhaseKey === p.key ? " is-highlighted" : "");

    const main = document.createElement("div");
    main.className = "mageforge-wf-detail-item-main";
    const dot = document.createElement("span");
    dot.className = `mageforge-waterfall-dot mageforge-waterfall-dot--${p.color}`;
    const lbl = document.createElement("span");
    lbl.textContent = p.label;
    main.appendChild(dot);
    main.appendChild(lbl);

    const right = document.createElement("div");
    right.className = "mageforge-wf-detail-item-badges";
    const pct = Math.round((p.ms / Math.max(1, lcp.totalMs)) * 100);
    right.appendChild(createPill(p.window, "vendor"));
    right.appendChild(
      createPill(`${p.ms} ms (${pct}%)`, pct >= 45 ? "theme" : "overridden"),
    );

    row.appendChild(main);
    row.appendChild(right);
    list.appendChild(row);
  });

  return list;
}

function buildLcpTargetRow(lcp) {
  const row = document.createElement("div");
  row.className = "mageforge-wf-detail-item";

  const main = document.createElement("div");
  main.className = "mageforge-wf-detail-item-main";
  main.appendChild(
    createPill(lcp.isResourceBacked ? "LCP Image" : "LCP Text/DOM", "vendor"),
  );

  const sel = document.createElement("span");
  sel.className = "mageforge-wf-detail-mono";
  sel.textContent = lcp.element
    ? getReadableSelector(lcp.element)
    : lcp.shortUrl || "DOM Element";
  main.appendChild(sel);

  if (lcp.resourceTransferSize > 0 || lcp.resourceDecodedSize > 0) {
    main.appendChild(
      createPill(
        formatBytes(lcp.resourceTransferSize || lcp.resourceDecodedSize),
        "vendor",
      ),
    );
  }
  if (lcp.isLazyImg) {
    main.appendChild(createPill('remove loading="lazy"!', "danger"));
  } else if (lcp.isResourceBacked && lcp.fetchPriority !== "high") {
    main.appendChild(createPill('missing fetchpriority="high"', "theme"));
  }

  const actions = document.createElement("div");
  actions.className = "mageforge-wf-detail-item-badges";

  if (lcp.element?.isConnected) {
    row.addEventListener("mouseenter", () => emitPreviewElement(lcp.element));
    row.addEventListener("mouseleave", () => emitPreviewElement(null));

    const inspectBtn = document.createElement("button");
    inspectBtn.type = "button";
    inspectBtn.className = "mageforge-finding-inspect-btn";
    inspectBtn.dataset.wfFocusId = "detail-inspect-lcp";
    inspectBtn.textContent = "Inspect Element";
    inspectBtn.onclick = (e) => {
      e.stopPropagation();
      emitInspectElement(lcp.element);
    };
    actions.appendChild(inspectBtn);
  }

  row.appendChild(main);
  row.appendChild(actions);
  return row;
}

function appendPreLcpBlockers(frag, blockers, lcpMs) {
  const preLcp = (blockers || [])
    .filter((b) => b.startTime < lcpMs)
    .slice(0, 3);
  if (preLcp.length === 0) return;

  const list = document.createElement("div");
  list.className = "mageforge-wf-detail-list";

  preLcp.forEach((b) => {
    const row = document.createElement("div");
    row.className = "mageforge-wf-detail-item";

    const main = document.createElement("div");
    main.className = "mageforge-wf-detail-item-main";
    main.appendChild(createPill("Pre-LCP Long Task", "danger"));
    const scriptLabel = b.scripts?.[0]?.shortSource || "Main-thread task";
    const span = document.createElement("span");
    span.className = "mageforge-wf-detail-mono";
    span.textContent = `${scriptLabel} @ ${Math.round(b.startTime)} ms`;
    main.appendChild(span);

    const dur = createPill(`${Math.round(b.duration)} ms`, "theme");
    row.appendChild(main);
    row.appendChild(dur);
    list.appendChild(row);
  });

  frag.appendChild(list);
}

function getLcpSubphaseBottleneckTip(lcp) {
  if (lcp.isLazyImg) {
    return {
      tone: "poor",
      text: 'Critical: LCP image has loading="lazy", delaying discovery until layout! Remove loading="lazy" and add fetchpriority="high" in the .phtml template.',
    };
  }
  if (lcp.ttfbMs > 800) {
    return {
      tone: lcp.ttfbMs > 1800 ? "poor" : "warn",
      text: `TTFB accounts for ${lcp.ttfbMs} ms of LCP (${lcp.totalMs} ms): verify Full Page Cache / Varnish HIT status and backend response time first.`,
    };
  }
  if (lcp.loadDelayMs >= 150) {
    return {
      tone: "warn",
      text: `Resource Load Delay is ${lcp.loadDelayMs} ms: preload the hero image (<link rel="preload" as="image" fetchpriority="high">) so fetching starts right at TTFB.`,
    };
  }
  if (lcp.loadDurationMs >= 400) {
    return {
      tone: "warn",
      text: `Resource Load Duration is ${lcp.loadDurationMs} ms: serve responsive srcset sizes in WebP/AVIF via CDN to shrink hero image transfer time.`,
    };
  }
  if (lcp.renderDelayMs >= 250) {
    return {
      tone: lcp.totalMs > 2500 ? "warn" : "info",
      text: `Element Render Delay is ${lcp.renderDelayMs} ms: check render-blocking CSS, custom webfont swaps, Alpine.js x-cloak/hydration, or pre-LCP Long Tasks.`,
    };
  }
  return null;
}

function getLcpBottleneckTip(lcp) {
  const phaseTip = getLcpSubphaseBottleneckTip(lcp);
  if (phaseTip) return phaseTip;

  if (lcp.totalMs > 4000) {
    return {
      tone: "poor",
      text: `LCP is ${lcp.totalMs} ms (Poor, > 4000 ms threshold): reduce cumulative TTFB, asset transfer, and render delay below 2500 ms.`,
    };
  }
  if (lcp.totalMs > 2500) {
    return {
      tone: "warn",
      text: `LCP is ${lcp.totalMs} ms (Needs Improvement, > 2500 ms threshold): trim backend TTFB and hero asset load/render overhead.`,
    };
  }
  return {
    tone: "good",
    text: `LCP painted in ${lcp.totalMs} ms (within Google's <= 2500 ms Good Core Web Vitals threshold).`,
  };
}

function buildLcpBody(snap, activePhaseKey) {
  const frag = document.createDocumentFragment();
  const lcp = snap.lcpDetails;
  if (!lcp) return frag;

  frag.appendChild(
    buildDetailDesc(
      "Google breaks Largest Contentful Paint into 4 sequential phases from navigation start (0 ms) to final hero element paint.",
    ),
  );
  frag.appendChild(buildLcpTargetRow(lcp));
  frag.appendChild(buildLcpPhasesSublist(lcp, activePhaseKey));
  appendPreLcpBlockers(frag, snap.blockers, lcp.totalMs);

  const tip = getLcpBottleneckTip(lcp);
  frag.appendChild(buildDetailTip(tip.text, tip.tone));
  return frag;
}

const PHASE_TITLES = {
  redirect: "HTTP Redirect Chain",
  "dns-tls": "DNS, TCP & TLS Connection Setup",
  dns: "DNS Domain Lookup",
  connect: "TCP & TLS Handshake",
  backend: "Backend / Full Page Cache Wait",
  download: "HTML Document Download",
  blocking: "Render-Blocking Network Assets",
  "lcp-cascade": "Largest Contentful Paint (4-Phase Breakdown)",
  "lcp-1": "LCP Phase 1 · Time to First Byte",
  "lcp-2": "LCP Phase 2 · Resource Load Delay",
  "lcp-3": "LCP Phase 3 · Resource Load Duration",
  "lcp-4": "LCP Phase 4 · Element Render Delay",
};

const DETAIL_BODY_BUILDERS = {
  redirect: (snap) => buildRedirectBody(snap.navigation),
  "dns-tls": (snap) => buildNetworkSetupBody(snap.navigation),
  dns: (snap) => buildNetworkSetupBody(snap.navigation),
  connect: (snap) => buildNetworkSetupBody(snap.navigation),
  backend: (snap) => buildBackendBody(snap.navigation),
  download: (snap) => buildHtmlDownloadBody(snap.navigation),
  blocking: (snap) => buildRenderBlockingBody(snap),
};

function buildPhaseDetailContent(snap, key, selectedPhaseKey) {
  const directBuilder = DETAIL_BODY_BUILDERS[key];
  if (directBuilder) return directBuilder(snap);
  if (key.startsWith("lcp")) {
    const activePhase = selectedPhaseKey || (key !== "lcp-cascade" ? key : "");
    return buildLcpBody(snap, activePhase);
  }
  return null;
}

export function buildWaterfallDetailDrawer(
  snap,
  selectedRow,
  selectedPhaseKey,
  onClose,
) {
  if (!selectedRow) return null;

  const drawer = document.createElement("div");
  drawer.className = "mageforge-wf-detail";
  drawer.setAttribute("data-accent", selectedRow.dotColor || "cyan");

  const key = selectedRow.key;
  const title = PHASE_TITLES[key] || selectedRow.label.replace(/^↳\s*/, "");
  const windowText = `${selectedRow.startMs} → ${selectedRow.endMs} ms · ${selectedRow.durationMs} ms`;

  drawer.appendChild(
    buildDetailHeader(title, selectedRow.dotColor, windowText, onClose),
  );

  const body = buildPhaseDetailContent(snap, key, selectedPhaseKey);
  if (body) drawer.appendChild(body);

  return drawer;
}
