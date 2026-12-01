/**
 * MageForge Toolbar Audit – Main-Thread Blockers
 *
 * Evaluates recorded browser Long Tasks (> 50 ms), Long Animation Frames (LoAF)
 * script attribution, and Total Blocking Time (TBT) on the current storefront.
 */

import { performanceCollector } from "../profiler-collector.js";

const KEY = "main-thread-blockers";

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
      context.setAuditDescription?.(KEY, this.description);
      if (auditItem) {
        auditItem.dataset.findingErrors = "0";
        auditItem.dataset.findingWarnings = "0";
      }
      if (findingsContainer) {
        findingsContainer.innerHTML = "";
        findingsContainer.classList.remove(
          "mageforge-has-findings",
          "mageforge-findings-open",
        );
      }
      return;
    }

    const snap = performanceCollector.getSnapshot();
    const count = snap.blockers.length;
    const tbt = snap.tbt;

    if (!snap.capabilities.longtask && !snap.capabilities.loaf) {
      context.setAuditCounterBadge(KEY, "N/A", "warning");
      context.setAuditDescription?.(
        KEY,
        "Long Task / LoAF APIs require a Chromium-based browser.",
      );
      return;
    }

    let severity = "success";
    if (tbt >= 300 || snap.maxTask >= 150) {
      severity = "error";
    } else if (count > 0) {
      severity = "warning";
    }

    if (auditItem) {
      auditItem.dataset.findingErrors =
        severity === "error" ? String(count) : "0";
      auditItem.dataset.findingWarnings =
        severity === "warning" ? String(count) : "0";
    }

    if (count === 0) {
      context.setAuditCounterBadge(KEY, "0 · 0ms", "success");
      context.setAuditDescription?.(
        KEY,
        "0 main-thread blockers (>50 ms) recorded so far.",
      );
      return;
    }

    context.setAuditCounterBadge(KEY, `${count} · ${tbt}ms`, severity);
    context.setAuditDescription?.(
      KEY,
      `${count} long task${count !== 1 ? "s" : ""} · ${tbt} ms TBT · max ${snap.maxTask} ms`,
    );

    if (!findingsContainer) return;
    findingsContainer.innerHTML = "";
    findingsContainer.classList.add(
      "mageforge-has-findings",
      "mageforge-findings-open",
    );

    const list = document.createElement("div");
    list.className = "mageforge-findings-list";

    snap.blockers.slice(0, 6).forEach((blocker, idx) => {
      const topScript = blocker.scripts?.[0];
      const label = topScript
        ? `${Math.round(blocker.duration)}ms — ${topScript.shortSource}${topScript.functionName ? ` (${topScript.functionName})` : ""}`
        : `${Math.round(blocker.duration)}ms long task @ ${Math.round(blocker.startTime)}ms`;

      const row = document.createElement("div");
      row.className =
        "mageforge-audit-finding " +
        (blocker.duration >= 150
          ? "mageforge-audit-finding--error"
          : "mageforge-audit-finding--warning");

      const treeEl = document.createElement("span");
      treeEl.className = "mageforge-finding-tree";
      treeEl.textContent =
        idx === Math.min(snap.blockers.length, 6) - 1 ? "└─" : "├─";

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
      list.appendChild(row);
    });

    findingsContainer.appendChild(list);
  },
};
