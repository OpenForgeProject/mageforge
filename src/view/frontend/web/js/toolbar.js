/**
 * MageForge Toolbar – Unified DevTools Dock & Audit Center.
 */

import { bootstrapAlpineComponent } from "./alpine-loader.js";
import { matchesShortcut } from "./shortcut-parser.js";
import { uiMethods } from "./toolbar/ui.js";
import { auditMethods } from "./toolbar/audits.js";

function _createMageforgeToolbar() {
  return {
    menuOpen: false,

    /** @type {Set<string>} Keys of currently active audits */
    activeAudits: new Set(),

    /** @type {string} Key of the currently active tab */
    activeTab: "home",

    /** @type {HTMLDivElement|null} */
    container: null,

    /** @type {HTMLDivElement|null} */
    dock: null,

    /** @type {HTMLButtonElement|null} */
    burgerButton: null,

    /** @type {HTMLDivElement|null} */
    menu: null,

    /** @type {HTMLButtonElement|null} */
    runAllButton: null,

    /** @type {HTMLButtonElement|null} */
    resetButton: null,

    /** @type {'dark'|'auto'|'light'} Active colour scheme */
    currentTheme: "dark",

    /** @type {'floating'|'docked'} Panel layout mode */
    panelMode: "floating",

    /** @type {string} Active dock corner position */
    currentPosition: "bottom-left",

    /** @type {boolean} Whether dock text labels are shown */
    showLabels: true,

    /** @type {{ width: number|null, height: number|null, dockedWidth: number|null }} */
    panelSize: { width: null, height: null, dockedWidth: null },

    /** @type {boolean} Whether an edge/corner resize drag is active */
    _isResizing: false,

    /** @type {number} Timestamp guarding outside-click dismissal right after resize */
    _suppressOutsideClickUntil: 0,

    /** @type {boolean} Synced inspector states */
    _inspectorActive: false,
    _inspectorPinned: false,

    /** @type {Function|null} */
    _keyboardShortcutHandler: null,
    _openPanelHandler: null,
    _inspectorSyncHandler: null,
    _ideSettingsSyncHandler: null,

    /** @type {boolean} Whether keyboard shortcuts are enabled */
    keyboardShortcutsEnabled: true,

    /** @type {string} Configured keyboard shortcut for toggling all audits */
    shortcut: "Ctrl+Shift+A",

    /** @type {Map<string, 'success'|'warning'|'error'>} */
    _auditStatus: new Map(),

    init() {
      this.createToolbar();
      this.initPanelSize();
      this.initProfilerSubscription();
      this.setTheme(this._resolveInitialTheme());
      this.setPanelMode(this._resolveInitialPanelMode());
      this.setDockPosition(this._resolveInitialPosition());
      this.setShowLabels(this._resolveInitialShowLabels());

      this.keyboardShortcutsEnabled =
        this.$el?.getAttribute("data-keyboard-shortcuts-enabled") !== "0";
      this.shortcut = this.$el?.getAttribute("data-shortcut") || "Ctrl+Shift+A";

      this._keyboardShortcutHandler = (e) => {
        if (e.key === "Escape" && this.menuOpen && !this._inspectorActive) {
          e.preventDefault();
          const shouldRestore =
            this.panelMode !== "docked" ||
            Boolean(this.menu?.contains(document.activeElement));
          this.closeMenu(shouldRestore);
          return;
        }
        if (!this.keyboardShortcutsEnabled) return;
        if (matchesShortcut(e, this.shortcut)) {
          e.preventDefault();
          this.toggleAllAudits();
        }
      };
      document.addEventListener("keydown", this._keyboardShortcutHandler);

      // Listen for Inspector requesting to open a specific DevTools tab
      this._openPanelHandler = (e) => {
        const tab = e.detail?.tab || "inspector";
        this.openMenu(tab);
      };
      window.addEventListener(
        "mageforge:inspector:open-panel",
        this._openPanelHandler,
      );

      // Sync picker/pinned state for Dock Clear button & outside-click guard
      this._inspectorSyncHandler = (e) => {
        this._inspectorActive = Boolean(e.detail?.active);
        this._inspectorPinned = Boolean(e.detail?.pinned);
        this._updateDockClearState();
      };
      window.addEventListener(
        "mageforge:toolbar:inspector-state",
        this._inspectorSyncHandler,
      );

      // Keep Settings IDE card synced when edited inline inside Inspector
      this._ideSettingsSyncHandler = (e) => {
        if (e.detail?.source === "settings") return;
        this.syncSettingsIdeControls(e.detail);
      };
      window.addEventListener(
        "mageforge:toolbar:ide-settings-updated",
        this._ideSettingsSyncHandler,
      );
    },

    destroy() {
      if (this._keyboardShortcutHandler) {
        document.removeEventListener("keydown", this._keyboardShortcutHandler);
        this._keyboardShortcutHandler = null;
      }
      if (this._openPanelHandler) {
        window.removeEventListener(
          "mageforge:inspector:open-panel",
          this._openPanelHandler,
        );
        this._openPanelHandler = null;
      }
      if (this._inspectorSyncHandler) {
        window.removeEventListener(
          "mageforge:toolbar:inspector-state",
          this._inspectorSyncHandler,
        );
        this._inspectorSyncHandler = null;
      }
      if (this._ideSettingsSyncHandler) {
        window.removeEventListener(
          "mageforge:toolbar:ide-settings-updated",
          this._ideSettingsSyncHandler,
        );
        this._ideSettingsSyncHandler = null;
      }
      this.destroyProfilerSubscription();
      this.deactivateAllAudits();
      this.activeAudits.clear();
      this.destroyToolbar();
    },

    ...uiMethods,
    ...auditMethods,
  };
}

bootstrapAlpineComponent("mageforgeToolbar", _createMageforgeToolbar);
