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

export function createAudit(meta, detect, onComplete) {
  const { key, icon, label, description } = meta;

  /** @type {(context: object, active: boolean) => void} */
  const run = (context, active) => {
    if (!active) {
      clearHighlight(key);
      if (typeof context?.setAuditDescription === "function") {
        context.setAuditDescription(key, description);
      }
      if (typeof context?.setAuditFindings === "function") {
        context.setAuditFindings(key, []);
      }
      return;
    }

    const rawResult = detect(context);
    const result = Array.isArray(rawResult)
      ? rawResult.filter((el) => !isMageForgeInternalElement(el))
      : rawResult &&
          typeof rawResult === "object" &&
          "errors" in rawResult &&
          "warnings" in rawResult
        ? {
            errors: rawResult.errors.filter(
              (el) => !isMageForgeInternalElement(el),
            ),
            warnings: rawResult.warnings.filter(
              (el) => !isMageForgeInternalElement(el),
            ),
          }
        : rawResult;

    // Support error/warning split: { errors: Element[], warnings: Element[] }
    if (
      result &&
      typeof result === "object" &&
      "errors" in result &&
      "warnings" in result
    ) {
      const { errors, warnings } = result;

      const hasErrors = errors.length > 0;
      const hasWarnings = warnings.length > 0;
      const total = errors.length + warnings.length;

      if (total === 0) {
        context.setAuditCounterBadge(key, "0", "success");
        return;
      }

      if (hasErrors) {
        applyHighlight(errors, key, context, {
          severity: "error",
          skipBadge: true,
          autoFindings: false,
        });
      }
      if (hasWarnings) {
        applyHighlight(warnings, key, context, {
          severity: "warning",
          skipBadge: true,
          autoFindings: false,
        });
      }

      // Build combined findings list (errors first, then warnings)
      if (typeof context?.setAuditFindings === "function") {
        context.setAuditFindings(key, [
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
      }

      // Scroll to first issue
      const first = errors[0] ?? warnings[0];
      if (first && !context._batchRunning) {
        first.scrollIntoView({ behavior: "smooth", block: "center" });
      }

      context.setAuditCounterBadge(
        key,
        `${total}`,
        hasErrors ? "error" : "warning",
      );
    } else {
      /** @type {Element[]} */
      const elements = result;

      if (elements.length === 0) {
        context.setAuditCounterBadge(key, "0", "success");
        return;
      }

      applyHighlight(elements, key, context, {
        autoFindings: true,
        formatFinding: () => ({ action: "Show affected element" }),
      });
    }

    onComplete?.(context, result);
  };

  return { key, icon, label, description, run };
}
