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

function readStatusBadgeCounts(item) {
  const status = item.querySelector(".mageforge-toolbar-menu-status");
  const count = parseInt(status?.textContent || "0", 10) || 0;
  if (!count || !status) return { errors: 0, warnings: 0 };
  if (status.classList.contains("mageforge-toolbar-menu-status--error")) {
    return { errors: count, warnings: 0 };
  }
  if (status.classList.contains("mageforge-toolbar-menu-status--warning")) {
    return { errors: 0, warnings: count };
  }
  return { errors: 0, warnings: 0 };
}

function resolveBadgeIssueCounts(item, findings) {
  const errors = parseInt(item.dataset.findingErrors || "0", 10);
  const warnings = parseInt(item.dataset.findingWarnings || "0", 10);
  if (errors || warnings) return { errors, warnings };
  if (findings.length > 0) return countFindingSeverities(findings);
  return readStatusBadgeCounts(item);
}

function collectAuditItemData(audit, item) {
  const domRows = Array.from(item.querySelectorAll(".mageforge-audit-finding"));
  const findings =
    domRows.length > 0
      ? domRows.map(buildFindingEntryFromRow)
      : collectJsonLdFindings(item);

  const { errors, warnings } = resolveBadgeIssueCounts(item, findings);
  const descEl = item.querySelector(".mageforge-toolbar-menu-desc");
  const detail = descEl?.classList.contains("mageforge-active")
    ? descEl.textContent?.trim() || ""
    : "";

  return {
    key: audit.key,
    label: audit.label,
    group: audit.group ?? null,
    description: decodeHtmlEntities(audit.description || ""),
    ...(detail ? { detail } : {}),
    errors,
    warnings,
    badge:
      item
        .querySelector(".mageforge-toolbar-menu-status")
        ?.textContent?.trim() ?? "",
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
    if (item) auditEntries.push(collectAuditItemData(audit, item));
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

function appendAiAuditFindings(lines, findings) {
  if (!findings.length) return;

  const hasTemplateAttribution = findings.some((f) =>
    Boolean(f.template || f.cmsBlockId),
  );
  if (!hasTemplateAttribution) {
    appendFindingGroupLines(lines, findings, "");
    return;
  }

  const byTemplate = new Map();
  findings.forEach((f) => {
    const groupKey =
      f.template || (f.cmsBlockId ? `cms:${f.cmsBlockId}` : "__unattributed__");
    const bucket = byTemplate.get(groupKey) ?? [];
    bucket.push(f);
    byTemplate.set(groupKey, bucket);
  });

  byTemplate.forEach((groupFindings) => {
    lines.push(formatTemplateGroupHeader(groupFindings[0]));
    appendFindingGroupLines(lines, groupFindings, "  ");
  });
}

function formatIssueCountSummary(errors, warnings) {
  const parts = [];
  if (errors > 0) parts.push(`${errors} error${errors !== 1 ? "s" : ""}`);
  if (warnings > 0) {
    parts.push(`${warnings} warning${warnings !== 1 ? "s" : ""}`);
  }
  return parts.join(", ");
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
  const tag = audit.errors > 0 ? "ERROR" : "WARN";
  const groupPart = audit.group ? ` (\`${audit.group}\`)` : "";
  const counts = formatIssueCountSummary(audit.errors, audit.warnings);
  lines.push("", `### [${tag}] ${audit.label}${groupPart} — ${counts}`);

  if (audit.detail) {
    lines.push(`- **Details:** ${wrapBareHtmlTags(audit.detail)}`);
  } else if (audit.description) {
    lines.push(`_${wrapBareHtmlTags(audit.description)}_`);
  }

  appendAiAuditFindings(lines, audit.findings);
}

/**
 * Format audit data as an AI-optimised Markdown prompt context:
 * - Includes storefront context (URL, Magento page type, active theme, score)
 * - Focuses only on failing/warning audits to keep token usage lean
 * - Groups findings by Magento `.phtml` template + block metadata when available
 * - Deduplicates repeated selectors with occurrence counts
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

  const failing = data.audits
    .filter((a) => a.errors > 0 || a.warnings > 0)
    .sort((a, b) => b.errors - a.errors || b.warnings - a.warnings);

  if (!failing.length) {
    lines.push(
      `- **Summary:** All ${data.audits.length} active audit(s) passed with 0 errors and 0 warnings.`,
    );
    return lines.join("\n");
  }

  const passedCount = data.audits.length - failing.length;
  const totalErrors = failing.reduce((s, a) => s + a.errors, 0);
  const totalWarnings = failing.reduce((s, a) => s + a.warnings, 0);
  const passedNote = passedCount > 0 ? ` (${passedCount} passed omitted)` : "";
  lines.push(
    `- **Summary:** ${totalErrors} error(s), ${totalWarnings} warning(s) across ${failing.length} audit(s)${passedNote}`,
    "",
    "## Issues Found",
  );

  failing.forEach((audit) => appendAiAuditSection(lines, audit));
  return lines.join("\n");
}

function appendStandardMdAuditSection(lines, audit) {
  const { label, group, errors, warnings, badge, detail, findings } = audit;
  const icon = errors > 0 ? "❌" : warnings > 0 ? "⚠️" : "✅";
  const groupNote = group ? ` \`${group}\`` : "";
  lines.push("", `### ${icon} ${label}${groupNote}`, "");

  if (findings.length > 0) {
    lines.push("| Selector | Severity | Template |");
    lines.push("|----------|----------|----------|");
    findings.forEach(({ selector, severity, template }) => {
      const tplCell = template ? `\`${escapeMdCode(template)}\`` : "—";
      lines.push(
        `| \`${escapeMdCode(selector)}\` | ${severity} | ${tplCell} |`,
      );
    });
    return;
  }

  const summary = detail || (badge ? `badge: ${badge}` : "passed");
  lines.push(`_Page-level check — ${summary}_`);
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
    lines.push("| Audit | Group | Errors | Warnings |");
    lines.push("|-------|-------|-------:|---------:|");
    data.audits.forEach(({ label, group, errors, warnings }) => {
      lines.push(`| ${label} | ${group ?? "—"} | ${errors} | ${warnings} |`);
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
  return audit.badge || "passed";
}

function appendPlainTextGroup(lines, groupKey, groupAudits) {
  lines.push(groupKey.toUpperCase(), "-".repeat(30));
  groupAudits.forEach((audit) => {
    const status =
      audit.errors > 0 ? "[ERROR]" : audit.warnings > 0 ? "[WARN] " : "[OK]   ";
    lines.push(`  ${status} ${audit.label}: ${formatTxtAuditDetail(audit)}`);

    audit.findings.forEach(({ selector, severity, template }, i) => {
      const branch = i === audit.findings.length - 1 ? "└─" : "├─";
      const tag = severity === "warning" ? "[warn]" : "[err] ";
      const tplSuffix = template ? ` (${template})` : "";
      lines.push(`           ${branch} ${tag} ${selector}${tplSuffix}`);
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
