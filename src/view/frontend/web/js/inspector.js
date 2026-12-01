/**
 * MageForge Inspector - Unified DevTools Element & Magento Block Inspector
 */

import { domMethods } from "./inspector/dom.js";
import { uiMethods } from "./inspector/ui.js";
import { pickerMethods } from "./inspector/picker.js";
import { tabsMethods } from "./inspector/tabs.js";
import { accessibilityMethods } from "./inspector/accessibility.js";
import { performanceMethods } from "./inspector/performance.js";
import { vitalsMethods } from "./inspector/vitals.js";
import { draggableMethods } from "./inspector/draggable.js";
import { ideMethods } from "./inspector/ide.js";
import { blockDataMap } from "./inspector/blockData.js";

const ICON_PICKER_CURSOR =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4l7.07 17 2.51-7.39L21 11.07z"></path><path d="M13.5 13.5L19 19"></path></svg>';

function _registerMageforgeInspector() {
  Alpine.data("mageforgeInspector", () => ({
    isOpen: false,
    isPickerActive: false,
    isPinned: false,
    hoveredElement: null,
    selectedElement: null,
    previewElement: null,
    childStepStack: [],
    highlightBox: null,
    hoverHud: null,
    infoBadge: null,
    mouseMoveHandler: null,
    clickHandler: null,
    keydownHandler: null,
    hoverTimeout: null,
    hoverDelay: 24,
    lastBadgeUpdate: 0,
    badgeUpdateDelay: 120,
    activeTab: "structure",
    panelData: {
      template: "",
      block: "",
      module: "",
    },

    // Legacy draggable state (for standalone fallback mode)
    isDragging: false,
    dragStartX: 0,
    dragStartY: 0,
    initialBadgeX: 0,
    initialBadgeY: 0,
    connectorSvg: null,
    dragStartHandler: null,
    dragHandler: null,
    dragEndHandler: null,
    connectorScrollHandler: null,

    // Performance Thresholds
    PERF_RENDER_TIME_GOOD: 50,
    PERF_RENDER_TIME_WARNING: 200,
    PERF_DOM_COMPLEXITY_LOW: 50,
    PERF_DOM_COMPLEXITY_HIGH: 200,
    PERF_DOM_DEPTH_WARNING: 10,

    // Browser Metrics tracking
    webVitals: {
      lcp: null,
      cls: [],
      fcp: null,
      elementTimings: [],
    },
    longTasks: [],
    resourceMetrics: null,
    pageTimings: null,
    performanceObservers: [],

    // Event listener refs
    _inspectorStateHandler: null,
    _toggleInspectorHandler: null,
    _inspectElementHandler: null,
    _previewElementHandler: null,
    _clearInspectorHandler: null,
    _themeChangeHandler: null,
    _ideSettingsSyncHandler: null,
    _toolbarReadyHandler: null,
    _viewportSyncHandler: null,

    init() {
      this.mouseMoveHandler = (e) => this.handleMouseMove(e);
      this.clickHandler = (e) => this.handleClick(e);

      this.setupKeyboardShortcuts();
      this.initIdeIntegration();
      this.createHighlightBox();
      this.createHoverHud();
      this.createInfoBadge();
      this.initWebVitalsTracking();

      if (document.readyState === "complete") {
        setTimeout(() => this.cachePageTimings(), 0);
      } else {
        window.addEventListener(
          "load",
          () => setTimeout(() => this.cachePageTimings(), 0),
          { once: true },
        );
      }

      // Sync Dock button state
      this._inspectorStateHandler = (e) => {
        if (this._inspectorFloatButton) {
          const isActive = Boolean(e.detail?.active);
          const isPinned = Boolean(e.detail?.pinned);
          this._inspectorFloatButton.classList.toggle(
            "mageforge-active",
            isActive,
          );
          this._inspectorFloatButton.classList.toggle(
            "mageforge-pinned",
            isPinned,
          );
          this._inspectorFloatButton.setAttribute(
            "aria-pressed",
            isActive ? "true" : "false",
          );
        }
      };
      window.addEventListener(
        "mageforge:toolbar:inspector-state",
        this._inspectorStateHandler,
      );

      // External toggle request (from Overview quick action)
      this._toggleInspectorHandler = () => {
        this.toggleInspector();
      };
      window.addEventListener(
        "mageforge:toolbar:toggle-inspector",
        this._toggleInspectorHandler,
      );

      // Inspect specific element (from Block Explorer or Audit Finding)
      this._inspectElementHandler = (e) => {
        const el = e.detail?.element;
        if (!el || !el.isConnected) return;
        this.selectElementForInspection(el, {
          scrollIntoView: Boolean(e.detail?.scrollIntoView),
          openPanel: e.detail?.openPanel !== false,
        });
      };
      window.addEventListener(
        "mageforge:toolbar:inspect-element",
        this._inspectElementHandler,
      );

      // Hover preview from Block Explorer / Breadcrumbs
      this._previewElementHandler = (e) => {
        this.setPreviewElement(e.detail?.element || null);
      };
      window.addEventListener(
        "mageforge:toolbar:preview-element",
        this._previewElementHandler,
      );

      // Clear inspector selection (from Dock Clear button)
      this._clearInspectorHandler = () => {
        this.closeInspector();
      };
      window.addEventListener(
        "mageforge:toolbar:clear-inspector",
        this._clearInspectorHandler,
      );

      // Sync theme changes from Toolbar
      this._themeChangeHandler = (e) => {
        const theme = e.detail?.theme;
        if (!theme) return;
        this.$el?.setAttribute("data-theme", theme);
        this.infoBadge?.setAttribute("data-theme", theme);
      };
      window.addEventListener(
        "mageforge:toolbar:theme-change",
        this._themeChangeHandler,
      );

      // Sync IDE & target theme changes saved from Settings tab
      this._ideSettingsSyncHandler = (e) => {
        if (e.detail?.source === "inspector") return;
        if (e.detail?.ideSettings) {
          this.ideSettings = this.normalizeIdeSettings(e.detail.ideSettings);
        } else if (!e.detail?.selectedTheme) {
          this.ideSettings = this.loadIdeSettings();
        }
        if (typeof e.detail?.selectedTheme === "string") {
          this.selectedOverrideTheme = e.detail.selectedTheme;
        }
        this.renderInspectorView(this.getDisplayedBadgeElement());
      };
      window.addEventListener(
        "mageforge:toolbar:ide-settings-updated",
        this._ideSettingsSyncHandler,
      );

      // Re-attach button & host view if Toolbar initialises after Inspector
      this._toolbarReadyHandler = () => {
        this._appendInspectorButton();
        this.renderInspectorView(this.getDisplayedBadgeElement());
      };
      window.addEventListener(
        "mageforge:toolbar:ready",
        this._toolbarReadyHandler,
      );

      // Keep highlight box locked to viewport coordinates on scroll/resize
      this._viewportSyncHandler = () => this.syncActiveHighlightPosition();
      window.addEventListener("scroll", this._viewportSyncHandler, {
        passive: true,
        capture: true,
      });
      window.addEventListener("resize", this._viewportSyncHandler, {
        passive: true,
      });

      this._appendInspectorButton();
      this.renderInspectorView(null);

      this.$dispatch("mageforge:inspector:init");
    },

    _createInspectorFloatButton() {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mageforge-inspector-float-button";
      btn.title = "Inspect Magento blocks & templates on page";
      btn.setAttribute("aria-label", "Toggle Element Inspector");
      btn.setAttribute("aria-pressed", "false");
      btn.innerHTML = `${ICON_PICKER_CURSOR}<span class="mageforge-dock-btn-label">Inspector</span>`;
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleInspector();
      };
      return btn;
    },

    _appendInspectorButton() {
      const _attach = (slot) => {
        document
          .querySelectorAll(".mageforge-inspector-float-button")
          .forEach((b) => b.remove());
        this._inspectorFloatButton = this._createInspectorFloatButton();
        slot.appendChild(this._inspectorFloatButton);
        this.updateFloatingButton();
      };

      const slot =
        document.querySelector("[data-dock-inspector-slot]") ||
        document.querySelector(".mageforge-toolbar-dock") ||
        document.querySelector(".mageforge-toolbar");
      if (slot) {
        _attach(slot);
        return;
      }

      if (this._buttonObserver) return;
      const observer = new MutationObserver(() => {
        const target =
          document.querySelector("[data-dock-inspector-slot]") ||
          document.querySelector(".mageforge-toolbar-dock") ||
          document.querySelector(".mageforge-toolbar");
        if (target) {
          observer.disconnect();
          this._buttonObserver = null;
          _attach(target);
          this.renderInspectorView(this.getDisplayedBadgeElement());
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      this._buttonObserver = observer;
    },

    destroy() {
      const windowEvents = [
        ["mageforge:toolbar:inspector-state", this._inspectorStateHandler],
        ["mageforge:toolbar:toggle-inspector", this._toggleInspectorHandler],
        ["mageforge:toolbar:inspect-element", this._inspectElementHandler],
        ["mageforge:toolbar:preview-element", this._previewElementHandler],
        ["mageforge:toolbar:clear-inspector", this._clearInspectorHandler],
        ["mageforge:toolbar:theme-change", this._themeChangeHandler],
        [
          "mageforge:toolbar:ide-settings-updated",
          this._ideSettingsSyncHandler,
        ],
        ["mageforge:toolbar:ready", this._toolbarReadyHandler],
      ];
      windowEvents.forEach(([evt, fn]) => {
        if (fn) window.removeEventListener(evt, fn);
      });

      if (this._viewportSyncHandler) {
        window.removeEventListener("scroll", this._viewportSyncHandler, {
          capture: true,
        });
        window.removeEventListener("resize", this._viewportSyncHandler);
        this._viewportSyncHandler = null;
      }

      if (this._buttonObserver) {
        this._buttonObserver.disconnect();
        this._buttonObserver = null;
      }

      if (this.hoverTimeout) {
        clearTimeout(this.hoverTimeout);
        this.hoverTimeout = null;
      }

      if (this.keydownHandler) {
        document.removeEventListener("keydown", this.keydownHandler);
      }

      this.performanceObservers.forEach((observer) => observer.disconnect());
      this.performanceObservers = [];

      if (this.isOpen || this.isPinned || this.isPickerActive) {
        this.closeInspector();
      }

      this.highlightBox?.remove();
      this.highlightBox = null;
      this.hoverHud?.remove();
      this.hoverHud = null;
      this.infoBadge?.remove();
      this.infoBadge = null;
      this.connectorSvg?.remove();
      this.connectorSvg = null;
      this._inspectorFloatButton?.remove();
      this._inspectorFloatButton = null;
    },

    updatePanelData(element) {
      const block = element ? this.findBlockForElement(element) : null;
      if (element && block?.data) {
        blockDataMap.set(element, block.data);
      }
      const data = element ? blockDataMap.get(element) : null;

      if (!data) {
        this.panelData.template = "N/A";
        this.panelData.block = "N/A";
        this.panelData.module = "N/A";
        return;
      }

      this.panelData.template = data.template || "N/A";
      this.panelData.block = data.block || "N/A";
      this.panelData.module = data.module || "N/A";
    },

    ...domMethods,
    ...uiMethods,
    ...pickerMethods,
    ...tabsMethods,
    ...accessibilityMethods,
    ...performanceMethods,
    ...vitalsMethods,
    ...draggableMethods,
    ...ideMethods,
  }));
}

if (typeof Alpine !== "undefined") {
  _registerMageforgeInspector();
  document
    .querySelectorAll('[x-data="mageforgeInspector"]')
    .forEach(function (el) {
      if (typeof Alpine.initTree === "function") {
        Alpine.initTree(el);
      }
    });
} else {
  document.addEventListener("alpine:init", _registerMageforgeInspector);
}
