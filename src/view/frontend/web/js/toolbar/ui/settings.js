/**
 * MageForge DevTools – Unified Settings Panel
 *
 * Centralises appearance, dock layout, panel mode, button labels, target
 * override theme, IDE / container host-path mappings, and keyboard shortcuts.
 */

const IDE_STORAGE_KEY = "mageforge_inspector_ide_settings";
const THEME_STORAGE_KEY = "mageforge_inspector_target_theme";

const EDITOR_OPTIONS = [
  ["phpstorm", "PhpStorm"],
  ["vscode", "VS Code"],
  ["cursor", "Cursor"],
  ["zed", "Zed"],
  ["sublime", "Sublime Text"],
  ["custom", "Custom URL"],
];

export const settingsMethods = {
  /**
   * Build the Settings panel content.
   *
   * @returns {HTMLDivElement}
   */
  _buildSettingsPanel() {
    const body = document.createElement("div");
    body.className = "mageforge-tab-panel-body";

    const grid = document.createElement("div");
    grid.className = "mageforge-settings-grid";

    grid.appendChild(this._buildAppearanceSettingsCard());
    grid.appendChild(this._buildIdeSettingsCard());
    grid.appendChild(this._buildShortcutsSettingsCard());

    body.appendChild(grid);
    return body;
  },

  _buildAppearanceSettingsCard() {
    const card = document.createElement("div");
    card.className = "mageforge-settings-card";

    const heading = document.createElement("p");
    heading.className = "mageforge-section-heading";
    heading.textContent = "Appearance & Layout";
    card.appendChild(heading);

    // Panel Mode: Floating Popover vs Docked Sidebar
    card.appendChild(
      this._createSegmentedSettingRow(
        "Panel Layout",
        "Choose between a floating popover or a docked right-side drawer",
        [
          ["floating", "Floating"],
          ["docked", "Right Drawer"],
        ],
        () => this.panelMode || "floating",
        (val) => this.setPanelMode(val),
        "data-setting-panel-mode",
      ),
    );

    // Dock Position
    card.appendChild(
      this._createSegmentedSettingRow(
        "Dock Corner",
        "Screen corner for the floating MageForge dock capsule",
        [
          ["bottom-left", "Bottom L"],
          ["bottom-right", "Bottom R"],
          ["top-left", "Top L"],
          ["top-right", "Top R"],
        ],
        () => this.currentPosition || "bottom-left",
        (val) => this.setDockPosition(val),
        "data-setting-position",
      ),
    );

    // Dock Labels
    card.appendChild(
      this._createSegmentedSettingRow(
        "Dock Labels",
        "Display text labels next to icons on the floating dock",
        [
          ["1", "Labels + Icons"],
          ["0", "Compact Icons"],
        ],
        () => (this.showLabels ? "1" : "0"),
        (val) => this.setShowLabels(val === "1"),
        "data-setting-labels",
      ),
    );

    return card;
  },

  _createSegmentedSettingRow(
    title,
    desc,
    options,
    getCurrent,
    onSelect,
    groupAttr,
  ) {
    const row = document.createElement("div");
    row.className = "mageforge-settings-row";

    const info = document.createElement("div");
    info.className = "mageforge-settings-row-info";
    const t = document.createElement("span");
    t.className = "mageforge-settings-row-title";
    t.textContent = title;
    const d = document.createElement("span");
    d.className = "mageforge-settings-row-desc";
    d.textContent = desc;
    info.appendChild(t);
    info.appendChild(d);

    const seg = document.createElement("div");
    seg.className = "mageforge-segmented-toggle";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", title);
    seg.setAttribute(groupAttr, "1");

    const currentVal = getCurrent();
    options.forEach(([value, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mageforge-segmented-btn";
      btn.dataset.value = value;
      btn.textContent = label;
      btn.setAttribute("aria-pressed", String(value === currentVal));
      btn.onclick = (e) => {
        e.stopPropagation();
        onSelect(value);
      };
      seg.appendChild(btn);
    });

    row.appendChild(info);
    row.appendChild(seg);
    return row;
  },

  _buildIdeSettingsCard() {
    const card = document.createElement("div");
    card.className = "mageforge-settings-card";
    this._settingsIdeCard = card;
    this.refreshSettingsIdeCard();
    return card;
  },

  /**
   * Render / sync the IDE & Override configuration form inside Settings.
   */
  refreshSettingsIdeCard() {
    const card = this._settingsIdeCard;
    if (!card) return;
    card.innerHTML = "";

    const heading = document.createElement("p");
    heading.className = "mageforge-section-heading";
    heading.textContent = "IDE & 1-Click Template Override";
    card.appendChild(heading);

    const inspectorRoot = document.querySelector(".mageforge-inspector");
    const serverRoot = (
      inspectorRoot?.getAttribute("data-magento-root") || ""
    ).replace(/\/+$/, "");
    let themes = [];
    try {
      themes = JSON.parse(inspectorRoot?.getAttribute("data-themes") || "[]");
    } catch (_) {
      themes = [];
    }
    const activeTheme = inspectorRoot?.getAttribute("data-active-theme") || "";

    // Load saved IDE settings
    let ideSettings = {
      editor: "phpstorm",
      hostRoot: "",
      externalMappings: "",
      customUrlPattern: "phpstorm://open?file={file}&line={line}",
    };
    try {
      const raw = JSON.parse(localStorage.getItem(IDE_STORAGE_KEY) || "null");
      if (raw && typeof raw === "object") {
        ideSettings = { ...ideSettings, ...raw };
      }
    } catch (_) {}

    const editableThemes = Array.isArray(themes)
      ? themes.filter((t) => t.editable)
      : [];
    let selectedTheme = "";
    try {
      selectedTheme = sessionStorage.getItem(THEME_STORAGE_KEY) || "";
    } catch (_) {}
    if (
      !selectedTheme ||
      !editableThemes.some((t) => t.code === selectedTheme)
    ) {
      selectedTheme = editableThemes.some((t) => t.code === activeTheme)
        ? activeTheme
        : editableThemes[0]?.code || "";
    }

    // Target Override Theme field
    if (themes.length > 0) {
      const themeField = document.createElement("div");
      themeField.className = "mageforge-ide-field";
      const themeLabel = document.createElement("label");
      themeLabel.className = "mageforge-ide-label";
      themeLabel.htmlFor = "mf-settings-override-theme";
      themeLabel.textContent = "Default Target Theme for 1-Click Overrides";

      const themeSelect = document.createElement("select");
      themeSelect.id = "mf-settings-override-theme";
      themeSelect.className = "mageforge-ide-select";
      themeSelect.setAttribute("aria-label", "Default Target Theme");

      if (editableThemes.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "No editable app/design theme registered";
        themeSelect.appendChild(opt);
      }
      themes.forEach((t) => {
        const opt = document.createElement("option");
        opt.value = t.code;
        if (!t.editable) {
          opt.textContent = `${t.code} (vendor — read-only)`;
          opt.disabled = true;
        } else {
          opt.textContent =
            t.code === activeTheme ? `${t.code} (active)` : t.code;
          opt.selected = t.code === selectedTheme;
        }
        themeSelect.appendChild(opt);
      });

      themeSelect.onchange = () => {
        try {
          sessionStorage.setItem(THEME_STORAGE_KEY, themeSelect.value);
        } catch (_) {}
        window.dispatchEvent(
          new CustomEvent("mageforge:toolbar:ide-settings-updated"),
        );
      };

      themeField.appendChild(themeLabel);
      themeField.appendChild(themeSelect);
      card.appendChild(themeField);
    }

    // Editor Select
    const editorField = document.createElement("div");
    editorField.className = "mageforge-ide-field";
    const editorLabel = document.createElement("label");
    editorLabel.className = "mageforge-ide-label";
    editorLabel.htmlFor = "mf-settings-ide-editor";
    editorLabel.textContent = "Editor / IDE";

    const editorSelect = document.createElement("select");
    editorSelect.id = "mf-settings-ide-editor";
    editorSelect.className = "mageforge-ide-select";
    editorSelect.setAttribute("aria-label", "Editor / IDE");
    EDITOR_OPTIONS.forEach(([key, label]) => {
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent = label;
      opt.selected = key === ideSettings.editor;
      editorSelect.appendChild(opt);
    });
    editorField.appendChild(editorLabel);
    editorField.appendChild(editorSelect);
    card.appendChild(editorField);

    // Host Root Path
    const hostField = document.createElement("div");
    hostField.className = "mageforge-ide-field";
    const hostLabel = document.createElement("label");
    hostLabel.className = "mageforge-ide-label";
    hostLabel.htmlFor = "mf-settings-host-root";
    hostLabel.textContent = "Host Magento Root Path (Docker / DDEV / Warden)";
    const hostInput = document.createElement("input");
    hostInput.id = "mf-settings-host-root";
    hostInput.type = "text";
    hostInput.className = "mageforge-ide-input";
    hostInput.value = ideSettings.hostRoot || "";
    hostInput.placeholder = "e.g. /Users/you/projects/shop/magento";
    const hostHint = document.createElement("div");
    hostHint.className = "mageforge-ide-hint";
    hostHint.textContent = serverRoot
      ? `Detected Server BP: ${serverRoot}`
      : "Absolute path to your Magento root directory on your host machine.";
    hostField.appendChild(hostLabel);
    hostField.appendChild(hostInput);
    hostField.appendChild(hostHint);
    card.appendChild(hostField);

    // External Container Mappings
    const extField = document.createElement("div");
    extField.className = "mageforge-ide-field";
    const extLabel = document.createElement("label");
    extLabel.className = "mageforge-ide-label";
    extLabel.htmlFor = "mf-settings-ext-map";
    extLabel.textContent = "External Container Path Mappings (optional)";
    const extInput = document.createElement("input");
    extInput.id = "mf-settings-ext-map";
    extInput.type = "text";
    extInput.className = "mageforge-ide-input";
    extInput.value = ideSettings.externalMappings || "";
    extInput.placeholder = "/var/www/packages=/Users/you/packages";
    extField.appendChild(extLabel);
    extField.appendChild(extInput);
    card.appendChild(extField);

    // Custom Pattern
    const customField = document.createElement("div");
    customField.className = "mageforge-ide-field";
    customField.style.display =
      ideSettings.editor === "custom" ? "block" : "none";
    const customLabel = document.createElement("label");
    customLabel.className = "mageforge-ide-label";
    customLabel.htmlFor = "mf-settings-custom-url";
    customLabel.textContent =
      "Custom URL Pattern ({file}, {relativeFile}, {line})";
    const customInput = document.createElement("input");
    customInput.id = "mf-settings-custom-url";
    customInput.type = "text";
    customInput.className = "mageforge-ide-input";
    customInput.value =
      ideSettings.customUrlPattern || "phpstorm://open?file={file}&line={line}";
    customField.appendChild(customLabel);
    customField.appendChild(customInput);
    card.appendChild(customField);

    editorSelect.onchange = () => {
      customField.style.display =
        editorSelect.value === "custom" ? "block" : "none";
    };

    const statusMsg = document.createElement("div");
    statusMsg.className = "mageforge-ide-status mageforge-ide-status--success";
    statusMsg.hidden = true;

    const actions = document.createElement("div");
    actions.className = "mageforge-ide-settings-actions";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "mageforge-ide-btn mageforge-ide-btn--save";
    saveBtn.textContent = "Save IDE Settings";
    saveBtn.onclick = (e) => {
      e.stopPropagation();
      const payload = {
        editor: editorSelect.value,
        hostRoot: hostInput.value.trim().replace(/[\\/]+$/, ""),
        externalMappings: extInput.value.trim(),
        customUrlPattern:
          customInput.value.trim() || "phpstorm://open?file={file}&line={line}",
      };
      try {
        localStorage.setItem(IDE_STORAGE_KEY, JSON.stringify(payload));
      } catch (_) {}
      window.dispatchEvent(
        new CustomEvent("mageforge:toolbar:ide-settings-updated"),
      );
      statusMsg.textContent = "IDE preferences saved in browser.";
      statusMsg.hidden = false;
      setTimeout(() => {
        statusMsg.hidden = true;
      }, 2200);
    };
    actions.appendChild(saveBtn);
    card.appendChild(actions);
    card.appendChild(statusMsg);
  },

  _buildShortcutsSettingsCard() {
    const card = document.createElement("div");
    card.className = "mageforge-settings-card";

    const heading = document.createElement("p");
    heading.className = "mageforge-section-heading";
    heading.textContent = "Keyboard Shortcuts";
    card.appendChild(heading);

    const inspectorRoot = document.querySelector(".mageforge-inspector");
    const inspectorShortcut =
      inspectorRoot?.getAttribute("data-shortcut") || "Ctrl+Shift+I";
    const toolbarShortcut =
      this.$el?.getAttribute("data-shortcut") || "Ctrl+Shift+A";

    [
      ["Toggle Element Inspector", inspectorShortcut],
      ["Toggle All Page Audits", toolbarShortcut],
      ["Step Parent / Child Block (while inspecting)", "↑ / ↓"],
      ["Cancel Picker / Close Panel", "Esc"],
    ].forEach(([label, keys]) => {
      const row = document.createElement("div");
      row.className = "mageforge-settings-row";
      const l = document.createElement("span");
      l.className = "mageforge-settings-row-desc";
      l.textContent = label;
      const k = document.createElement("kbd");
      k.className = "mageforge-kbd";
      k.textContent = keys;
      row.appendChild(l);
      row.appendChild(k);
      card.appendChild(row);
    });

    return card;
  },
};
