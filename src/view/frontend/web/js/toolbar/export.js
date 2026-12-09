/**
 * MageForge Toolbar – Audit Report Collectors, Formatters & Clipboard Export
 */

import { detectMagentoPageType } from "./ui/constants.js";
import { findingMetaMap } from "./ui/items.js";

const MAX_DISTINCT_FINDINGS_PER_GROUP = 20;

/**
 * Make text safe for an inline code span inside Markdown.
 *
 * @param {string} value
 * @returns {string}
 */
export function escapeMdCode(value) {
  return String(value ?? "")
    .replace(/`/g, "'")
    .split("|")
    .join("\\|")
    .replace(/\s+/g, " ")
    .trim();
}

const HTML_ENTITIES = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&amp;": "&",
};

function decodeHtmlEntities(text) {
  return String(text ?? "").replace(
    /&(lt|gt|quot|amp);/g,
    (entity) => HTML_ENTITIES[entity] ?? entity,
  );
}

function wrapBareHtmlTags(text) {
  return String(text ?? "").replace(
    /`[^`]*`|(<\/?[a-zA-Z][^>\n]*>)/g,
    (match, tag) => (tag ? `\`${tag}\`` : match),
  );
}

function resolveRowSelectorAndSeverity(row, cached) {
  if (cached) {
    return { selector: cached.selector, severity: cached.severity };
  }
  const selectorEl = row.querySelector(".mageforge-finding-selector");
  const selector = selectorEl ? selectorEl.textContent.trim() : "";
  const isWarn = row.classList.contains("mageforge-audit-finding--warning");
  return { selector, severity: isWarn ? "warning" : "error" };
}

function resolveRowHint(row, cached, selector) {
  if (cached?.hint) return cached.hint;
  const selectorEl = row.querySelector(".mageforge-finding-selector");
  const titleHint = selectorEl?.getAttribute("title")?.trim() || "";
  return titleHint !== selector ? titleHint : "";
}

function assignBlockMetaFields(entry, bm) {
  if (!bm) return;
  const fields = [
    ["template", bm.template],
    ["block", bm.alias],
    ["module", bm.module],
    ["cmsBlockId", bm.cmsBlockId],
  ];
  fields.forEach(([key, val]) => {
    if (val) entry[key] = val;
  });
  if (bm.override) entry.override = true;
}

function buildFindingEntryFromRow(row) {
  const cached = findingMetaMap.get(row);
  const entry = resolveRowSelectorAndSeverity(row, cached);
  const rawHint = resolveRowHint(row, cached, entry.selector);
  if (
    rawHint &&
    rawHint !== entry.selector &&
    `#${rawHint}` !== entry.selector
  ) {
    entry.hint = rawHint;
  }
  assignBlockMetaFields(entry, cached?.blockMeta);
  return entry;
}

function collectJsonLdFindings(item) {
  const findings = [];
  item.querySelectorAll(".mageforge-jsonld-block").forEach((blockEl) => {
    const typeLabel =
      blockEl
        .querySelector(".mageforge-jsonld-block-title")
        ?.textContent?.trim() || "JSON-LD";

    const parseErr = blockEl
      .querySelector(".mageforge-jsonld-parse-error")
      ?.textContent?.trim();
    if (parseErr) {
      findings.push({ selector: typeLabel, severity: "error", hint: parseErr });
    }

    blockEl.querySelectorAll(".mageforge-jsonld-issue").forEach((issueEl) => {
      const isWarn = issueEl.classList.contains(
        "mageforge-jsonld-issue--warning",
      );
      findings.push({
        selector: typeLabel,
        severity: isWarn ? "warning" : "error",
        hint: issueEl.textContent?.trim() || "",
      });
    });
  });
  return findings;
}

function countFindingSeverities(findings) {
  let errors = 0;
  let warnings = 0;
  findings.forEach((f) => {
    if (f.severity === "warning") warnings++;
    else errors++;
  });
  return { errors, warnings };
}

function isUnavailableBadge(item, badge) {
  return (
    item.dataset?.auditUnavailable === "1" || badge.toUpperCase() === "N/A"
  );
}

function readStatusBadgeCounts(statusEl, badge) {
  const count = /^\d+$/.test(badge) ? parseInt(badge, 10) : 0;
  if (!count || !statusEl) return { errors: 0, warnings: 0 };
  if (statusEl.classList.contains("mageforge-toolbar-menu-status--error")) {
    return { errors: count, warnings: 0 };
  }
  if (statusEl.classList.contains("mageforge-toolbar-menu-status--warning")) {
    return { errors: 0, warnings: count };
  }
  return { errors: 0, warnings: 0 };
}

function resolveBadgeIssueCounts(item, statusEl, badge, findings) {
  if (isUnavailableBadge(item, badge)) {
    return { errors: 0, warnings: 0 };
  }

  const errors = parseInt(item.dataset.findingErrors || "0", 10);
  const warnings = parseInt(item.dataset.findingWarnings || "0", 10);
  if (errors || warnings || item.dataset.explicitCounts === "1") {
    return { errors, warnings };
  }
  if (findings.length > 0) return countFindingSeverities(findings);
  return readStatusBadgeCounts(statusEl, badge);
}

function resolveDomBadgeStatus(statusEl) {
  if (!statusEl) return "success";
  if (statusEl.classList.contains("mageforge-toolbar-menu-status--error")) {
    return "error";
  }
  if (statusEl.classList.contains("mageforge-toolbar-menu-status--warning")) {
    return "warning";
  }
  return "success";
}

function resolveAuditItemStatus(
  context,
  auditKey,
  item,
  statusEl,
  badge,
  errors,
  warnings,
) {
  if (isUnavailableBadge(item, badge)) return "unavailable";
  if (errors > 0) return "error";
  if (warnings > 0) return "warning";
  const mapped = context?._auditStatus?.get?.(auditKey);
  if (mapped === "error" || mapped === "warning" || mapped === "success") {
    return mapped;
  }
  return resolveDomBadgeStatus(statusEl);
}

function resolveAuditItemDetail(item) {
  const descEl = item.querySelector(".mageforge-toolbar-menu-desc");
  if (descEl?.classList.contains("mageforge-active")) {
    return descEl.textContent?.trim() || "";
  }
  const emptyJsonLd = item.querySelector(".mageforge-jsonld-empty");
  return emptyJsonLd ? emptyJsonLd.textContent.trim() : "";
}

function collectAuditItemData(context, audit, item) {
  const domRows = Array.from(item.querySelectorAll(".mageforge-audit-finding"));
  const findings =
    domRows.length > 0
      ? domRows.map(buildFindingEntryFromRow)
      : collectJsonLdFindings(item);

  const statusEl = item.querySelector(".mageforge-toolbar-menu-status");
  const badge = statusEl?.textContent?.trim() ?? "";
  const { errors, warnings } = resolveBadgeIssueCounts(
    item,
    statusEl,
    badge,
    findings,
  );
  const status = resolveAuditItemStatus(
    context,
    audit.key,
    item,
    statusEl,
    badge,
    errors,
    warnings,
  );
  const detail = resolveAuditItemDetail(item);

  return {
    key: audit.key,
    label: audit.label,
    group: audit.group ?? null,
    status,
    description: decodeHtmlEntities(audit.description || ""),
    ...(detail ? { detail } : {}),
    errors,
    warnings,
    badge,
    findings,
  };
}

/**
 * Collect the current active audit state into a plain data structure shared by
 * all export formatters.
 *
 * @param {object} context
 * @param {Array<object>} audits
 * @returns {object}
 */
export function collectExportData(context, audits) {
  const activeAuditDefs = audits.filter((a) => context.activeAudits.has(a.key));
  const theme =
    document
      .querySelector(".mageforge-inspector")
      ?.getAttribute("data-active-theme") || null;

  const auditEntries = [];
  activeAuditDefs.forEach((audit) => {
    const item = context.menu?.querySelector(`[data-audit-key="${audit.key}"]`);
    if (item) auditEntries.push(collectAuditItemData(context, audit, item));
  });

  return {
    timestamp: new Date().toISOString(),
    url: location.href,
    pageType: detectMagentoPageType(),
    theme,
    score:
      activeAuditDefs.length > 0 ? context._calcScore(activeAuditDefs) : null,
    audits: auditEntries,
  };
}

function deduplicateFindings(findings) {
  const map = new Map();
  findings.forEach((f) => {
    const key = `${f.severity}\0${f.selector}\0${f.hint || ""}`;
    const existing = map.get(key);
    if (existing) {
      existing.count++;
    } else {
      map.set(key, { ...f, count: 1 });
    }
  });
  return Array.from(map.values());
}

function formatFindingBullet(finding, indent = "") {
  const sev = finding.severity === "warning" ? "warn" : "error";
  const selectorCode = `\`${escapeMdCode(finding.selector || "(element)")}\``;
  const hintPart = finding.hint ? ` — \`${escapeMdCode(finding.hint)}\`` : "";
  const countPart = finding.count > 1 ? ` (×${finding.count})` : "";
  return `${indent}- [${sev}] ${selectorCode}${hintPart}${countPart}`;
}

function formatTemplateGroupHeader(sample) {
  if (!sample.template && sample.cmsBlockId) {
    return `- **CMS Block:** \`${escapeMdCode(sample.cmsBlockId)}\``;
  }
  if (!sample.template) {
    return "- **Location:** _(outside Magento block hints / `<head>`)_";
  }

  const meta = [];
  if (sample.block) meta.push(`block: \`${escapeMdCode(sample.block)}\``);
  if (sample.module) meta.push(`module: \`${escapeMdCode(sample.module)}\``);
  if (sample.cmsBlockId) {
    meta.push(`cmsBlockId: \`${escapeMdCode(sample.cmsBlockId)}\``);
  }
  if (sample.override) meta.push("theme override");
  const suffix = meta.length > 0 ? ` (${meta.join(", ")})` : "";
  return `- **Template:** \`${escapeMdCode(sample.template)}\`${suffix}`;
}

function appendFindingGroupLines(lines, findings, indent = "") {
  const deduped = deduplicateFindings(findings);
  const visible = deduped.slice(0, MAX_DISTINCT_FINDINGS_PER_GROUP);
  visible.forEach((f) => lines.push(formatFindingBullet(f, indent)));

  const omitted = deduped.length - visible.length;
  if (omitted > 0) {
    lines.push(`${indent}- _...and ${omitted} more distinct finding(s)_`);
  }
}

function buildFindingGroupKey(finding) {
  if (!finding.template && !finding.cmsBlockId) return "__unattributed__";
  return [
    finding.template || "",
    finding.block || "",
    finding.module || "",
    finding.cmsBlockId || "",
    finding.override ? "1" : "0",
  ].join("\0");
}

function appendAiAuditFindings(lines, findings) {
  if (!findings.length) return;

  const hasTemplateAttribution = findings.some((f) =>
    Boolean(f.template || f.cmsBlockId),
  );
  if (!hasTemplateAttribution) {
    appendFindingGroupLines(lines, findings, "");
    return;
  }

  const byBlockGroup = new Map();
  findings.forEach((f) => {
    const groupKey = buildFindingGroupKey(f);
    const bucket = byBlockGroup.get(groupKey) ?? [];
    bucket.push(f);
    byBlockGroup.set(groupKey, bucket);
  });

  byBlockGroup.forEach((groupFindings) => {
    lines.push(formatTemplateGroupHeader(groupFindings[0]));
    appendFindingGroupLines(lines, groupFindings, "  ");
  });
}

function isAuditUnavailable(audit) {
  return audit.status === "unavailable";
}

function isAuditError(audit) {
  return (
    !isAuditUnavailable(audit) && (audit.errors > 0 || audit.status === "error")
  );
}

function isAuditFailing(audit) {
  if (isAuditUnavailable(audit)) return false;
  return (
    isAuditError(audit) || audit.warnings > 0 || audit.status === "warning"
  );
}

function compareFailingAudits(a, b) {
  const errRankDiff = Number(isAuditError(b)) - Number(isAuditError(a));
  if (errRankDiff !== 0) return errRankDiff;
  return b.errors - a.errors || b.warnings - a.warnings;
}

function formatIssueCountSummary(audit) {
  const parts = [];
  if (audit.errors > 0) {
    parts.push(`${audit.errors} error${audit.errors !== 1 ? "s" : ""}`);
  }
  if (audit.warnings > 0) {
    parts.push(`${audit.warnings} warning${audit.warnings !== 1 ? "s" : ""}`);
  }
  if (parts.length > 0) return parts.join(", ");

  const level = isAuditError(audit) ? "error" : "warning";
  return audit.badge ? `${level} (badge: ${audit.badge})` : level;
}

function appendAiReportHeader(lines, data) {
  lines.push(`- **URL:** ${data.url}`);
  if (data.pageType) lines.push(`- **Page Type:** ${data.pageType}`);
  if (data.theme) lines.push(`- **Magento Theme:** \`${data.theme}\``);
  if (data.score !== null && data.score !== undefined) {
    lines.push(`- **Health Score:** ${data.score}/100`);
  }
}

function appendAiAuditSection(lines, audit) {
  const tag = isAuditError(audit) ? "ERROR" : "WARN";
  const groupPart = audit.group ? ` (\`${audit.group}\`)` : "";
  const counts = formatIssueCountSummary(audit);
  lines.push("", `### [${tag}] ${audit.label}${groupPart} — ${counts}`);

  if (audit.detail) {
    lines.push(`- **Details:** ${wrapBareHtmlTags(audit.detail)}`);
  } else if (audit.description) {
    lines.push(`_${wrapBareHtmlTags(audit.description)}_`);
  }

  appendAiAuditFindings(lines, audit.findings);
}

function appendAiUnavailableSection(lines, unavailable) {
  if (!unavailable.length) return;
  lines.push("", "## Unavailable Checks", "");
  unavailable.forEach((audit) => {
    const groupPart = audit.group ? ` (\`${audit.group}\`)` : "";
    const reason =
      wrapBareHtmlTags(audit.detail) || "Not supported in current browser.";
    lines.push(`- **${audit.label}**${groupPart} — ${reason}`);
  });
}

function formatAiSummaryLine(totalCount, failing, unavailable) {
  const passedCount = totalCount - failing.length - unavailable.length;
  if (!failing.length && !unavailable.length) {
    return `- **Summary:** All ${totalCount} active audit(s) passed with 0 errors and 0 warnings.`;
  }
  if (!failing.length) {
    return `- **Summary:** ${passedCount} audit(s) passed with 0 errors and 0 warnings (${unavailable.length} unavailable in current browser)`;
  }

  const totalErrors = failing.reduce((s, a) => s + a.errors, 0);
  const totalWarnings = failing.reduce((s, a) => s + a.warnings, 0);
  const notes = [];
  if (unavailable.length > 0) notes.push(`${unavailable.length} unavailable`);
  if (passedCount > 0) notes.push(`${passedCount} passed omitted`);
  const suffix = notes.length > 0 ? ` (${notes.join(", ")})` : "";
  return `- **Summary:** ${totalErrors} error(s), ${totalWarnings} warning(s) across ${failing.length} failing audit(s)${suffix}`;
}

/**
 * Format audit data as an AI-optimised Markdown prompt context:
 * - Includes storefront context (URL, Magento page type, active theme, score)
 * - Emits failing/warning checks and reports unavailable checks separately
 * - Omits only genuinely passed checks to keep token usage lean
 * - Groups findings by Magento `.phtml` template + block metadata when available
 *
 * @param {object} data
 * @returns {string}
 */
export function formatAiMarkdown(data) {
  const lines = ["# MageForge Storefront Audit Report", ""];
  appendAiReportHeader(lines, data);

  if (!data.audits.length) {
    lines.push("", "_No active audits._");
    return lines.join("\n");
  }

  const failing = data.audits.filter(isAuditFailing).sort(compareFailingAudits);
  const unavailable = data.audits.filter(isAuditUnavailable);
  lines.push(formatAiSummaryLine(data.audits.length, failing, unavailable));

  if (failing.length > 0) {
    lines.push("", "## Issues Found");
    failing.forEach((audit) => appendAiAuditSection(lines, audit));
  }

  appendAiUnavailableSection(lines, unavailable);
  return lines.join("\n");
}

function resolveAuditIcon(audit) {
  if (isAuditUnavailable(audit)) return "⚪";
  if (isAuditError(audit)) return "❌";
  if (isAuditFailing(audit)) return "⚠️";
  return "✅";
}

function resolveAuditStatusLabel(audit) {
  if (isAuditUnavailable(audit)) return "unavailable";
  if (isAuditError(audit)) return "error";
  if (isAuditFailing(audit)) return "warning";
  return "passed";
}

function formatMdPageCheckSummary(audit) {
  if (audit.detail) return audit.detail;
  if (isAuditUnavailable(audit)) return "unavailable in current browser";
  if (isAuditFailing(audit)) {
    const level = isAuditError(audit) ? "error" : "warning";
    return audit.badge ? `${level} (badge: ${audit.badge})` : level;
  }
  return audit.badge ? `badge: ${audit.badge}` : "passed";
}

function appendStandardMdAuditSection(lines, audit) {
  const { label, group, findings } = audit;
  const icon = resolveAuditIcon(audit);
  const groupNote = group ? ` \`${group}\`` : "";
  lines.push("", `### ${icon} ${label}${groupNote}`, "");

  if (findings.length > 0) {
    lines.push("| Selector | Severity | Details | Template |");
    lines.push("|----------|----------|---------|----------|");
    findings.forEach(({ selector, severity, hint, template }) => {
      const hintCell = hint ? `\`${escapeMdCode(hint)}\`` : "—";
      const tplCell = template ? `\`${escapeMdCode(template)}\`` : "—";
      lines.push(
        `| \`${escapeMdCode(selector)}\` | ${severity} | ${hintCell} | ${tplCell} |`,
      );
    });
    return;
  }

  lines.push(`_Page-level check — ${formatMdPageCheckSummary(audit)}_`);
}

/**
 * Format audit data as full Markdown report (for `.md` file download).
 *
 * @param {object} data
 * @returns {string}
 */
export function formatStandardMarkdown(data) {
  const lines = [
    "# MageForge Audit Report",
    "",
    `**Date:** ${data.timestamp}`,
    `**URL:** ${data.url}`,
  ];
  if (data.theme) lines.push(`**Theme:** \`${data.theme}\``);
  lines.push("", "## Summary", "");

  if (!data.audits.length) {
    lines.push("_No active audits._");
  } else {
    lines.push("| Audit | Group | Status | Errors | Warnings |");
    lines.push("|-------|-------|--------|-------:|---------:|");
    data.audits.forEach((audit) => {
      const statusLabel = resolveAuditStatusLabel(audit);
      lines.push(
        `| ${audit.label} | ${audit.group ?? "—"} | ${statusLabel} | ${audit.errors} | ${audit.warnings} |`,
      );
    });

    const totalErrors = data.audits.reduce((s, a) => s + a.errors, 0);
    const totalWarnings = data.audits.reduce((s, a) => s + a.warnings, 0);
    lines.push(
      "",
      `**Total errors:** ${totalErrors} · **Total warnings:** ${totalWarnings}`,
      "",
      "## Details",
    );

    data.audits.forEach((audit) => appendStandardMdAuditSection(lines, audit));
  }

  lines.push(
    "",
    "---",
    "",
    "_Generated by [MageForge](https://github.com/OpenForgeProject/mageforge)_",
  );
  return lines.join("\n");
}

function formatTxtAuditDetail(audit) {
  if (audit.errors > 0) return `${audit.errors} error(s)`;
  if (audit.warnings > 0) return `${audit.warnings} warning(s)`;
  if (audit.detail) return audit.detail;
  if (isAuditUnavailable(audit)) return "unavailable";
  if (isAuditFailing(audit)) {
    const level = isAuditError(audit) ? "error" : "warning";
    return audit.badge ? `${level} (badge: ${audit.badge})` : level;
  }
  return audit.badge || "passed";
}

function resolveTxtStatusTag(audit) {
  if (isAuditUnavailable(audit)) return "[N/A]  ";
  if (isAuditError(audit)) return "[ERROR]";
  if (isAuditFailing(audit)) return "[WARN] ";
  return "[OK]   ";
}

function appendPlainTextGroup(lines, groupKey, groupAudits) {
  lines.push(groupKey.toUpperCase(), "-".repeat(30));
  groupAudits.forEach((audit) => {
    const status = resolveTxtStatusTag(audit);
    lines.push(`  ${status} ${audit.label}: ${formatTxtAuditDetail(audit)}`);

    audit.findings.forEach(({ selector, severity, hint, template }, i) => {
      const branch = i === audit.findings.length - 1 ? "└─" : "├─";
      const tag = severity === "warning" ? "[warn]" : "[err] ";
      const hintSuffix = hint ? ` — ${hint}` : "";
      const tplSuffix = template ? ` (${template})` : "";
      lines.push(
        `           ${branch} ${tag} ${selector}${hintSuffix}${tplSuffix}`,
      );
    });
  });
  lines.push("");
}

/**
 * Format audit data as plain text (for `.txt` file download).
 *
 * @param {object} data
 * @returns {string}
 */
export function formatPlainText(data) {
  const sep = "=".repeat(50);
  const lines = [
    "MageForge Audit Report",
    sep,
    `Date : ${data.timestamp}`,
    `URL  : ${data.url}`,
  ];
  if (data.theme) lines.push(`Theme: ${data.theme}`);
  lines.push(sep, "");

  if (!data.audits.length) {
    lines.push("No active audits.");
  } else {
    const groups = {};
    data.audits.forEach((audit) => {
      const g = audit.group ?? "other";
      (groups[g] = groups[g] ?? []).push(audit);
    });

    Object.entries(groups).forEach(([groupKey, groupAudits]) => {
      appendPlainTextGroup(lines, groupKey, groupAudits);
    });

    const totalErrors = data.audits.reduce((s, a) => s + a.errors, 0);
    const totalWarnings = data.audits.reduce((s, a) => s + a.warnings, 0);
    lines.push(
      sep,
      `Total: ${totalErrors} error(s), ${totalWarnings} warning(s)`,
    );
  }

  lines.push(
    "",
    "Generated by MageForge (https://github.com/OpenForgeProject/mageforge)",
  );
  return lines.join("\n");
}

function fallbackCopyViaTextarea(text) {
  const prevFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);

  try {
    textarea.select();
    return document.execCommand("copy");
  } catch (_) {
    return false;
  } finally {
    document.body.removeChild(textarea);
    prevFocus?.focus?.();
  }
}

/**
 * Copy text to the system clipboard with a fallback for non-HTTPS local hosts.
 *
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export async function writeTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      return fallbackCopyViaTextarea(text);
    }
  }
  return fallbackCopyViaTextarea(text);
}

/**
 * Trigger a browser download for a generated report string.
 *
 * @param {string} content
 * @param {string} mimeType
 * @param {string} filename
 */
export function downloadTextFile(content, mimeType, filename) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
