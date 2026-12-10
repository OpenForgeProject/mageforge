/**
 * MageForge DevTools – Unified Dock & Panel DOM Construction
 */

import {
  createLogoSvg,
  generateId,
  detectMagentoPageType,
  ICON_HOME,
  ICON_INSPECTOR,
  ICON_BLOCKS,
  ICON_PROFILER,
  ICON_SETTINGS,
  ICON_SEARCH,
  ICON_CLOSE,
  ICON_DOCK_SIDEBAR,
  ICON_CHECK_CIRCLE,
  ICON_COPY,
  ICON_RESET,
  ICON_GAUGE,
  ICON_THEME_DARK,
  ICON_THEME_LIGHT,
  ICON_THEME_AUTO,
  GROUP_ICONS,
  GAUGE_ARC_LENGTH,
  SCORE_RING_CIRCUMFERENCE,
} from "./constants.js";

export const buildMethods = {
  /**
   * Build and inject the unified DevTools dock and panel into <body>.
   */
  createToolbar() {
    this._groupFilters = {};
    this._blockSearchQuery = "";
    this._blockFilterMode = "all";

    this.container = document.createElement("div");
    this.container.className = "mageforge-toolbar";

    this.menu = this._buildMenu();
    this.container.appendChild(this.menu);

    this.dock = this._buildDock();
    this.container.appendChild(this.dock);

    this._outsideClickHandler = (e) => {
      if (
        this._isResizing ||
        Date.now() < (this._suppressOutsideClickUntil || 0)
      ) {
        return;
      }
      if (
        this.menuOpen &&
        this.panelMode !== "docked" &&
        !this._inspectorActive &&
        !this.container.contains(e.target)
      ) {
        this.closeMenu();
      }
    };
    document.addEventListener("click", this._outsideClickHandler);
    document.body.appendChild(this.container);

    // Populate initial block count & notify Inspector that host container is ready
    this.refreshBlocksList();
    window.dispatchEvent(new CustomEvent("mageforge:toolbar:ready"));
  },

  /**
   * Build the floating obsidian-glass Dock Capsule.
   *
   * @returns {HTMLDivElement}
   */
  _buildDock() {
    const dock = document.createElement("div");
    dock.className = "mageforge-toolbar-dock";

    // 1. Main MageForge Panel Toggle
    this.burgerButton = this._buildBurgerButton();
    dock.appendChild(this.burgerButton);

    const sep = document.createElement("span");
    sep.className = "mageforge-dock-sep";
    sep.setAttribute("aria-hidden", "true");
    dock.appendChild(sep);

    // 2. Slot where mageforgeInspector attaches the Picker button
    this.inspectorSlot = document.createElement("span");
    this.inspectorSlot.dataset.dockInspectorSlot = "1";
    this.inspectorSlot.style.display = "inline-flex";
    dock.appendChild(this.inspectorSlot);

    // 3. Page Blocks Explorer quick button
    const blocksBtn = document.createElement("button");
    blocksBtn.type = "button";
    blocksBtn.className = "mageforge-dock-btn";
    blocksBtn.title = "Explore rendered Magento blocks & templates";
    blocksBtn.setAttribute("aria-label", "Open Magento Block Explorer");
    blocksBtn.innerHTML = `${ICON_BLOCKS}<span class="mageforge-dock-btn-label">Blocks</span>`;
    this._dockBlocksCountEl = document.createElement("span");
    this._dockBlocksCountEl.className = "mageforge-dock-pill";
    this._dockBlocksCountEl.textContent = "0";
    blocksBtn.appendChild(this._dockBlocksCountEl);
    blocksBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.menuOpen && this.activeTab === "blocks") {
        this.closeMenu();
      } else {
        this.openMenu("blocks");
      }
    };
    dock.appendChild(blocksBtn);

    // 4. Health Score quick chip
    const scoreBtn = document.createElement("button");
    scoreBtn.type = "button";
    scoreBtn.className = "mageforge-dock-btn";
    scoreBtn.title = "Page Health Score (click to open Overview)";
    scoreBtn.setAttribute("aria-label", "Open Health Score Overview");
    scoreBtn.innerHTML = ICON_GAUGE;
    this._dockScorePillEl = document.createElement("span");
    this._dockScorePillEl.className = "mageforge-dock-pill";
    this._dockScorePillEl.textContent = "--";
    scoreBtn.appendChild(this._dockScorePillEl);
    scoreBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.menuOpen && this.activeTab === "home") {
        this.runAllAuditsForScore();
      } else {
        this.openMenu("home");
      }
    };
    dock.appendChild(scoreBtn);

    // 5. Quick 1-Click Clear Highlights button (shown when audits or selection active)
    this.dockClearBtn = document.createElement("button");
    this.dockClearBtn.type = "button";
    this.dockClearBtn.className =
      "mageforge-dock-btn mageforge-dock-btn--clear";
    this.dockClearBtn.title = "Clear all active audit highlights & selection";
    this.dockClearBtn.setAttribute(
      "aria-label",
      "Clear all active audit highlights and inspector selection",
    );
    this.dockClearBtn.innerHTML = ICON_RESET;
    this.dockClearBtn.hidden = true;
    this.dockClearBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.resetScore();
      window.dispatchEvent(
        new CustomEvent("mageforge:toolbar:clear-inspector"),
      );
      this._updateDockClearState();
    };
    dock.appendChild(this.dockClearBtn);

    return dock;
  },

  /**
   * Assemble the full DevTools panel.
   *
   * @returns {HTMLDivElement}
   */
  _buildMenu() {
    const menu = document.createElement("div");
    menu.className = "mageforge-toolbar-menu";
    menu.setAttribute("role", "dialog");
    menu.setAttribute("aria-modal", "false");
    menu.setAttribute("aria-label", "MageForge DevTools");
    menu.appendChild(this._buildMenuHeader());
    menu.appendChild(this._buildTabLayout());
    menu.appendChild(this._buildMenuFooter());
    this._attachResizeHandles(menu);
    return menu;
  },

  /**
   * Sticky top bar: Brand + Page/Theme context badges + Layout/Theme/Close actions.
   *
   * @returns {HTMLDivElement}
   */
  _buildMenuHeader() {
    const header = document.createElement("div");
    header.className = "mageforge-toolbar-menu-title";

    const logoWrap = document.createElement("div");
    logoWrap.className = "mageforge-toolbar-menu-logo";
    logoWrap.innerHTML = `${createLogoSvg()}<span class="mageforge-toolbar-menu-title-text">MageForge</span>`;

    const pageBadge = document.createElement("span");
    pageBadge.className = "mageforge-header-badge mageforge-header-badge--page";
    pageBadge.textContent = detectMagentoPageType();
    logoWrap.appendChild(pageBadge);

    const activeTheme = document
      .querySelector(".mageforge-inspector")
      ?.getAttribute("data-active-theme");
    if (activeTheme) {
      const themeBadge = document.createElement("span");
      themeBadge.className = "mageforge-header-badge";
      themeBadge.textContent = activeTheme;
      themeBadge.title = `Active Magento theme: ${activeTheme}`;
      logoWrap.appendChild(themeBadge);
    }

    const actions = document.createElement("div");
    actions.className = "mageforge-toolbar-menu-actions";

    // Docked Sidebar Mode toggle
    this._dockModeBtn = document.createElement("button");
    this._dockModeBtn.type = "button";
    this._dockModeBtn.className = "mageforge-header-icon-btn";
    this._dockModeBtn.innerHTML = ICON_DOCK_SIDEBAR;
    this._dockModeBtn.title = "Dock panel to right side";
    this._dockModeBtn.setAttribute("aria-label", "Toggle docked sidebar mode");
    this._dockModeBtn.setAttribute("aria-pressed", "false");
    this._dockModeBtn.onclick = (e) => {
      e.stopPropagation();
      this.setPanelMode(this.panelMode === "docked" ? "floating" : "docked");
    };
    actions.appendChild(this._dockModeBtn);

    // Colour scheme segmented switcher
    const themeGroup = document.createElement("div");
    themeGroup.className = "mageforge-theme-icon-group";
    themeGroup.setAttribute("role", "group");
    themeGroup.setAttribute("aria-label", "Colour theme");
    [
      ["light", ICON_THEME_LIGHT, "Light theme"],
      ["auto", ICON_THEME_AUTO, "Auto theme"],
      ["dark", ICON_THEME_DARK, "Dark theme"],
    ].forEach(([value, icon, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mageforge-theme-icon-btn";
      btn.dataset.themeValue = value;
      btn.innerHTML = icon;
      btn.setAttribute("aria-label", label);
      btn.title = label;
      btn.setAttribute("aria-pressed", "false");
      btn.onclick = (e) => {
        e.stopPropagation();
        this.setTheme(/** @type {'dark'|'auto'|'light'} */ (value));
      };
      themeGroup.appendChild(btn);
    });
    actions.appendChild(themeGroup);
    this._themeToggleGroup = themeGroup;

    // Close panel button (preserves active page highlights for visual inspection)
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "mageforge-toolbar-menu-close";
    closeBtn.title = "Close panel (Esc)";
    closeBtn.setAttribute("aria-label", "Close MageForge panel");
    closeBtn.innerHTML = ICON_CLOSE;
    closeBtn.onclick = (e) => {
      e.stopPropagation();
      this.closeMenu();
    };
    actions.appendChild(closeBtn);

    header.appendChild(logoWrap);
    header.appendChild(actions);

    this._updateThemeToggle();
    return header;
  },

  /**
   * Two-column layout: left navigation rail + right content panels.
   *
   * @returns {HTMLDivElement}
   */
  _buildTabLayout() {
    const layout = document.createElement("div");
    layout.className = "mageforge-toolbar-tabs";
    layout.appendChild(this._buildTabNav());
    layout.appendChild(this._buildTabPanels());
    return layout;
  },

  /**
   * Left navigation rail ordered top-to-bottom: Workspace -> Audits -> Settings.
   *
   * @returns {HTMLElement}
   */
  _buildTabNav() {
    const nav = document.createElement("nav");
    nav.className = "mageforge-toolbar-tab-nav";
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-label", "MageForge sections");

    const wsLabel = document.createElement("div");
    wsLabel.className = "mageforge-nav-section-label";
    wsLabel.textContent = "Workspace";
    nav.appendChild(wsLabel);

    nav.appendChild(this._buildNavTab("home", ICON_HOME, "Overview", true));
    nav.appendChild(
      this._buildNavTab("inspector", ICON_INSPECTOR, "Inspector"),
    );

    const blocksTab = this._buildNavTab("blocks", ICON_BLOCKS, "Blocks");
    const blocksBadgeSlot = blocksTab.querySelector(".mageforge-tab-badges");
    if (blocksBadgeSlot) {
      const countBadge = document.createElement("span");
      countBadge.className = "mageforge-tab-badge mageforge-tab-badge--neutral";
      countBadge.dataset.type = "count";
      countBadge.style.display = "none";
      blocksBadgeSlot.appendChild(countBadge);
    }
    nav.appendChild(blocksTab);
    nav.appendChild(this._buildNavTab("profiler", ICON_PROFILER, "Profiler"));

    const auditsLabel = document.createElement("div");
    auditsLabel.className = "mageforge-nav-section-label";
    auditsLabel.textContent = "Audits";
    nav.appendChild(auditsLabel);

    this.getAuditGroups().forEach((group) => {
      nav.appendChild(
        this._buildNavTab(group.key, GROUP_ICONS[group.key] ?? "", group.label),
      );
    });

    const spacer = document.createElement("div");
    spacer.className = "mageforge-nav-spacer";
    nav.appendChild(spacer);

    const divider = document.createElement("div");
    divider.className = "mageforge-nav-divider";
    nav.appendChild(divider);

    nav.appendChild(this._buildNavTab("settings", ICON_SETTINGS, "Settings"));

    return nav;
  },

  /**
   * Sync group & global Reset button labels and disabled states.
   */
  _updateResetAllButton() {
    const isMulti = this._isMultiGroupActive();
    const label = isMulti ? "Reset All" : "Reset";
    this.getAuditGroups().forEach((group) => {
      const btn = this[`groupResetButton-${group.key}`];
      if (!btn) return;
      btn.innerHTML = `${ICON_RESET} ${label}`;
      const ariaLabel = isMulti
        ? "Reset all active audits"
        : `Reset ${group.label} audits`;
      btn.setAttribute("aria-label", ariaLabel);
      btn.title = ariaLabel;
      btn.classList.toggle("mageforge-group-reset-btn--all", isMulti);

      const groupHasActive =
        isMulti ||
        this.getAudits().some(
          (a) => a.group === group.key && this.activeAudits.has(a.key),
        );
      btn.classList.toggle(
        "mageforge-group-reset-btn--disabled",
        !groupHasActive,
      );
      btn.disabled = !groupHasActive;
      btn.setAttribute("aria-disabled", String(!groupHasActive));
    });

    if (this.resetButton) {
      const hasAny = this.activeAudits.size > 0;
      this.resetButton.classList.toggle(
        "mageforge-group-reset-btn--disabled",
        !hasAny,
      );
      this.resetButton.disabled = !hasAny;
      this.resetButton.setAttribute("aria-disabled", String(!hasAny));
    }
  },

  /** Returns true when audits from at least 2 different groups are active. */
  _isMultiGroupActive() {
    const activeGroups = new Set(
      this.getAudits()
        .filter((a) => a.group && this.activeAudits.has(a.key))
        .map((a) => a.group),
    );
    return activeGroups.size >= 2;
  },

  /**
   * Build a single navigation rail button.
   *
   * @param {string}  key
   * @param {string}  icon
   * @param {string}  label
   * @param {boolean} [isActive]
   * @returns {HTMLButtonElement}
   */
  _buildNavTab(key, icon, label, isActive = false) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(isActive));
    btn.setAttribute("aria-controls", `mf-tab-panel-${key}`);
    btn.setAttribute("tabindex", isActive ? "0" : "-1");
    btn.className = "mageforge-toolbar-tab-btn";
    if (isActive) btn.classList.add("mageforge-tab-active");
    btn.dataset.tab = key;
    btn.innerHTML = `
      <span class="mageforge-tab-icon" aria-hidden="true">${icon}</span>
      <span class="mageforge-tab-label"></span>
      <span class="mageforge-tab-badges" data-tab-badges-for="${key}">
        <span class="mageforge-tab-badge mageforge-tab-badge--errors" data-type="errors"></span>
        <span class="mageforge-tab-badge mageforge-tab-badge--warnings" data-type="warnings"></span>
      </span>
    `;
    btn.querySelector(".mageforge-tab-label").textContent = label;
    btn.onclick = (e) => {
      e.stopPropagation();
      this.switchTab(key);
    };
    btn.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        this.switchTab(key);
      }
    };
    return btn;
  },

  /**
   * Build all content panels inside the right column.
   *
   * @returns {HTMLDivElement}
   */
  _buildTabPanels() {
    const wrapper = document.createElement("div");
    wrapper.className = "mageforge-toolbar-tab-content";

    const grouped = {};
    const ungrouped = [];
    this.getAudits().forEach((audit) => {
      audit.group
        ? (grouped[audit.group] = grouped[audit.group] || []).push(audit)
        : ungrouped.push(audit);
    });

    // 1. Overview (Home) Panel
    const homePanel = this._buildPanel("home");
    homePanel.classList.add("mageforge-tab-panel-active");
    homePanel.appendChild(
      this._buildPanelHeader(
        "Page Overview",
        "Automated storefront audits & block telemetry",
      ),
    );
    homePanel.appendChild(this._buildHomePanel());
    wrapper.appendChild(homePanel);

    // 2. Unified Element Inspector Panel
    const inspectorPanel = this._buildPanel("inspector");
    inspectorPanel.setAttribute("hidden", "");
    const inspectorHost = document.createElement("div");
    inspectorHost.className = "mageforge-inspector-panel-view";
    inspectorHost.dataset.inspectorHost = "1";
    inspectorPanel.appendChild(inspectorHost);
    wrapper.appendChild(inspectorPanel);

    // 3. Page Block & Template Explorer Panel
    const blocksPanel = this._buildPanel("blocks");
    blocksPanel.setAttribute("hidden", "");
    const blocksHeader = this._buildPanelHeader(
      "Block & Template Explorer",
      "Rendered Magento blocks on this page",
    );
    this._blocksSubtitleEl = blocksHeader.querySelector(
      ".mageforge-tab-panel-subtitle",
    );
    const refreshBlocksBtn = document.createElement("button");
    refreshBlocksBtn.type = "button";
    refreshBlocksBtn.className = "mageforge-btn-secondary";
    refreshBlocksBtn.innerHTML = `${ICON_RESET} Rescan`;
    refreshBlocksBtn.onclick = (e) => {
      e.stopPropagation();
      this.refreshBlocksList();
    };
    blocksHeader
      .querySelector(".mageforge-panel-header-actions")
      .appendChild(refreshBlocksBtn);
    blocksPanel.appendChild(blocksHeader);
    blocksPanel.appendChild(this._buildBlocksPanel());
    wrapper.appendChild(blocksPanel);

    // 3b. Live Main-Thread & Performance Profiler Panel
    const profilerPanel = this._buildPanel("profiler");
    profilerPanel.setAttribute("hidden", "");
    const profilerHeader = this._buildPanelHeader(
      "Main-Thread & Vitals Profiler",
      "TTFB & LCP waterfalls, CLS block culprits, Magento AJAX & Main-Thread LoAF",
    );
    const profilerActions = profilerHeader.querySelector(
      ".mageforge-panel-header-actions",
    );
    const refreshProfBtn = document.createElement("button");
    refreshProfBtn.type = "button";
    refreshProfBtn.className = "mageforge-btn-secondary";
    refreshProfBtn.innerHTML = `${ICON_RESET} Refresh`;
    refreshProfBtn.onclick = (e) => {
      e.stopPropagation();
      this.renderProfilerContent();
    };
    const clearProfBtn = document.createElement("button");
    clearProfBtn.type = "button";
    clearProfBtn.className = "mageforge-btn-secondary";
    clearProfBtn.textContent = "Clear Tasks";
    clearProfBtn.title =
      "Clear recorded tasks & interactions to profile a fresh user action";
    clearProfBtn.onclick = (e) => {
      e.stopPropagation();
      this.clearProfilerRecorded();
    };
    profilerActions.appendChild(refreshProfBtn);
    profilerActions.appendChild(clearProfBtn);
    profilerPanel.appendChild(profilerHeader);
    profilerPanel.appendChild(this._buildProfilerPanel());
    wrapper.appendChild(profilerPanel);

    // 4. Audit Category Panels
    this.getAuditGroups().forEach((group) => {
      const items = grouped[group.key];
      if (!items?.length) return;

      const panel = this._buildPanel(group.key);
      panel.setAttribute("hidden", "");

      const header = this._buildPanelHeader(
        group.label,
        `${items.length} automated ${items.length === 1 ? "check" : "checks"}`,
        group.key,
      );
      const headerActions = header.querySelector(
        ".mageforge-panel-header-actions",
      );

      // Run Group Checks button
      const groupBtn = document.createElement("button");
      groupBtn.type = "button";
      groupBtn.className = "mageforge-group-run-btn";
      groupBtn.dataset.group = group.key;
      groupBtn.innerHTML = `${ICON_CHECK_CIRCLE} Run Check`;
      groupBtn.onclick = (e) => {
        e.stopPropagation();
        this.runGroupAuditsForScore(group.key);
      };
      this[`runGroupButton-${group.key}`] = groupBtn;

      // Reset Group button
      const groupResetBtn = document.createElement("button");
      groupResetBtn.type = "button";
      groupResetBtn.className = "mageforge-group-reset-btn";
      groupResetBtn.setAttribute("aria-label", `Reset ${group.label} audits`);
      groupResetBtn.title = `Reset ${group.label} audits`;
      groupResetBtn.innerHTML = `${ICON_RESET} Reset`;
      groupResetBtn.onclick = (e) => {
        e.stopPropagation();
        if (groupResetBtn.disabled) return;
        if (this._isMultiGroupActive()) {
          this.resetScore();
        } else {
          this.resetGroupAudits(group.key);
        }
      };
      this[`groupResetButton-${group.key}`] = groupResetBtn;

      headerActions.appendChild(groupBtn);
      headerActions.appendChild(groupResetBtn);
      headerActions.appendChild(this._buildScoreWidget());
      panel.appendChild(header);

      // Category search + Issues-only filter bar
      panel.appendChild(this._buildAuditFilterBar(group.key));

      const body = document.createElement("div");
      body.className = "mageforge-tab-panel-body";

      items.forEach((audit) => {
        body.appendChild(
          this.createMenuItem(
            audit.key,
            audit.icon,
            audit.label,
            audit.description,
            () => this.runAudit(audit.key),
            group.key,
          ),
        );
      });

      if (items.length < 6) {
        const featureBtn = document.createElement("a");
        featureBtn.href =
          "https://github.com/OpenForgeProject/mageforge/issues/new?labels=enhancement&template=feature_request.yml&title=%5BAudit+Request%5D+";
        featureBtn.target = "_blank";
        featureBtn.rel = "noopener noreferrer";
        featureBtn.className = "mageforge-feature-request-btn";
        featureBtn.textContent = "+ Suggest an Audit Check";
        body.appendChild(featureBtn);
      }

      panel.appendChild(body);
      wrapper.appendChild(panel);
    });

    // Ungrouped audits fallback
    if (ungrouped.length > 0) {
      const panel = this._buildPanel("ungrouped");
      panel.setAttribute("hidden", "");
      ungrouped.forEach((audit) => {
        panel.appendChild(
          this.createMenuItem(
            audit.key,
            audit.icon,
            audit.label,
            audit.description,
            () => this.runAudit(audit.key),
          ),
        );
      });
      wrapper.appendChild(panel);
    }

    // 5. Unified Settings Panel
    const settingsPanel = this._buildPanel("settings");
    settingsPanel.setAttribute("hidden", "");
    settingsPanel.appendChild(
      this._buildPanelHeader(
        "Settings",
        "Preferences are persisted locally in your browser",
      ),
    );
    settingsPanel.appendChild(this._buildSettingsPanel());
    wrapper.appendChild(settingsPanel);

    return wrapper;
  },

  /**
   * Build search & "Issues only" filter bar for an audit category panel.
   *
   * @param {string} groupKey
   * @returns {HTMLDivElement}
   */
  _buildAuditFilterBar(groupKey) {
    this._groupFilters[groupKey] = { query: "", issuesOnly: false };

    const bar = document.createElement("div");
    bar.className = "mageforge-filter-bar";

    const searchBox = document.createElement("div");
    searchBox.className = "mageforge-search-box";

    const icon = document.createElement("span");
    icon.className = "mageforge-search-icon";
    icon.innerHTML = ICON_SEARCH;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "mageforge-search-input";
    input.placeholder = "Filter checks…";
    input.setAttribute("aria-label", "Filter checks in this category");

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "mageforge-search-clear";
    clearBtn.innerHTML = ICON_CLOSE;
    clearBtn.setAttribute("aria-label", "Clear check filter");
    clearBtn.hidden = true;

    input.addEventListener("input", () => {
      this._groupFilters[groupKey].query = input.value.trim().toLowerCase();
      clearBtn.hidden = !this._groupFilters[groupKey].query;
      this._applyGroupAuditFilter(groupKey);
    });

    clearBtn.onclick = (e) => {
      e.stopPropagation();
      input.value = "";
      this._groupFilters[groupKey].query = "";
      clearBtn.hidden = true;
      this._applyGroupAuditFilter(groupKey);
      input.focus();
    };

    searchBox.appendChild(icon);
    searchBox.appendChild(input);
    searchBox.appendChild(clearBtn);
    bar.appendChild(searchBox);

    const issuesBtn = document.createElement("button");
    issuesBtn.type = "button";
    issuesBtn.className = "mageforge-filter-pill";
    issuesBtn.textContent = "Issues only";
    issuesBtn.onclick = (e) => {
      e.stopPropagation();
      const next = !this._groupFilters[groupKey].issuesOnly;
      this._groupFilters[groupKey].issuesOnly = next;
      issuesBtn.classList.toggle("is-active", next);
      this._applyGroupAuditFilter(groupKey);
    };
    bar.appendChild(issuesBtn);

    return bar;
  },

  /**
   * Filter audit rows inside a category panel by query and/or active issue state.
   *
   * @param {string} groupKey
   */
  _applyGroupAuditFilter(groupKey) {
    const panel = this.menu?.querySelector(`[data-panel="${groupKey}"]`);
    if (!panel) return;
    const state = this._groupFilters?.[groupKey] || {
      query: "",
      issuesOnly: false,
    };

    panel.querySelectorAll(".mageforge-toolbar-menu-item").forEach((item) => {
      const label =
        item
          .querySelector(".mageforge-toolbar-menu-label")
          ?.textContent?.toLowerCase() || "";
      const desc =
        item
          .querySelector(".mageforge-toolbar-menu-desc")
          ?.textContent?.toLowerCase() || "";
      const matchesQuery =
        !state.query ||
        label.includes(state.query) ||
        desc.includes(state.query);
      const hasIssue =
        item.classList.contains("mageforge-active--error") ||
        item.classList.contains("mageforge-active--warning");
      const matchesIssue = !state.issuesOnly || hasIssue;
      item.hidden = !(matchesQuery && matchesIssue);
    });
  },

  /**
   * Create a bare panel shell.
   *
   * @param {string} key
   * @returns {HTMLDivElement}
   */
  _buildPanel(key) {
    const panel = document.createElement("div");
    panel.className = "mageforge-toolbar-tab-panel";
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("id", `mf-tab-panel-${key}`);
    panel.dataset.panel = key;
    return panel;
  },

  /**
   * Panel header bar: title + optional subtitle on the left, actions slot on the right.
   *
   * @param {string}  title
   * @param {string}  [subtitle]
   * @param {string}  [groupKey]
   * @returns {HTMLDivElement}
   */
  _buildPanelHeader(title, subtitle = "", groupKey = "") {
    const header = document.createElement("div");
    header.className = "mageforge-tab-panel-header";
    if (groupKey) header.dataset.group = groupKey;

    const titleGroup = document.createElement("div");
    titleGroup.className = "mageforge-tab-panel-title-group";

    const titleEl = document.createElement("h2");
    titleEl.className = "mageforge-tab-panel-title";
    titleEl.textContent = title;
    titleGroup.appendChild(titleEl);

    if (subtitle) {
      const subEl = document.createElement("span");
      subEl.className = "mageforge-tab-panel-subtitle";
      subEl.textContent = subtitle;
      titleGroup.appendChild(subEl);
    }

    const actions = document.createElement("div");
    actions.className = "mageforge-panel-header-actions";

    header.appendChild(titleGroup);
    header.appendChild(actions);

    return header;
  },

  /**
   * Compact circular score ring shown in audit category headers.
   *
   * @returns {HTMLDivElement}
   */
  _buildScoreWidget() {
    const gradId = generateId("sg");
    const widget = document.createElement("div");
    widget.className = "mageforge-score-widget";
    widget.innerHTML = `
      <svg width="40" height="40" viewBox="0 0 44 44" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="var(--mageforge-color-red)"></stop>
            <stop offset="50%" stop-color="var(--mageforge-color-amber)"></stop>
            <stop offset="100%" stop-color="var(--mageforge-color-green)"></stop>
          </linearGradient>
        </defs>
        <circle cx="22" cy="22" r="18" fill="none" stroke="var(--mageforge-border-color)" stroke-width="4"></circle>
        <circle cx="22" cy="22" r="18" fill="none" stroke="url(#${gradId})" stroke-width="4"
                stroke-dasharray="0 ${SCORE_RING_CIRCUMFERENCE}" stroke-linecap="round"
                transform="rotate(-90 22 22)" class="mageforge-score-ring"></circle>
      </svg>
      <div class="mageforge-score-overlay">
        <div class="mageforge-score-value">
          <span class="mageforge-score-number">--</span><span class="mageforge-score-denom">/100</span>
        </div>
      </div>
    `;
    return widget;
  },

  /**
   * Build the Overview (Home) panel content.
   *
   * @returns {HTMLDivElement}
   */
  _buildHomePanel() {
    const panel = document.createElement("div");
    panel.className = "mageforge-home-panel";

    // Hero card: Gauge + Run Full Check + Reset
    const hero = document.createElement("div");
    hero.className = "mageforge-overview-hero";

    const gradId = generateId("gauge");
    const gaugeWrap = document.createElement("div");
    gaugeWrap.className = "mageforge-toolbar-health-wrapper";
    gaugeWrap.innerHTML = `
      <svg viewBox="0 0 120 70" class="mageforge-toolbar-health-gauge" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="var(--mageforge-color-red)"></stop>
            <stop offset="50%" stop-color="var(--mageforge-color-amber)"></stop>
            <stop offset="100%" stop-color="var(--mageforge-color-green)"></stop>
          </linearGradient>
        </defs>
        <path d="M 10 65 A 50 50 0 0 1 110 65"
              fill="none" stroke="var(--mageforge-border-color)" stroke-width="10" stroke-linecap="round"></path>
        <path d="M 10 65 A 50 50 0 0 1 110 65"
              fill="none" stroke="url(#${gradId})" stroke-width="10" stroke-linecap="round"
              stroke-dasharray="0 ${GAUGE_ARC_LENGTH}" class="mageforge-health-gauge-progress"></path>
        <line class="mageforge-health-gauge-needle"
              x1="60" y1="65" x2="60" y2="20"
              stroke-width="2" stroke-linecap="round" opacity="0"></line>
        <circle cx="60" cy="65" r="4" class="mageforge-health-gauge-hub"></circle>
      </svg>
      <div class="mageforge-toolbar-health-score-text">
        <div class="mageforge-toolbar-health-score-value">
          <span class="mageforge-toolbar-health-score-number">--</span><span class="mageforge-toolbar-health-score-max">/100</span>
        </div>
        <div class="mageforge-toolbar-health-score-label">Health Score</div>
      </div>
    `;

    const heroActions = document.createElement("div");
    heroActions.className = "mageforge-overview-hero-actions";

    const heroDesc = document.createElement("p");
    heroDesc.className = "mageforge-overview-hero-desc";
    heroDesc.textContent =
      "Run all 27 accessibility, SEO, performance, HTML quality & schema checks across the current DOM.";

    const btnRow = document.createElement("div");
    btnRow.className = "mageforge-overview-hero-btns";

    this.runAllButton = document.createElement("button");
    this.runAllButton.type = "button";
    this.runAllButton.className = "mageforge-group-run-btn";
    this.runAllButton.innerHTML = `${ICON_CHECK_CIRCLE} Run Full Check`;
    this.runAllButton.onclick = (e) => {
      e.stopPropagation();
      this.runAllAuditsForScore();
    };

    this.resetButton = document.createElement("button");
    this.resetButton.type = "button";
    this.resetButton.className = "mageforge-group-reset-btn";
    this.resetButton.title = "Reset score and deactivate all audits";
    this.resetButton.setAttribute(
      "aria-label",
      "Reset score and deactivate all audits",
    );
    this.resetButton.innerHTML = `${ICON_RESET} Reset`;
    this.resetButton.onclick = (e) => {
      e.stopPropagation();
      if (!this.resetButton.disabled) {
        this.resetScore();
      }
    };

    btnRow.appendChild(this.runAllButton);
    btnRow.appendChild(this.resetButton);
    heroActions.appendChild(heroDesc);
    heroActions.appendChild(btnRow);

    hero.appendChild(gaugeWrap);
    hero.appendChild(heroActions);
    panel.appendChild(hero);

    panel.appendChild(this._buildPageContext());
    panel.appendChild(this._buildQuickStats());

    // Clickable Category Score Breakdown
    const catHeading = document.createElement("p");
    catHeading.className = "mageforge-section-heading";
    catHeading.textContent = "Audit Categories";
    panel.appendChild(catHeading);

    const categories = document.createElement("div");
    categories.className = "mageforge-dashboard-categories";
    this.getAuditGroups().forEach((group) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "mageforge-dashboard-category";
      card.style.setProperty(
        "--category-color",
        `var(--mageforge-group-color-${group.key})`,
      );
      card.innerHTML = `
        <span class="mageforge-dashboard-category-label"></span>
        <span class="mageforge-dashboard-category-score" data-dashboard-group-score="${group.key}">--</span>
      `;
      card.querySelector(".mageforge-dashboard-category-label").textContent =
        group.label;
      card.onclick = (e) => {
        e.stopPropagation();
        this.switchTab(group.key);
      };
      categories.appendChild(card);
    });
    panel.appendChild(categories);

    // Issues list populated dynamically by updateDashboardIssues()
    this.dashboardIssuesEl = document.createElement("div");
    this.dashboardIssuesEl.className = "mageforge-dashboard-issues";
    panel.appendChild(this.dashboardIssuesEl);

    return panel;
  },

  _buildPageContext() {
    const pageType = detectMagentoPageType();
    const rawTitle = document.title.split(" - ")[0].trim();
    const title =
      rawTitle.length > 42 ? rawTitle.slice(0, 40) + "\u2026" : rawTitle;
    const path = location.pathname.replace(/\/+$/, "") || "/";
    const displayPath = path.length > 36 ? "\u2026" + path.slice(-34) : path;

    const el = document.createElement("div");
    el.className = "mageforge-page-context";

    const typeBadge = document.createElement("span");
    typeBadge.className = "mageforge-page-context-type";
    typeBadge.textContent = pageType;

    const titleEl = document.createElement("span");
    titleEl.className = "mageforge-page-context-title";
    titleEl.textContent = title || "(untitled page)";
    titleEl.title = document.title;

    const urlEl = document.createElement("span");
    urlEl.className = "mageforge-page-context-url";
    urlEl.textContent = displayPath;
    urlEl.title = path;

    el.appendChild(typeBadge);
    el.appendChild(titleEl);
    el.appendChild(urlEl);
    return el;
  },

  _buildQuickStats() {
    const allImgs = [...document.querySelectorAll("img")].filter(
      (img) => !img.closest(".mageforge-toolbar, .mageforge-inspector"),
    );
    const imgNoAlt = allImgs.filter(
      (img) => img.getAttribute("alt") === null,
    ).length;
    const imgNoLazy = allImgs.filter(
      (img) => !img.getAttribute("loading"),
    ).length;
    const extScripts = document.querySelectorAll("script[src]").length;
    const inlineScripts = document.querySelectorAll("script:not([src])").length;
    const stylesheets = document.querySelectorAll(
      'link[rel="stylesheet"]',
    ).length;
    const blocksCount = document.querySelectorAll("[data-mageforge-id]").length;

    const el = document.createElement("div");
    el.className = "mageforge-quick-stats";

    const heading = document.createElement("p");
    heading.className = "mageforge-section-heading";
    heading.textContent = "DOM Telemetry";
    el.appendChild(heading);

    const grid = document.createElement("div");
    grid.className = "mageforge-quick-stats-grid";

    const items = [
      {
        value: blocksCount,
        label: "Blocks",
        sub: "Magento hints",
        warn: false,
      },
      {
        value: allImgs.length,
        label: "Images",
        sub:
          imgNoAlt > 0
            ? `${imgNoAlt} missing alt`
            : imgNoLazy > 0
              ? `${imgNoLazy} eager`
              : "all valid",
        warn: imgNoAlt > 0,
      },
      {
        value: extScripts,
        label: "Scripts",
        sub: `${inlineScripts} inline`,
        warn: false,
      },
      {
        value: stylesheets,
        label: "Stylesheets",
        sub: "linked CSS",
        warn: false,
      },
    ];

    items.forEach(({ value, label, sub, warn }) => {
      const item = document.createElement("div");
      item.className = "mageforge-quick-stat";

      const valueEl = document.createElement("span");
      valueEl.className = `mageforge-quick-stat-value${
        warn ? " mageforge-quick-stat-value--warn" : ""
      }`;
      valueEl.textContent = String(value);

      const labelEl = document.createElement("span");
      labelEl.className = "mageforge-quick-stat-label";
      labelEl.textContent = label;

      item.appendChild(valueEl);
      item.appendChild(labelEl);

      if (sub !== null) {
        const subEl = document.createElement("span");
        subEl.className = `mageforge-quick-stat-sub${
          warn ? " mageforge-quick-stat-sub--warn" : ""
        }`;
        subEl.textContent = sub;
        item.appendChild(subEl);
      }

      grid.appendChild(item);
    });

    el.appendChild(grid);
    return el;
  },

  /**
   * Footer row: Attribution + Segmented Export controls (Copy / JSON / MD / TXT).
   *
   * @returns {HTMLDivElement}
   */
  _buildMenuFooter() {
    const footer = document.createElement("div");
    footer.className = "mageforge-toolbar-menu-footer";

    const footerRow = document.createElement("div");
    footerRow.className = "mageforge-footer-toolbar-row";

    const credit = document.createElement("div");
    credit.className = "mageforge-toolbar-menu-credit";
    credit.innerHTML =
      '<a href="https://github.com/OpenForgeProject/mageforge" target="_blank" rel="noopener noreferrer" class="mageforge-toolbar-menu-credit-link">MageForge</a><span>·</span><a href="https://openforgeproject.github.io/mageforge/" target="_blank" rel="noopener noreferrer" class="mageforge-toolbar-menu-credit-link">Website</a><span>·</span><a href="https://github.com/OpenForgeProject/mageforge/issues/new" target="_blank" rel="noopener noreferrer" class="mageforge-toolbar-menu-credit-link">Feedback</a>';
    footerRow.appendChild(credit);

    this._exportBtnRow = document.createElement("div");
    this._exportBtnRow.className = "mageforge-segmented-toggle";
    this._exportBtnRow.setAttribute("role", "group");
    this._exportBtnRow.setAttribute("aria-label", "Export audit report");
    const exportLabel = document.createElement("span");
    exportLabel.className = "mageforge-footer-toolbar-label";
    exportLabel.textContent = "Export";
    this._exportBtnRow.appendChild(exportLabel);

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className =
      "mageforge-segmented-btn mageforge-export-copy-btn mageforge-export-btn--disabled";
    copyBtn.dataset.exportAction = "copy";
    copyBtn.disabled = true;
    copyBtn.setAttribute(
      "aria-label",
      "Copy AI-optimised Markdown report to clipboard",
    );
    copyBtn.title = "Copy AI-optimised Markdown report to clipboard";
    copyBtn.innerHTML = `${ICON_COPY}<span>Copy</span>`;
    copyBtn.onclick = (e) => {
      e.stopPropagation();
      this.copyFindingsToClipboard(copyBtn);
    };
    this._exportBtnRow.appendChild(copyBtn);

    const sep = document.createElement("span");
    sep.className = "mageforge-segmented-sep";
    sep.setAttribute("aria-hidden", "true");
    this._exportBtnRow.appendChild(sep);

    [
      ["json", "JSON"],
      ["md", "MD"],
      ["txt", "TXT"],
    ].forEach(([fmt, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mageforge-segmented-btn mageforge-export-btn--disabled";
      btn.dataset.exportFormat = fmt;
      btn.textContent = label;
      btn.disabled = true;
      btn.setAttribute("aria-label", `Export findings as ${label}`);
      btn.title = `Export findings as ${label}`;
      btn.onclick = (e) => {
        e.stopPropagation();
        this.exportFindings(fmt);
      };
      this._exportBtnRow.appendChild(btn);
    });
    footerRow.appendChild(this._exportBtnRow);

    this._exportStatusEl = document.createElement("span");
    this._exportStatusEl.className = "mageforge-sr-only";
    this._exportStatusEl.setAttribute("role", "status");
    this._exportStatusEl.setAttribute("aria-live", "polite");
    this._exportStatusEl.setAttribute("aria-atomic", "true");
    footerRow.appendChild(this._exportStatusEl);

    footer.appendChild(footerRow);
    this._updateResetAllButton();

    return footer;
  },

  /**
   * Build the persistent MageForge Dock trigger button.
   *
   * @returns {HTMLButtonElement}
   */
  _buildBurgerButton() {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mageforge-toolbar-burger";
    btn.title = "Open MageForge DevTools";
    btn.setAttribute("aria-label", "Open MageForge DevTools");
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = `
      <span class="mageforge-toolbar-burger-logo">${createLogoSvg()}</span>
      <span class="mageforge-toolbar-burger-label">MageForge</span>
    `;
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleMenu();
    };
    return btn;
  },

  /**
   * Activate a tab and show its panel; hide all others.
   *
   * @param {string} key
   */
  switchTab(key) {
    this.activeTab = key;
    if (!this.menu) return;

    if (key === "blocks") {
      this.refreshBlocksList();
    } else if (key === "profiler") {
      this.renderProfilerContent();
    } else if (key === "settings") {
      this.refreshSettingsIdeCard();
    }

    this.menu.querySelectorAll(".mageforge-toolbar-tab-btn").forEach((btn) => {
      const active = btn.dataset.tab === key;
      btn.classList.toggle("mageforge-tab-active", active);
      btn.setAttribute("aria-selected", String(active));
      btn.setAttribute("tabindex", active ? "0" : "-1");
    });

    this.menu
      .querySelectorAll(".mageforge-toolbar-tab-panel")
      .forEach((panel) => {
        const active = panel.dataset.panel === key;
        panel.classList.toggle("mageforge-tab-panel-active", active);
        active
          ? panel.removeAttribute("hidden")
          : panel.setAttribute("hidden", "");
      });
  },
};
