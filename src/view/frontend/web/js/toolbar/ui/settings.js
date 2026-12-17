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

function parseJsonSafe(raw, fallback) {
  try {
    const parsed = JSON.parse(raw || "null");
    return parsed ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function readInspectorEnvironment() {
  const inspectorRoot = document.querySelector(".mageforge-inspector");
  const serverRoot = (
    inspectorRoot?.getAttribute("data-magento-root") || ""
  ).replace(/\/+$/, "");
  const detectedHostRoot = (
    inspectorRoot?.getAttribute("data-detected-host-root") || ""
  ).replace(/\/+$/, "");
  const detectedExternalMappings = (
    inspectorRoot?.getAttribute("data-detected-external-mappings") || ""
  ).trim();
  const rawThemes = parseJsonSafe(
    inspectorRoot?.getAttribute("data-themes"),
    [],
  );
  const themes = Array.isArray(rawThemes) ? rawThemes : [];
  const activeTheme = inspectorRoot?.getAttribute("data-active-theme") || "";
  return {
    serverRoot,
    detectedHostRoot,
    detectedExternalMappings,
    themes,
    activeTheme,
  };
}

function loadStoredIdePrefs(
  detectedHostRoot = "",
  detectedExternalMappings = "",
) {
  const defaults = {
    editor: "phpstorm",
    hostRoot: detectedHostRoot,
    externalMappings: detectedExternalMappings,
    customUrlPattern: "phpstorm://open?file={file}&line={line}",
  };
  try {
    const raw = parseJsonSafe(localStorage.getItem(IDE_STORAGE_KEY), null);
    if (!raw || typeof raw !== "object") return defaults;
    return {
      ...defaults,
      ...raw,
      hostRoot: raw.hostRoot || defaults.hostRoot,
      externalMappings: raw.externalMappings || defaults.externalMappings,
    };
  } catch (_) {
    return defaults;
  }
}

function formatSettingsHostRootHint(serverRoot, detectedHostRoot) {
  if (detectedHostRoot) {
    return `Auto-detected from container mount: ${detectedHostRoot} (Server BP: ${serverRoot})`;
  }
  if (serverRoot) {
    return `Detected Server BP: ${serverRoot}`;
  }
  return "Absolute path to your Magento root directory on your host machine.";
}

function resolveStoredTargetTheme(themes, activeTheme) {
  const editableThemes = themes.filter((t) => t.editable);
  let selectedTheme = "";
  try {
    selectedTheme = sessionStorage.getItem(THEME_STORAGE_KEY) || "";
  } catch (_) {}
  if (selectedTheme && editableThemes.some((t) => t.code === selectedTheme)) {
    return selectedTheme;
  }
  if (editableThemes.some((t) => t.code === activeTheme)) {
    return activeTheme;
  }
  return editableThemes[0]?.code || "";
}

function createLabeledInputField({
  id,
  label,
  value,
  placeholder = "",
  hint = "",
}) {
  const field = document.createElement("div");
  field.className = "mageforge-ide-field";

  const labelEl = document.createElement("label");
  labelEl.className = "mageforge-ide-label";
  labelEl.htmlFor = id;
  labelEl.textContent = label;

  const input = document.createElement("input");
  input.id = id;
  input.type = "text";
  input.className = "mageforge-ide-input";
  input.value = value || "";
  if (placeholder) input.placeholder = placeholder;

  field.appendChild(labelEl);
  field.appendChild(input);

  if (hint) {
    const hintEl = document.createElement("div");
    hintEl.className = "mageforge-ide-hint";
    hintEl.textContent = hint;
    field.appendChild(hintEl);
  }

  return { field, input };
}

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

    // Resizable Panel Dimensions
    card.appendChild(this._buildPanelSizeSettingRow());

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

  _buildTargetThemeSelectField(themes, activeTheme, selectedTheme) {
    const editableThemes = themes.filter((t) => t.editable);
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
        new CustomEvent("mageforge:toolbar:ide-settings-updated", {
          detail: { source: "settings", selectedTheme: themeSelect.value },
        }),
      );
    };

    themeField.appendChild(themeLabel);
    themeField.appendChild(themeSelect);
    return { themeField, themeSelect };
  },

  _buildEditorSelectField(currentEditor) {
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
      opt.selected = key === currentEditor;
      editorSelect.appendChild(opt);
    });

    editorField.appendChild(editorLabel);
    editorField.appendChild(editorSelect);
    return { editorField, editorSelect };
  },

  /**
   * Synchronize individual Settings form controls from external Inspector changes
   * without discarding unsaved user edits on unrelated fields.
   */
  syncSettingsIdeControls(detail = {}) {
    const refs = this._settingsIdeFieldRefs;
    if (!refs) return;

    if (typeof detail?.selectedTheme === "string" && refs.themeSelect) {
      refs.themeSelect.value = detail.selectedTheme;
    }

    if (detail?.ideSettings && typeof detail.ideSettings === "object") {
      const s = detail.ideSettings;
      if (refs.editorSelect && s.editor) {
        refs.editorSelect.value = s.editor;
        if (refs.customField) {
          refs.customField.style.display =
            s.editor === "custom" ? "block" : "none";
        }
      }
      if (refs.hostInput && typeof s.hostRoot === "string") {
        refs.hostInput.value = s.hostRoot;
      }
      if (refs.extInput && typeof s.externalMappings === "string") {
        refs.extInput.value = s.externalMappings;
      }
      if (refs.customInput && typeof s.customUrlPattern === "string") {
        refs.customInput.value = s.customUrlPattern;
      }
    }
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

    const {
      serverRoot,
      detectedHostRoot,
      detectedExternalMappings,
      themes,
      activeTheme,
    } = readInspectorEnvironment();
    const ideSettings = loadStoredIdePrefs(
      detectedHostRoot,
      detectedExternalMappings,
    );
    const selectedTheme = resolveStoredTargetTheme(themes, activeTheme);

    let themeSelect = null;
    if (themes.length > 0) {
      const built = this._buildTargetThemeSelectField(
        themes,
        activeTheme,
        selectedTheme,
      );
      themeSelect = built.themeSelect;
      card.appendChild(built.themeField);
    }

    const { editorField, editorSelect } = this._buildEditorSelectField(
      ideSettings.editor,
    );
    card.appendChild(editorField);

    const { field: hostField, input: hostInput } = createLabeledInputField({
      id: "mf-settings-host-root",
      label: "Host Magento Root Path (Docker / DDEV / Warden)",
      value: ideSettings.hostRoot,
      placeholder: "e.g. /Users/you/projects/shop/magento",
      hint: formatSettingsHostRootHint(serverRoot, detectedHostRoot),
    });
    card.appendChild(hostField);

    const { field: extField, input: extInput } = createLabeledInputField({
      id: "mf-settings-ext-map",
      label: "External Container Path Mappings (optional)",
      value: ideSettings.externalMappings,
      placeholder: "/var/www/packages=/Users/you/packages",
    });
    card.appendChild(extField);

    const { field: customField, input: customInput } = createLabeledInputField({
      id: "mf-settings-custom-url",
      label: "Custom URL Pattern ({file}, {relativeFile}, {line})",
      value:
        ideSettings.customUrlPattern ||
        "phpstorm://open?file={file}&line={line}",
    });
    customField.style.display =
      ideSettings.editor === "custom" ? "block" : "none";
    card.appendChild(customField);

    editorSelect.onchange = () => {
      customField.style.display =
        editorSelect.value === "custom" ? "block" : "none";
    };

    this._settingsIdeFieldRefs = {
      themeSelect,
      editorSelect,
      hostInput,
      extInput,
      customField,
      customInput,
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
        new CustomEvent("mageforge:toolbar:ide-settings-updated", {
          detail: { source: "settings", ideSettings: payload },
        }),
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
