/**
 * MageForge DevTools – Panel lifecycle, focus management & user preferences
 */

export const controls = {
  toggleMenu() {
    this.menuOpen ? this.closeMenu() : this.openMenu();
  },

  openMenu(targetTab = null) {
    if (!this.menuOpen) {
      this._restoreFocusEl =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
    if (targetTab) {
      this.switchTab(targetTab);
    } else if (this.activeTab === "blocks") {
      this.refreshBlocksList();
    }
    this.menuOpen = true;
    this.menu.classList.add("mageforge-menu-open");
    this.burgerButton.classList.add("mageforge-active");
    this.burgerButton.setAttribute("aria-expanded", "true");
    this._syncResetSizeControls?.();
    if (this.panelMode !== "docked") {
      this._trapFocus();
    }
  },

  closeMenu(restoreFocus = false) {
    this.menuOpen = false;
    this.menu.classList.remove("mageforge-menu-open");
    this.burgerButton.classList.remove("mageforge-active");
    this.burgerButton.setAttribute("aria-expanded", "false");
    this._releaseFocusTrap();
    window.dispatchEvent(
      new CustomEvent("mageforge:toolbar:preview-element", {
        detail: { element: null },
      }),
    );
    if (restoreFocus) {
      const fallback = this._restoreFocusEl?.isConnected
        ? this._restoreFocusEl
        : this.burgerButton;
      fallback?.focus?.();
    }
    this._restoreFocusEl = null;
  },

  /**
   * Returns all currently focusable elements within the open menu.
   *
   * @returns {HTMLElement[]}
   */
  _getFocusableEls() {
    if (!this.menu) return [];
    return Array.from(
      this.menu.querySelectorAll(
        'button:not([disabled]):not([tabindex="-1"]), [href]:not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => !el.closest("[hidden]") && el.getClientRects().length > 0);
  },

  /**
   * Trap Tab focus inside the floating menu. Escape dismissal is handled globally.
   */
  _trapFocus() {
    this._releaseFocusTrap();
    this._focusTrapHandler = (e) => {
      if (e.key !== "Tab") return;
      const focusable = this._getFocusableEls();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    this.menu.addEventListener("keydown", this._focusTrapHandler);
    requestAnimationFrame(() => {
      if (!this.menuOpen || this.panelMode === "docked" || !this.menu) return;
      const activeEl = document.activeElement;
      const hasVisibleFocus = Boolean(
        activeEl &&
        this.menu.contains(activeEl) &&
        !activeEl.closest("[hidden]") &&
        activeEl.getClientRects?.().length > 0,
      );
      if (!hasVisibleFocus) {
        const focusable = this._getFocusableEls();
        if (focusable.length) focusable[0].focus();
      }
    });
  },

  /**
   * Remove the focus trap listener and clean up.
   */
  _releaseFocusTrap() {
    if (this._focusTrapHandler) {
      this.menu?.removeEventListener("keydown", this._focusTrapHandler);
      this._focusTrapHandler = null;
    }
  },

  destroyToolbar() {
    this._finishResize?.(false);
    this._destroyPanelSize?.();
    if (this._outsideClickHandler) {
      document.removeEventListener("click", this._outsideClickHandler);
      this._outsideClickHandler = null;
    }
    this._releaseFocusTrap();
    if (this._copyFeedbackTimer) {
      clearTimeout(this._copyFeedbackTimer);
      this._copyFeedbackTimer = null;
    }
    if (this._announceRafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this._announceRafId);
      this._announceRafId = null;
    }
    if (this.container?.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
    this.container = null;
    this.dock = null;
    this.menu = null;
    this.burgerButton = null;
    this.runAllButton = null;
    this.resetButton = null;
    this._exportBtnRow = null;
    this._exportStatusEl = null;
    this._themeToggleGroup = null;
    this._dockModeBtn = null;
    this._dockScorePillEl = null;
    this._dockBlocksCountEl = null;
    this._settingsSizeDescEl = null;
    this._resetSizeBtn = null;
    this._resizeHandles = null;
    this.dockClearBtn = null;
    this.menuOpen = false;
  },

  /**
   * Resolve initial colour theme: stored preference -> admin attribute -> dark.
   *
   * @returns {'dark'|'auto'|'light'}
   */
  _resolveInitialTheme() {
    const valid = ["dark", "auto", "light"];
    let stored = null;
    try {
      stored = localStorage.getItem("mageforge-theme");
    } catch (_) {}
    if (stored && valid.includes(stored)) return stored;
    const configured = this.$el?.getAttribute("data-theme");
    return valid.includes(configured) ? configured : "dark";
  },

  /**
   * Resolve initial panel layout mode: stored preference -> floating.
   *
   * @returns {'floating'|'docked'}
   */
  _resolveInitialPanelMode() {
    try {
      const stored = localStorage.getItem("mageforge-panel-mode");
      if (stored === "docked" || stored === "floating") return stored;
    } catch (_) {}
    return "floating";
  },

  /**
   * Resolve initial dock corner: stored preference -> admin attribute -> bottom-left.
   *
   * @returns {string}
   */
  _resolveInitialPosition() {
    const valid = ["bottom-left", "bottom-right", "top-left", "top-right"];
    try {
      const stored = localStorage.getItem("mageforge-position");
      if (stored && valid.includes(stored)) return stored;
    } catch (_) {}
    const configured = this.$el?.getAttribute("data-position");
    return valid.includes(configured) ? configured : "bottom-left";
  },

  /**
   * Resolve initial button label visibility: stored preference -> admin attribute.
   *
   * @returns {boolean}
   */
  _resolveInitialShowLabels() {
    try {
      const stored = localStorage.getItem("mageforge-show-labels");
      if (stored === "0" || stored === "1") return stored === "1";
    } catch (_) {}
    return this.$el?.getAttribute("data-show-labels") !== "0";
  },

  /**
   * Apply colour theme to Toolbar and sync to Inspector.
   *
   * @param {'dark'|'auto'|'light'} theme
   */
  setTheme(theme) {
    this.currentTheme = theme;
    try {
      localStorage.setItem("mageforge-theme", theme);
    } catch (_) {}
    if (this.container) this.container.setAttribute("data-theme", theme);
    this._updateThemeToggle();
    window.dispatchEvent(
      new CustomEvent("mageforge:toolbar:theme-change", {
        detail: { theme },
      }),
    );
  },

  /**
   * Apply panel layout mode ('floating' popover vs 'docked' right sidebar).
   *
   * @param {'floating'|'docked'} mode
   */
  setPanelMode(mode) {
    this.panelMode = mode === "docked" ? "docked" : "floating";
    try {
      localStorage.setItem("mageforge-panel-mode", this.panelMode);
    } catch (_) {}
    if (this.container) {
      this.container.setAttribute("data-panel-mode", this.panelMode);
    }
    if (this._dockModeBtn) {
      const isDocked = this.panelMode === "docked";
      this._dockModeBtn.setAttribute("aria-pressed", String(isDocked));
      this._dockModeBtn.title = isDocked
        ? "Switch to floating popover"
        : "Dock panel to right side";
    }
    this._syncSegmentedGroup("[data-setting-panel-mode]", this.panelMode);
    this._syncResetSizeControls?.();
    if (this.menuOpen) {
      if (this.panelMode === "docked") this._releaseFocusTrap();
      else this._trapFocus();
    }
  },

  /**
   * Apply dock corner position.
   *
   * @param {string} position
   */
  setDockPosition(position) {
    this.currentPosition = position;
    try {
      localStorage.setItem("mageforge-position", position);
    } catch (_) {}
    if (this.container) {
      this.container.setAttribute("data-position", position);
    }
    this._syncSegmentedGroup("[data-setting-position]", position);
    this._syncResizeHandleAria?.();
  },

  /**
   * Toggle text labels on the floating dock buttons.
   *
   * @param {boolean} show
   */
  setShowLabels(show) {
    this.showLabels = Boolean(show);
    try {
      localStorage.setItem(
        "mageforge-show-labels",
        this.showLabels ? "1" : "0",
      );
    } catch (_) {}
    if (this.container) {
      this.container.classList.toggle(
        "mageforge-toolbar--no-labels",
        !this.showLabels,
      );
    }
    this._syncSegmentedGroup(
      "[data-setting-labels]",
      this.showLabels ? "1" : "0",
    );
  },

  _syncSegmentedGroup(selector, activeVal) {
    const group = this.menu?.querySelector(selector);
    if (!group) return;
    group.querySelectorAll(".mageforge-segmented-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.value === activeVal));
    });
  },

  /**
   * Reflect the current theme in the header icon toggle buttons.
   */
  _updateThemeToggle() {
    if (!this._themeToggleGroup) return;
    this._themeToggleGroup
      .querySelectorAll(".mageforge-theme-icon-btn")
      .forEach((btn) => {
        const active = btn.dataset.themeValue === this.currentTheme;
        btn.setAttribute("aria-pressed", String(active));
      });
  },

  /**
   * Show or hide the 1-click Clear Highlights button on the floating dock.
   */
  _updateDockClearState() {
    if (!this.dockClearBtn) return;
    const hasActive =
      this.activeAudits.size > 0 ||
      Boolean(this._inspectorActive) ||
      Boolean(this._inspectorPinned);
    this.dockClearBtn.hidden = !hasActive;
  },
};
