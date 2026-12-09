/**
 * MageForge Toolbar Audit – Main-Thread Blockers
 *
 * Evaluates recorded browser Long Tasks (> 50 ms), Long Animation Frames (LoAF)
 * script attribution, and Total Blocking Time (TBT) on the current storefront.
 */

import { performanceCollector } from "../profiler-collector.js";

const KEY = "main-thread-blockers";

function resetBlockerAuditDom(context, description, auditItem, container) {
  context.setAuditDescription?.(KEY, description);
  context.setAuditUnavailable?.(KEY, false);
  if (auditItem) {
    auditItem.dataset.findingErrors = "0";
    auditItem.dataset.findingWarnings = "0";
    delete auditItem.dataset.explicitCounts;
  }
  if (container) {
    container.innerHTML = "";
    container.classList.remove(
      "mageforge-has-findings",
      "mageforge-findings-open",
    );
  }
}

function resolveBlockerAuditSeverity(snap) {
  if (snap.tbt >= 300 || snap.maxTask >= 150) return "error";
  if (snap.blockers.length > 0) return "warning";
  return "success";
}

function formatBlockerFindingLabel(blocker) {
  const topScript = blocker.scripts?.[0];
  if (!topScript) {
    return `${Math.round(blocker.duration)}ms long task @ ${Math.round(blocker.startTime)}ms`;
  }
  const fnPart = topScript.functionName ? ` (${topScript.functionName})` : "";
  return `${Math.round(blocker.duration)}ms — ${topScript.shortSource}${fnPart}`;
}

function buildBlockerFindingRow(blocker, isLast, context) {
  const topScript = blocker.scripts?.[0];
  const label = formatBlockerFindingLabel(blocker);

  const row = document.createElement("div");
  row.className =
    "mageforge-audit-finding " +
    (blocker.duration >= 150
      ? "mageforge-audit-finding--error"
      : "mageforge-audit-finding--warning");

  const treeEl = document.createElement("span");
  treeEl.className = "mageforge-finding-tree";
  treeEl.textContent = isLast ? "└─" : "├─";

  const textEl = document.createElement("span");
  textEl.className = "mageforge-finding-selector";
  textEl.textContent = label;
  textEl.title = topScript?.sourceURL || label;

  const openBtn = document.createElement("button");
  openBtn.type = "button";
  openBtn.className = "mageforge-finding-inspect-btn";
  openBtn.textContent = "Profiler";
  openBtn.onclick = (e) => {
    e.stopPropagation();
    context.switchTab?.("profiler");
  };

  row.appendChild(treeEl);
  row.appendChild(textEl);
  row.appendChild(openBtn);
  row.onclick = (e) => {
    e.stopPropagation();
    context.switchTab?.("profiler");
  };
  return row;
}

export default {
  key: KEY,
  icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"></rect><rect x="9" y="9" width="6" height="6"></rect><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"></path></svg>',
  label: "Main-Thread Blockers",
  description:
    "Detects JS long tasks (>50 ms), LoAF script culprits & Total Blocking Time",

  run(context, active) {
    const auditItem = context.menu?.querySelector(`[data-audit-key="${KEY}"]`);
    const findingsContainer = auditItem?.querySelector(
      ".mageforge-audit-findings",
    );

    if (!active) {
      resetBlockerAuditDom(
        context,
        this.description,
        auditItem,
        findingsContainer,
      );
      return;
    }

    const snap = performanceCollector.getSnapshot();
    if (!snap.capabilities.longtask && !snap.capabilities.loaf) {
      context.setAuditUnavailable?.(KEY, true);
      context.setAuditIssueCounts?.(KEY, 0, 0);
      context.setAuditCounterBadge(KEY, "N/A", "warning");
      context.setAuditDescription?.(
        KEY,
        "Long Task / LoAF APIs require a Chromium-based browser.",
      );
      return;
    }

    context.setAuditUnavailable?.(KEY, false);
    const count = snap.blockers.length;
    const severity = resolveBlockerAuditSeverity(snap);
    context.setAuditIssueCounts?.(
      KEY,
      severity === "error" ? count : 0,
      severity === "warning" ? count : 0,
    );

    if (count === 0) {
      context.setAuditCounterBadge(KEY, "0 · 0ms", "success");
      context.setAuditDescription?.(
        KEY,
        "0 main-thread blockers (>50 ms) recorded so far.",
      );
      return;
    }

    context.setAuditCounterBadge(KEY, `${count} · ${snap.tbt}ms`, severity);
    context.setAuditDescription?.(
      KEY,
      `${count} long task${count !== 1 ? "s" : ""} · ${snap.tbt} ms TBT · max ${snap.maxTask} ms`,
    );

    if (!findingsContainer) return;
    findingsContainer.innerHTML = "";
    findingsContainer.classList.add(
      "mageforge-has-findings",
      "mageforge-findings-open",
    );

    const list = document.createElement("div");
    list.className = "mageforge-findings-list";
    const displayed = snap.blockers.slice(0, 6);
    displayed.forEach((blocker, idx) => {
      list.appendChild(
        buildBlockerFindingRow(blocker, idx === displayed.length - 1, context),
      );
    });
    findingsContainer.appendChild(list);
  },
};
