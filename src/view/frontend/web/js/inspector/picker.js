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
    this._hoverSteppedByKeyboard = false;

    this.keydownHandler = (e) => this._handleKeydown(e);
    document.addEventListener("keydown", this.keydownHandler);
  },

  _handleKeydown(e) {
    if (this.keyboardShortcutsEnabled && matchesShortcut(e, this.shortcut)) {
      e.preventDefault();
      this.toggleInspector();
      return;
    }

    if (e.key === "Escape" && this.isPickerActive) {
      this._handleEscapeFromPicker(e);
      return;
    }

    if (this._shouldHandleStepKey(e)) {
      e.preventDefault();
      if (e.key === "ArrowUp") {
        this.stepParentElement();
      } else {
        this.stepChildElement();
      }
    }
  },

  _handleEscapeFromPicker(e) {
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
  },

  _shouldHandleStepKey(e) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return false;
    if (isTypingInField(e.target)) return false;
    if (this.isPickerActive) return true;
    if (!this.isPinned) return false;

    const fromDevTools = Boolean(
      e.target?.closest?.(".mageforge-toolbar, .mageforge-inspector"),
    );
    if (!fromDevTools) return false;

    const inspectorPanel = document.querySelector('[data-panel="inspector"]');
    const menu = document.querySelector(".mageforge-toolbar-menu");
    return Boolean(
      inspectorPanel?.classList.contains("mageforge-tab-panel-active") &&
      menu?.classList.contains("mageforge-menu-open"),
    );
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
    this._hoverSteppedByKeyboard = false;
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

    if (e.target !== this._lastPointerRawTarget) {
      this._lastPointerRawTarget = e.target;
      this._hoverSteppedByKeyboard = false;
    } else if (this._hoverSteppedByKeyboard) {
      return;
    }

    const element = this.findInspectableElement(e.target);

    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }

    if (element && element !== this.hoveredElement) {
      this.hoverTimeout = setTimeout(() => {
        if (this._hoverSteppedByKeyboard) return;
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

    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }

    const element =
      this._hoverSteppedByKeyboard && this.hoveredElement?.isConnected
        ? this.hoveredElement
        : this.findInspectableElement(e.target) || this.hoveredElement;

    if (element) {
      this.selectElementForInspection(element, {
        scrollIntoView: false,
        openPanel: true,
        preserveStepStack: Boolean(this._hoverSteppedByKeyboard),
      });
    }
  },

  /**
   * Select/pin an element, stop picker mode, highlight it, and open the Inspector tab.
   */
  selectElementForInspection(
    element,
    {
      scrollIntoView = false,
      openPanel = true,
      preserveStepStack = false,
    } = {},
  ) {
    if (!element || !element.isConnected) return;

    const changed = this.selectedElement !== element;
    if (!preserveStepStack && changed) {
      this.childStepStack = [];
    }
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
    const active = element || this.hoveredElement || this.selectedElement;
    if (!active) return false;
    const hasValidStackedChild = (this.childStepStack || []).some(
      (c) => c?.isConnected && c !== active && active.contains(c),
    );
    if (hasValidStackedChild) return true;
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
      if (this.hoverTimeout) {
        clearTimeout(this.hoverTimeout);
        this.hoverTimeout = null;
      }
      this.hoveredElement = parent;
      this._hoverSteppedByKeyboard = true;
      this.showHighlight(parent, "hover");
      this.updatePanelData(parent);
      this.showInfoBadge(parent);
    } else {
      this.selectElementForInspection(parent, {
        scrollIntoView: false,
        openPanel: false,
        preserveStepStack: true,
      });
    }
  },

  _popValidStackedChild(current) {
    while (this.childStepStack.length > 0) {
      const candidate = this.childStepStack.pop();
      const valid =
        candidate?.isConnected &&
        candidate !== current &&
        current.contains(candidate);
      if (valid) return candidate;
    }
    return null;
  },

  _findFirstInspectableChild(current) {
    return (
      Array.from(current.children || []).find(
        (c) =>
          !c.classList.contains("mageforge-toolbar") &&
          !c.classList.contains("mageforge-inspector"),
      ) || null
    );
  },

  /**
   * Step down to previous child in stack or first child element.
   */
  stepChildElement() {
    const current = this.isPickerActive
      ? this.hoveredElement || this.selectedElement
      : this.selectedElement;
    if (!current) return;

    const nextChild =
      this._popValidStackedChild(current) ||
      this._findFirstInspectableChild(current);
    if (!nextChild) return;

    const block = this.findBlockForElement(nextChild);
    if (block?.data) blockDataMap.set(nextChild, block.data);

    if (this.isPickerActive && !this.isPinned) {
      if (this.hoverTimeout) {
        clearTimeout(this.hoverTimeout);
        this.hoverTimeout = null;
      }
      this.hoveredElement = nextChild;
      this._hoverSteppedByKeyboard = true;
      this.showHighlight(nextChild, "hover");
      this.updatePanelData(nextChild);
      this.showInfoBadge(nextChild);
    } else {
      this.selectElementForInspection(nextChild, {
        scrollIntoView: false,
        openPanel: false,
        preserveStepStack: true,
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
