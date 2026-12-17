/**
 * MageForge Toolbar - Audit dispatcher
 */

import { audits, auditGroups } from "./audits/index.js";
import { performanceCollector } from "./profiler-collector.js";
import { ICON_COPY, ICON_CHECK } from "./ui/constants.js";
import {
  collectExportData,
  downloadTextFile,
  formatAiMarkdown,
  formatPlainText,
  formatStandardMarkdown,
  writeTextToClipboard,
} from "./export.js";

// Allow async DOM mutations to settle; 200ms gives async audits enough
// time to finish after synchronous mutations (typically 1–2 frames = 16ms).
const AUDIT_SETTLE_DELAY_MS = 200;
const COPY_FEEDBACK_MS = 1800;

export const auditMethods = {
  /**
   * Toggles an audit on/off and updates the menu item state.
   *
   * @param {string} auditKey
   */
  runAudit(auditKey) {
    const audit = audits.find((a) => a.key === auditKey);
    if (!audit) return;

    const isActive = this.activeAudits.has(auditKey);
    if (isActive) {
      try {
        audit.run(this, false);
        this.activeAudits.delete(auditKey);
        this.setAuditCounterBadge(auditKey, "", "success");
      } catch (err) {
        console.warn(
          `[MageForge] Audit "${auditKey}" failed on deactivate:`,
          err,
        );
        // Restore prior active state – do not deactivate if cleanup failed
      }
    } else {
      this.activeAudits.add(auditKey);
      try {
        audit.run(this, true);
      } catch (err) {
        console.warn(
          `[MageForge] Audit "${auditKey}" failed on activate:`,
          err,
        );
        this.activeAudits.delete(auditKey);
      }
    }
    this.setAuditActive(auditKey, this.activeAudits.has(auditKey));
  },

  /**
   * Activates all inactive audits or deactivates all if all are already active.
   */
  toggleAllAudits() {
    const allActive = this.activeAudits.size === audits.length;
    if (allActive) {
      this.deactivateAllAudits();
    } else {
      audits.forEach((audit) => {
        if (!this.activeAudits.has(audit.key)) {
          this.runAudit(audit.key);
        }
      });
    }
  },

  /**
   * Calculate a 0–100 score for the given audit list.
   * Reads from the in-memory _auditStatus map; unrun audits count as perfect (100).
   *
   * @param {import('./audits/index.js').AuditDefinition[]} auditList
   * @returns {number}
   */
  _calcScore(auditList) {
    let total = 0;
    let max = 0;
    auditList.forEach((audit) => {
      if (!this.menu?.querySelector(`[data-audit-key="${audit.key}"]`)) return;
      max += 100;
      const status = this._auditStatus.get(audit.key);
      if (!status || status === "success") {
        total += 100;
      } else if (status === "warning") {
        total += 50;
      }
      // error → 0 pts, nothing added
    });
    return max > 0 ? Math.round((total / max) * 100) : 100;
  },

  /**
   * Run every audit, wait for the DOM to settle, then compute and display
   * an overall health score (0–100) in the footer gauge.
   */
  async runAllAuditsForScore() {
    if (this._batchRunning) return;
    const btn = this.runAllButton;
    if (!btn) return;
    btn.disabled = true;
    btn.classList.add("mageforge-running");

    try {
      this._batchRunning = true;
      performanceCollector.paused = true;
      this.deactivateAllAudits();

      audits.forEach((audit) => {
        if (!this.activeAudits.has(audit.key)) {
          this.runAudit(audit.key);
        }
      });

      // Allow async DOM mutations to settle
      await new Promise((resolve) =>
        setTimeout(resolve, AUDIT_SETTLE_DELAY_MS),
      );

      this.updateHealthScore(this._calcScore(audits));

      // Update per-group scores on the dashboard
      const grouped = {};
      audits.forEach((a) => {
        if (a.group) (grouped[a.group] = grouped[a.group] ?? []).push(a);
      });
      Object.entries(grouped).forEach(([groupKey, groupAudits]) => {
        this.updateGroupScore(groupKey, this._calcScore(groupAudits));
      });

      this.updateHomeSummary();
    } finally {
      performanceCollector.paused = false;
      this._batchRunning = false;
      btn.disabled = false;
      btn.classList.remove("mageforge-running");
    }
  },

  /**
   * Run all audits for a specific group, wait for the DOM to settle, then
   * compute and display a score (0–100) in that panel's ring.
   */
  async runGroupAuditsForScore(groupKey) {
    if (this._batchRunning) return;
    const btn = this[`runGroupButton-${groupKey}`];
    if (!btn) return;
    btn.disabled = true;
    btn.classList.add("mageforge-running");

    try {
      this._batchRunning = true;
      performanceCollector.paused = true;
      const groupAudits = audits.filter((a) => a.group === groupKey);

      // Deactivate existing audits in this group
      groupAudits.forEach((audit) => {
        if (this.activeAudits.has(audit.key)) {
          this.activeAudits.delete(audit.key);
          audit.run(this, false);
        }
      });

      // Run all audits in the group
      groupAudits.forEach((audit) => {
        if (!this.activeAudits.has(audit.key)) {
          this.runAudit(audit.key);
        }
      });

      // Allow async DOM mutations to settle
      await new Promise((resolve) =>
        setTimeout(resolve, AUDIT_SETTLE_DELAY_MS),
      );

      this.updateGroupScore(groupKey, this._calcScore(groupAudits));
      this.updateHomeSummary();
    } finally {
      performanceCollector.paused = false;
      this._batchRunning = false;
      btn.disabled = false;
      btn.classList.remove("mageforge-running");
    }
  },

  /**
   * Reset all audits for a specific group (deactivate + hide score).
   */
  resetGroupAudits(groupKey) {
    const groupAudits = audits.filter((a) => a.group === groupKey);
    groupAudits.forEach((audit) => {
      if (this.activeAudits.has(audit.key)) {
        this.activeAudits.delete(audit.key);
        audit.run(this, false);
        this.setAuditCounterBadge(audit.key, "", "success");
        this.setAuditActive(audit.key, false);
      }
    });

    // Reset score ring
    this.updateGroupScore(groupKey, null);
  },

  /**
   * Deactivates all currently active audits (called when closing the toolbar).
   */
  deactivateAllAudits() {
    const keys = [...this.activeAudits];
    keys.forEach((key) => {
      this.activeAudits.delete(key);
      const audit = audits.find((a) => a.key === key);
      if (audit) audit.run(this, false);
      this.setAuditCounterBadge(key, "", "success");
      this.setAuditActive(key, false);
    });

    this.updateToggleAllButton();
  },

  /**
   * Returns all registered audits (used by UI to build menu items)
   *
   * @returns {import('./audits/index.js').AuditDefinition[]}
   */
  getAudits() {
    return audits;
  },

  /**
   * Returns all registered audit groups.
   *
   * @returns {import('./audits/index.js').AuditGroup[]}
   */
  getAuditGroups() {
    return auditGroups;
  },

  /**
   * Collect the current audit state into a plain data structure shared by
   * all export formatters.
   *
   * @returns {object}
   */
  _collectExportData() {
    return collectExportData(this, audits);
  },

  /**
   * Announce an export/clipboard outcome via the persistent footer live region.
   *
   * @param {string} message
   */
  _announceExportStatus(message) {
    const statusEl = this._exportStatusEl;
    if (!statusEl) return;
    if (this._announceRafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this._announceRafId);
      this._announceRafId = null;
    }
    statusEl.textContent = "";
    if (!message) return;

    const commit = () => {
      this._announceRafId = null;
      if (statusEl.isConnected) statusEl.textContent = message;
    };
    if (typeof requestAnimationFrame === "function") {
      this._announceRafId = requestAnimationFrame(commit);
    } else {
      commit();
    }
  },

  /**
   * Copy an AI-optimised Markdown report (issues + Magento block/template
   * paths) to the clipboard and show inline + screen-reader confirmation.
   *
   * @param {HTMLButtonElement} [btn]
   * @returns {Promise<boolean>}
   */
  async copyFindingsToClipboard(btn) {
    const content = this._exportAsAiMd(this._collectExportData());
    const ok = await writeTextToClipboard(content);

    this._announceExportStatus(
      ok
        ? "Copied AI-optimised audit report to clipboard."
        : "Failed to copy audit report to clipboard.",
    );

    const targetBtn =
      btn ??
      this._exportBtnRow?.querySelector('[data-export-action="copy"]') ??
      null;
    if (!targetBtn) return ok;

    if (this._copyFeedbackTimer) clearTimeout(this._copyFeedbackTimer);
    targetBtn.classList.remove(
      "mageforge-segmented-btn--copied",
      "mageforge-segmented-btn--error",
    );

    if (ok) {
      targetBtn.classList.add("mageforge-segmented-btn--copied");
      targetBtn.setAttribute(
        "aria-label",
        "Copied AI-optimised Markdown report to clipboard",
      );
      targetBtn.innerHTML = `${ICON_CHECK}<span>Copied!</span>`;
    } else {
      targetBtn.classList.add("mageforge-segmented-btn--error");
      targetBtn.setAttribute(
        "aria-label",
        "Failed to copy AI-optimised Markdown report to clipboard",
      );
      targetBtn.innerHTML = `${ICON_COPY}<span>Failed</span>`;
    }

    this._copyFeedbackTimer = setTimeout(() => {
      this._copyFeedbackTimer = null;
      if (this._exportStatusEl?.isConnected) {
        this._exportStatusEl.textContent = "";
      }
      if (!targetBtn.isConnected) return;
      targetBtn.classList.remove(
        "mageforge-segmented-btn--copied",
        "mageforge-segmented-btn--error",
      );
      targetBtn.setAttribute(
        "aria-label",
        "Copy AI-optimised Markdown report to clipboard",
      );
      targetBtn.innerHTML = `${ICON_COPY}<span>Copy</span>`;
    }, COPY_FEEDBACK_MS);

    return ok;
  },

  /**
   * Export all active audit findings in the given format as a downloaded file.
   *
   * @param {'json'|'md'|'txt'} [format='json']
   */
  exportFindings(format = "json") {
    const data = this._collectExportData();
    const ts = Date.now();

    if (format === "md") {
      downloadTextFile(
        this._exportAsMd(data),
        "text/markdown",
        `mageforge-audit-${ts}.md`,
      );
      return;
    }

    if (format === "txt") {
      downloadTextFile(
        this._exportAsTxt(data),
        "text/plain",
        `mageforge-audit-${ts}.txt`,
      );
      return;
    }

    downloadTextFile(
      JSON.stringify(data, null, 2),
      "application/json",
      `mageforge-audit-${ts}.json`,
    );
  },

  /**
   * Format audit data as AI-optimised Markdown.
   *
   * @param {object} data
   * @returns {string}
   */
  _exportAsAiMd(data) {
    return formatAiMarkdown(data);
  },

  /**
   * Format audit data as Markdown.
   *
   * @param {object} data
   * @returns {string}
   */
  _exportAsMd(data) {
    return formatStandardMarkdown(data);
  },

  /**
   * Format audit data as plain text.
   *
   * @param {object} data
   * @returns {string}
   */
  _exportAsTxt(data) {
    return formatPlainText(data);
  },

  /**
   * Update the description text of an audit menu item.
   * Useful for audits that want to surface detail (e.g. which IDs are duplicated).
   *
   * @param {string} key
   * @param {string} text
   */
  setAuditDescription(key, text) {
    if (!this.menu) return;
    const item = this.menu.querySelector(`[data-audit-key="${key}"]`);
    if (!item) return;
    const desc = item.querySelector(".mageforge-toolbar-menu-desc");
    if (!desc) return;
    const originalText = desc.dataset.originalText ?? desc.textContent;
    if (!desc.dataset.originalText) desc.dataset.originalText = originalText;
    const isChanged = text !== originalText;
    desc.textContent = text;
    desc.classList.toggle("mageforge-active", isChanged);
  },

  /**
   * Set the inline counter badge of an audit menu item.
   *
   * @param {string} key
   * @param {string} message
   * @param {'success'|'error'} type
   */
  setAuditCounterBadge(key, message, type = "success") {
    // Keep in-memory status in sync; delete key when badge is cleared (unrun state)
    if (message.trim()) {
      this._auditStatus.set(key, type);
    } else {
      this._auditStatus.delete(key);
    }
    if (!this.menu) return;
    const item = this.menu.querySelector(`[data-audit-key="${key}"]`);
    if (!item) return;
    const status = item.querySelector(".mageforge-toolbar-menu-status");
    if (!status) return;
    status.textContent = message;
    status.className = `mageforge-toolbar-menu-status mageforge-toolbar-menu-status--${type}`;
    // Reflect error/warning/success on the active item background
    item.classList.toggle("mageforge-active--error", type === "error");
    item.classList.toggle("mageforge-active--warning", type === "warning");
  },
};
