/**
 * MageForge Toolbar – Audit factory
 *
 * Reduces boilerplate in audit files. Each audit provides:
 *   - key, icon, label, description (metadata)
 *   - detect(context) → Element[] | { errors: Element[], warnings: Element[] }
 *
 * The factory handles the common activate/deactivate cycle:
 *   clearHighlight → detect → applyHighlight
 *
 * Optional onComplete callback for post-processing (e.g. dynamic descriptions):
 *   onComplete(context, elements)
 */

import { applyHighlight, clearHighlight } from "./highlight.js";

/**
 * @param {{ key: string, icon: string, label: string, description: string }} meta
 * @param {(context: object) => Element[] | { errors: Element[], warnings: Element[] }} detect - Returns elements to highlight
 * @param {(context: object, elements: Element[] | { errors: Element[], warnings: Element[] }) => void} [onComplete] - Optional post-processing callback
 * @returns {{ key: string, icon: string, label: string, description: string, run: (context: object, active: boolean) => void }}
 */
function isMageForgeInternalElement(el) {
  return Boolean(
    el?.closest?.(
      ".mageforge-toolbar, .mageforge-inspector, .mageforge-inspector-hover-hud, .mageforge-tab-order-overlay",
    ),
  );
}

function isSplitAuditResult(val) {
  return Boolean(
    val && typeof val === "object" && "errors" in val && "warnings" in val,
  );
}

function sanitizeAuditResult(rawResult) {
  if (Array.isArray(rawResult)) {
    return rawResult.filter((el) => !isMageForgeInternalElement(el));
  }
  if (isSplitAuditResult(rawResult)) {
    return {
      errors: rawResult.errors.filter((el) => !isMageForgeInternalElement(el)),
      warnings: rawResult.warnings.filter(
        (el) => !isMageForgeInternalElement(el),
      ),
    };
  }
  return rawResult;
}

function deactivateCreatedAudit(key, description, context) {
  clearHighlight(key);
  context?.setAuditDescription?.(key, description);
  context?.setAuditFindings?.(key, []);
}

function applySplitAuditHighlights(key, result, context) {
  const { errors, warnings } = result;
  const total = errors.length + warnings.length;
  if (total === 0) {
    context.setAuditCounterBadge(key, "0", "success");
    return false;
  }

  if (errors.length > 0) {
    applyHighlight(errors, key, context, {
      severity: "error",
      skipBadge: true,
      autoFindings: false,
    });
  }
  if (warnings.length > 0) {
    applyHighlight(warnings, key, context, {
      severity: "warning",
      skipBadge: true,
      autoFindings: false,
    });
  }

  context?.setAuditFindings?.(key, [
    ...errors.map((el) => ({
      el,
      severity: "error",
      action: "Show affected element",
    })),
    ...warnings.map((el) => ({
      el,
      severity: "warning",
      action: "Show affected element",
    })),
  ]);

  const first = errors[0] ?? warnings[0];
  if (first && !context._batchRunning) {
    first.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  context.setAuditCounterBadge(
    key,
    `${total}`,
    errors.length > 0 ? "error" : "warning",
  );
  return true;
}

export function createAudit(meta, detect, onComplete) {
  const { key, icon, label, description } = meta;

  /** @type {(context: object, active: boolean) => void} */
  const run = (context, active) => {
    if (!active) {
      deactivateCreatedAudit(key, description, context);
      return;
    }

    const result = sanitizeAuditResult(detect(context));

    if (isSplitAuditResult(result)) {
      if (!applySplitAuditHighlights(key, result, context)) return;
    } else if (result.length === 0) {
      context.setAuditCounterBadge(key, "0", "success");
      return;
    } else {
      applyHighlight(result, key, context, {
        autoFindings: true,
        formatFinding: () => ({ action: "Show affected element" }),
      });
    }

    onComplete?.(context, result);
  };

  return { key, icon, label, description, run };
}
