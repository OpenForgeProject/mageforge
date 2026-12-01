/**
 * MageForge Inspector - Keyboard Shortcuts, Picker Mode & DOM Stepping
 */

import { matchesShortcut } from "../shortcut-parser.js";
import { blockDataMap } from "./blockData.js";

function isTypingInField(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === "input" ||
    tag === "textarea" ||
    tag === "select" ||
    Boolean(target.isContentEditable)
  );
}

export const pickerMethods = {
  /**
   * Setup keyboard shortcuts (Inspector shortcut, ArrowUp/ArrowDown stepping, Esc).
   */
  setupKeyboardShortcuts() {
    this.keyboardShortcutsEnabled =
      this.$el?.getAttribute("data-keyboard-shortcuts-enabled") !== "0";
    this.shortcut = this.$el?.getAttribute("data-shortcut") || "Ctrl+Shift+I";

    this.keydownHandler = (e) => {
      if (this.keyboardShortcutsEnabled && matchesShortcut(e, this.shortcut)) {
        e.preventDefault();
        this.toggleInspector();
        return;
      }

      if (e.key === "Escape" && this.isPickerActive) {
        e.preventDefault();
        this.deactivatePicker();
        if (this.isPinned && this.selectedElement) {
          this.showHighlight(this.selectedElement, "pinned");
          this.renderInspectorView(this.selectedElement);
        } else {
          this.hideHighlight();
          this.renderInspectorView(null);
        }
        this.updateFloatingButton();
        return;
      }

      // ArrowUp / ArrowDown stepping when picker is active or Inspector panel is open
      if (
        (e.key === "ArrowUp" || e.key === "ArrowDown") &&
        !isTypingInField(e.target)
      ) {
        const inspectorPanelActive = Boolean(
          document
            .querySelector('[data-panel="inspector"]')
            ?.classList.contains("mageforge-tab-panel-active") &&
          document
            .querySelector(".mageforge-toolbar-menu")
            ?.classList.contains("mageforge-menu-open"),
        );

        if (this.isPickerActive || (inspectorPanelActive && this.isPinned)) {
          e.preventDefault();
          if (e.key === "ArrowUp") {
            this.stepParentElement();
          } else {
            this.stepChildElement();
          }
        }
      }
    };
    document.addEventListener("keydown", this.keydownHandler);
  },

  /**
   * Toggle interactive element picker mode on/off.
   */
  toggleInspector() {
    if (this.isPickerActive) {
      this.deactivatePicker();
      if (this.isPinned && this.selectedElement) {
        this.showHighlight(this.selectedElement, "pinned");
      } else {
        this.isOpen = false;
        this.hideHighlight();
      }
      this.renderInspectorView(this.selectedElement);
      this.updateFloatingButton();
      return;
    }

    this.isOpen = true;
    this.activatePicker();
    this.renderInspectorView(this.selectedElement);
    this.$dispatch("mageforge:inspector:opened");
    this.updateFloatingButton();
  },

  /**
   * Close inspector & clear pinned selection completely.
   */
  closeInspector() {
    this.isOpen = false;
    this.isPinned = false;
    this.selectedElement = null;
    this.hoveredElement = null;
    this.previewElement = null;
    this.childStepStack = [];
    this.ideSettingsOpen = false;
    this.ideStatusMessage = null;
    this.pendingIdeOpenPath = null;
    this.pendingIdeFocusSelector = null;
    this.removeDraggable();
    this.deactivatePicker();
    this.hideHighlight();
    this.renderInspectorView(null);
    this.$dispatch("mageforge:inspector:closed");
    this.updateFloatingButton();
  },

  /**
   * Activate live storefront element picker mode.
   */
  activatePicker() {
    this.isPickerActive = true;
    document.addEventListener("mousemove", this.mouseMoveHandler);
    document.addEventListener("click", this.clickHandler, true);
    document.body.style.cursor = "crosshair";
  },

  /**
   * Deactivate live storefront element picker mode.
   */
  deactivatePicker() {
    this.isPickerActive = false;

    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }

    document.removeEventListener("mousemove", this.mouseMoveHandler);
    document.removeEventListener("click", this.clickHandler, true);
    document.body.style.cursor = "";
    this.hideHoverHud();

    if (!this.isPinned) {
      this.hideHighlight();
    }

    this.hoveredElement = null;
    this.lastBadgeUpdate = 0;
  },

  /**
   * Handle mouse move over storefront elements during picker mode.
   */
  handleMouseMove(e) {
    if (!this.isPickerActive) return;

    if (
      e.target?.closest?.(
        ".mageforge-toolbar, .mageforge-inspector, .mageforge-inspector-hover-hud",
      )
    ) {
      this.hideHoverHud();
      return;
    }

    const element = this.findInspectableElement(e.target);

    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }

    if (element && element !== this.hoveredElement) {
      this.hoverTimeout = setTimeout(() => {
        this.hoveredElement = element;
        this.childStepStack = [];
        this.showHighlight(element, "hover");
        this.updatePanelData(element);
        this.showInfoBadge(element);
      }, this.hoverDelay);
    } else if (!element && this.hoveredElement) {
      this.hoveredElement = null;
      this.hideHoverHud();
      if (this.isPinned && this.selectedElement) {
        this.showHighlight(this.selectedElement, "pinned");
      } else if (this.highlightBox) {
        this.highlightBox.style.display = "none";
      }
    }
  },

  /**
   * Handle click on storefront element during picker mode.
   */
  handleClick(e) {
    if (!this.isPickerActive) return;

    // Allow clicks inside MageForge DevTools UI to operate normally
    if (
      e.target?.closest?.(
        ".mageforge-toolbar, .mageforge-inspector, .mageforge-inspector-hover-hud",
      )
    ) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const element =
      this.hoveredElement || this.findInspectableElement(e.target);

    if (element) {
      this.selectElementForInspection(element, {
        scrollIntoView: false,
        openPanel: true,
      });
    }
  },

  /**
   * Select/pin an element, stop picker mode, highlight it, and open the Inspector tab.
   */
  selectElementForInspection(
    element,
    { scrollIntoView = false, openPanel = true } = {},
  ) {
    if (!element || !element.isConnected) return;

    const changed = this.selectedElement !== element;
    this.selectedElement = element;
    this.isOpen = true;
    this.isPinned = true;
    if (changed) {
      this.ideStatusMessage = null;
      this.pendingIdeOpenPath = null;
    }

    this.deactivatePicker();
    this.updatePanelData(element);

    if (scrollIntoView) {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    this.showHighlight(element, "pinned");
    this.renderInspectorView(element);
    this.updateFloatingButton();

    if (openPanel) {
      window.dispatchEvent(
        new CustomEvent("mageforge:inspector:open-panel", {
          detail: { tab: "inspector" },
        }),
      );
    }
  },

  /**
   * Pin current selection (retained for compatibility).
   */
  pinBadge() {
    if (this.selectedElement) {
      this.selectElementForInspection(this.selectedElement, {
        scrollIntoView: false,
        openPanel: true,
      });
    }
  },

  /**
   * Unpin current selection and optionally re-enter picker mode.
   */
  unpinBadge(reactivatePicker = false) {
    this.isPinned = false;
    this.selectedElement = null;
    this.childStepStack = [];
    this.ideSettingsOpen = false;
    this.ideStatusMessage = null;
    this.pendingIdeOpenPath = null;
    this.pendingIdeFocusSelector = null;
    this.removeDraggable();
    this.hideHighlight();

    if (reactivatePicker && this.isOpen) {
      this.activatePicker();
    } else {
      this.isOpen = false;
    }

    this.renderInspectorView(null);
    this.updateFloatingButton();
  },

  /**
   * Check whether a parent inspectable element exists above target.
   */
  canStepParent(element) {
    const active = element || this.hoveredElement || this.selectedElement;
    if (!active || !active.parentElement) return false;
    const p = active.parentElement;
    return p !== document.body && p !== document.documentElement;
  },

  /**
   * Check whether we can step down to a previous child or first child element.
   */
  canStepChild(element) {
    if (this.childStepStack?.length > 0) return true;
    const active = element || this.hoveredElement || this.selectedElement;
    if (!active) return false;
    return Array.from(active.children || []).some(
      (c) =>
        !c.classList.contains("mageforge-toolbar") &&
        !c.classList.contains("mageforge-inspector"),
    );
  },

  /**
   * Step up to parent element / Magento block.
   */
  stepParentElement() {
    const current = this.isPickerActive
      ? this.hoveredElement || this.selectedElement
      : this.selectedElement;
    if (!this.canStepParent(current)) return;

    const parent = current.parentElement;
    this.childStepStack.push(current);

    const block = this.findBlockForElement(parent);
    if (block?.data) blockDataMap.set(parent, block.data);

    if (this.isPickerActive && !this.isPinned) {
      this.hoveredElement = parent;
      this.showHighlight(parent, "hover");
      this.updatePanelData(parent);
      this.showInfoBadge(parent);
    } else {
      this.selectElementForInspection(parent, {
        scrollIntoView: false,
        openPanel: false,
      });
    }
  },

  /**
   * Step down to previous child in stack or first child element.
   */
  stepChildElement() {
    const current = this.isPickerActive
      ? this.hoveredElement || this.selectedElement
      : this.selectedElement;
    if (!current) return;

    let nextChild = null;
    while (this.childStepStack.length > 0) {
      const candidate = this.childStepStack.pop();
      if (candidate?.isConnected) {
        nextChild = candidate;
        break;
      }
    }

    if (!nextChild) {
      nextChild =
        Array.from(current.children || []).find(
          (c) =>
            !c.classList.contains("mageforge-toolbar") &&
            !c.classList.contains("mageforge-inspector"),
        ) || null;
    }
    if (!nextChild) return;

    const block = this.findBlockForElement(nextChild);
    if (block?.data) blockDataMap.set(nextChild, block.data);

    if (this.isPickerActive && !this.isPinned) {
      this.hoveredElement = nextChild;
      this.showHighlight(nextChild, "hover");
      this.updatePanelData(nextChild);
      this.showInfoBadge(nextChild);
    } else {
      this.selectElementForInspection(nextChild, {
        scrollIntoView: false,
        openPanel: false,
      });
    }
  },

  /**
   * Find nearest inspectable element on the storefront.
   */
  findInspectableElement(target) {
    if (!target || !target.tagName) return null;

    if (
      target.closest?.(
        ".mageforge-toolbar, .mageforge-inspector, .mageforge-inspector-hover-hud",
      )
    ) {
      return null;
    }

    if (target.tagName === "BODY" || target.tagName === "HTML") {
      return null;
    }

    const block = this.findBlockForElement(target);
    if (block) {
      blockDataMap.set(target, block.data);
      return target;
    }

    if (target.closest("[data-content-type]")) {
      return target;
    }

    // Allow inspecting any meaningful DOM element even outside explicit blocks
    return target;
  },
};
