/**
 * MageForge Inspector - 1-Click Template Override & Open in IDE
 */

import { blockDataMap } from "./blockData.js";

const IDE_STORAGE_KEY = "mageforge_inspector_ide_settings";
const THEME_STORAGE_KEY = "mageforge_inspector_target_theme";

const IDE_PRESETS = {
  phpstorm: {
    label: "PhpStorm",
    buildUrl: (file, line) =>
      `phpstorm://open?file=${encodeURIComponent(file)}&line=${line}`,
  },
  vscode: {
    label: "VS Code",
    buildUrl: (file, line) =>
      `vscode://file/${encodeURI(file.replace(/^\/+/, ""))}:${line}`,
  },
  cursor: {
    label: "Cursor",
    buildUrl: (file, line) =>
      `cursor://file/${encodeURI(file.replace(/^\/+/, ""))}:${line}`,
  },
  zed: {
    label: "Zed",
    buildUrl: (file, line) =>
      `zed://file/${encodeURI(file.replace(/^\/+/, ""))}:${line}`,
  },
  sublime: {
    label: "Sublime Text",
    buildUrl: (file, line) =>
      `subl://open?url=${encodeURIComponent("file://" + (file.startsWith("/") ? file : "/" + file))}&line=${line}`,
  },
  custom: {
    label: "Custom URL",
    buildUrl: (file, line, customPattern, relativeFile) =>
      (customPattern || "phpstorm://open?file={file}&line={line}")
        .replaceAll("{file}", encodeURIComponent(file))
        .replaceAll("{relativeFile}", encodeURIComponent(relativeFile || ""))
        .replaceAll("{line}", String(line)),
  },
};

const CONTAINER_PATH_PREFIXES = [
  "/var/www",
  "/srv/",
  "/app/",
  "/opt/",
  "/workspace",
];

export const ideMethods = {
  /**
   * Initialize IDE configuration and theme list from root data-* attributes
   */
  initIdeIntegration() {
    this.magentoRoot = (
      this.$el?.getAttribute("data-magento-root") || ""
    ).replace(/\/+$/, "");
    this.overrideUrl = this.$el?.getAttribute("data-override-url") || "";
    this.overrideToken = this.$el?.getAttribute("data-override-token") || "";
    this.activeThemeCode = this.$el?.getAttribute("data-active-theme") || "";
    this.frontendThemes = this.parseFrontendThemes(
      this.$el?.getAttribute("data-themes") || "[]",
    );

    this.ideSettings = this.loadIdeSettings();
    this.selectedOverrideTheme = this.resolveInitialTargetTheme();
    this.ideSettingsOpen = false;
    this.ideStatusMessage = null;
    this.pendingIdeOpenPath = null;
    this.isOverridingTemplate = false;
  },

  /**
   * Parse JSON theme metadata safely
   */
  parseFrontendThemes(rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  /**
   * Load persisted IDE preferences from localStorage
   */
  loadIdeSettings() {
    const defaults = {
      editor: "phpstorm",
      hostRoot: "",
      customUrlPattern: "phpstorm://open?file={file}&line={line}",
    };

    try {
      const stored = window.localStorage.getItem(IDE_STORAGE_KEY);
      if (!stored) return defaults;

      const parsed = JSON.parse(stored);
      if (!parsed || typeof parsed !== "object") return defaults;

      return {
        editor: IDE_PRESETS[parsed.editor] ? parsed.editor : defaults.editor,
        hostRoot:
          typeof parsed.hostRoot === "string"
            ? parsed.hostRoot.trim().replace(/[\\/]+$/, "")
            : "",
        customUrlPattern:
          typeof parsed.customUrlPattern === "string" &&
          parsed.customUrlPattern.trim() !== ""
            ? parsed.customUrlPattern.trim()
            : defaults.customUrlPattern,
      };
    } catch {
      return defaults;
    }
  },

  /**
   * Save IDE preferences to localStorage
   */
  saveIdeSettings(settings) {
    this.ideSettings = {
      editor: IDE_PRESETS[settings.editor] ? settings.editor : "phpstorm",
      hostRoot: (settings.hostRoot || "").trim().replace(/[\\/]+$/, ""),
      customUrlPattern:
        (settings.customUrlPattern || "").trim() ||
        "phpstorm://open?file={file}&line={line}",
    };

    try {
      window.localStorage.setItem(
        IDE_STORAGE_KEY,
        JSON.stringify(this.ideSettings),
      );
    } catch {
      // Ignore storage quota / private mode failures; keep in-memory state
    }
  },

  /**
   * Pick initial target theme: saved preference -> active theme (if editable) -> first editable theme
   */
  resolveInitialTargetTheme() {
    const editableThemes = this.frontendThemes.filter((t) => t.editable);
    if (editableThemes.length === 0) {
      return "";
    }

    try {
      const savedTheme = window.sessionStorage.getItem(THEME_STORAGE_KEY);
      if (
        savedTheme &&
        editableThemes.some((theme) => theme.code === savedTheme)
      ) {
        return savedTheme;
      }
    } catch {
      // Ignore sessionStorage errors
    }

    if (
      this.activeThemeCode &&
      editableThemes.some((theme) => theme.code === this.activeThemeCode)
    ) {
      return this.activeThemeCode;
    }

    return editableThemes[0].code;
  },

  /**
   * Persist chosen target theme for the current browser session
   */
  setSelectedOverrideTheme(themeCode) {
    this.selectedOverrideTheme = themeCode;
    try {
      window.sessionStorage.setItem(THEME_STORAGE_KEY, themeCode);
    } catch {
      // Ignore sessionStorage errors
    }
  },

  /**
   * Detect whether the PHP server root looks like a Docker/DDEV/Warden container path
   */
  isServerContainerPath() {
    if (!this.magentoRoot) return false;
    const normalized = this.magentoRoot.replace(/\\/g, "/");
    return CONTAINER_PATH_PREFIXES.some(
      (prefix) =>
        normalized === prefix.replace(/\/$/, "") ||
        normalized.startsWith(prefix),
    );
  },

  /**
   * Resolve full host filesystem path for a Magento-relative file path
   */
  resolveHostFilePath(relativePath) {
    const cleanRel = (relativePath || "")
      .replace(/\\/g, "/")
      .replace(/^\/+/, "");
    const baseRoot = (this.ideSettings.hostRoot || this.magentoRoot || "")
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");

    if (!baseRoot) {
      return cleanRel;
    }

    return `${baseRoot}/${cleanRel}`;
  },

  /**
   * Build editor protocol URL for a Magento-relative file path
   */
  buildIdeUrl(relativePath, line = 1) {
    const preset = IDE_PRESETS[this.ideSettings.editor] || IDE_PRESETS.phpstorm;
    const fullPath = this.resolveHostFilePath(relativePath);

    return preset.buildUrl(
      fullPath,
      line,
      this.ideSettings.customUrlPattern,
      relativePath,
    );
  },

  /**
   * Trigger OS protocol handler via synthetic anchor click so active page state/WebSockets stay intact
   */
  openTemplateInIde(relativePath, element) {
    if (!relativePath) return;

    // Guard against opening an unmapped container path (e.g. /var/www/html) on the host OS
    if (!this.ideSettings.hostRoot && this.isServerContainerPath()) {
      this.ideSettingsOpen = true;
      this.pendingIdeOpenPath = relativePath;
      this.ideStatusMessage = {
        type: "warning",
        text: `Container path (${this.magentoRoot}) detected. Enter your host Magento root path below once to open files in your IDE.`,
      };
      this.refreshCurrentBadge(element);
      return;
    }

    const url = this.buildIdeUrl(relativePath, 1);
    const link = document.createElement("a");
    link.href = url;
    link.rel = "noopener noreferrer";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  /**
   * Check whether the given template path already resides inside a theme entry
   */
  isTemplateInTheme(templatePath, themeEntry) {
    if (!templatePath || !themeEntry || !themeEntry.path) {
      return false;
    }
    const normalizedTemplate = templatePath.replace(/\\/g, "/");
    const normalizedThemePath = themeEntry.path
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");

    return normalizedTemplate.startsWith(`${normalizedThemePath}/`);
  },

  /**
   * Execute 1-click template override via backend controller and open resulting file in IDE
   */
  async triggerTemplateOverride(data, element) {
    if (!this.canTriggerOverride(data, element)) {
      return;
    }

    this.isOverridingTemplate = true;
    this.ideStatusMessage = null;
    this.refreshCurrentBadge(element);

    try {
      const payload = await this.sendOverrideRequest(data.template);
      this.handleOverrideResponse(payload, element);
    } catch (error) {
      this.ideStatusMessage = {
        type: "error",
        text: error?.message || "Network error while creating override.",
      };
    } finally {
      this.isOverridingTemplate = false;
      this.refreshCurrentBadge(element);
    }
  },

  /**
   * Validate preconditions before sending an override request
   */
  canTriggerOverride(data, element) {
    if (
      this.isOverridingTemplate ||
      !data?.template ||
      !this.selectedOverrideTheme
    ) {
      return false;
    }

    if (!this.overrideUrl || !this.overrideToken) {
      this.ideStatusMessage = {
        type: "error",
        text: "Override endpoint is not configured.",
      };
      this.refreshCurrentBadge(element);
      return false;
    }

    return true;
  },

  /**
   * Send POST request to the MageForge Inspector override endpoint
   */
  async sendOverrideRequest(template) {
    const response = await window.fetch(this.overrideUrl, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "X-MageForge-Token": this.overrideToken,
      },
      body: JSON.stringify({
        template,
        theme: this.selectedOverrideTheme,
      }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success !== true) {
      throw new Error(
        payload?.message ||
          `Override request failed (HTTP ${response.status}).`,
      );
    }

    return payload;
  },

  /**
   * Update local DOM metadata and open the overridden template in IDE
   */
  handleOverrideResponse(payload, element) {
    this.applyOverridePathToElement(element, payload.targetPath);

    const editorLabel = IDE_PRESETS[this.ideSettings.editor]?.label || "IDE";
    const actionLabel = payload.created
      ? `Override created in ${payload.themeCode}`
      : `Already overridden in ${payload.themeCode}`;

    this.ideStatusMessage = {
      type: "success",
      text: `${actionLabel} — opening in ${editorLabel}…`,
    };

    this.openTemplateInIde(payload.targetPath, element);
  },

  /**
   * Update in-memory WeakMap and DOM attribute so the new override path is reflected immediately
   */
  applyOverridePathToElement(element, newTargetPath) {
    if (!element || !newTargetPath) return;

    const cached = blockDataMap.get(element);
    if (cached) {
      cached.template = newTargetPath;
      cached.override = "1";
      cached.isOverride = true;
    }

    const block = this.findBlockForElement(element);
    const blockRoot =
      block?.elements?.[0] ||
      (element.hasAttribute("data-mageforge-block")
        ? element
        : element.closest("[data-mageforge-block]"));

    if (blockRoot) {
      try {
        const raw = blockRoot.getAttribute("data-mageforge-block");
        if (raw) {
          const parsed = JSON.parse(raw);
          parsed.template = newTargetPath;
          parsed.override = "1";
          blockRoot.setAttribute(
            "data-mageforge-block",
            JSON.stringify(parsed),
          );
        }
      } catch {
        // Ignore malformed attribute JSON
      }
    }
  },

  /**
   * Rebuild the active badge and focus Host Path input if settings were opened for container setup
   */
  refreshCurrentBadge(element) {
    const target = element || this.selectedElement || this.hoveredElement;
    if (!target) return;

    this.buildBadgeContent(target);

    if (this.ideSettingsOpen && this.pendingIdeOpenPath && this.infoBadge) {
      const hostInput = this.infoBadge.querySelector(
        ".mageforge-ide-host-input",
      );
      if (hostInput) {
        hostInput.focus();
      }
    }
  },

  /**
   * Build the complete Template section with Open in IDE, 1-Click Override, Theme Switcher, and IDE Settings
   */
  createTemplateSection(data, element) {
    const container = document.createElement("div");
    container.className = "mageforge-info-section mageforge-template-section";

    const editableThemes = this.frontendThemes.filter((t) => t.editable);
    const selectedThemeObj =
      editableThemes.find((t) => t.code === this.selectedOverrideTheme) || null;
    const inSelectedTheme = this.isTemplateInTheme(
      data.template,
      selectedThemeObj,
    );
    const editorLabel =
      IDE_PRESETS[this.ideSettings?.editor]?.label || "PhpStorm";

    container.appendChild(
      this.createTemplateHeaderRow(
        data,
        element,
        selectedThemeObj,
        inSelectedTheme,
        editorLabel,
      ),
    );
    container.appendChild(this.createCopyableValueSpan(data.template));
    container.appendChild(
      this.createTemplateActionsBar(
        data,
        element,
        editableThemes,
        inSelectedTheme,
        editorLabel,
      ),
    );

    if (this.ideStatusMessage?.text) {
      const statusBox = document.createElement("div");
      statusBox.className = `mageforge-ide-status mageforge-ide-status--${this.ideStatusMessage.type}`;
      statusBox.textContent = this.ideStatusMessage.text;
      container.appendChild(statusBox);
    }

    if (this.ideSettingsOpen) {
      container.appendChild(this.createIdeSettingsPanel(element));
    }

    return container;
  },

  /**
   * Build Template section header row with title, status pill, and IDE settings toggle
   */
  createTemplateHeaderRow(
    data,
    element,
    selectedThemeObj,
    inSelectedTheme,
    editorLabel,
  ) {
    const headerRow = document.createElement("div");
    headerRow.className = "mageforge-template-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "mageforge-template-title-group";

    const titleSpan = document.createElement("span");
    titleSpan.className =
      "mageforge-info-title mageforge-text-blue mageforge-mb-0";
    titleSpan.textContent = "Template";
    titleGroup.appendChild(titleSpan);
    titleGroup.appendChild(
      this.createTemplateStatusPill(data, selectedThemeObj, inSelectedTheme),
    );

    const settingsBtn = document.createElement("button");
    settingsBtn.type = "button";
    settingsBtn.className =
      "mageforge-ide-settings-toggle" + (this.ideSettingsOpen ? " active" : "");
    settingsBtn.title = "Configure IDE & Host Path (saved in browser)";
    settingsBtn.textContent = `⚙ ${editorLabel}`;
    settingsBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.ideSettingsOpen = !this.ideSettingsOpen;
      if (!this.ideSettingsOpen) {
        this.pendingIdeOpenPath = null;
      }
      this.refreshCurrentBadge(element);
    };

    headerRow.appendChild(titleGroup);
    headerRow.appendChild(settingsBtn);

    return headerRow;
  },

  /**
   * Build status pill indicating whether the template is a module default or theme override
   */
  createTemplateStatusPill(data, selectedThemeObj, inSelectedTheme) {
    const statusPill = document.createElement("span");
    const isThemeOverride =
      data.isOverride || Boolean(data.template?.startsWith("app/design/"));

    if (inSelectedTheme && selectedThemeObj) {
      statusPill.className =
        "mageforge-template-pill mageforge-template-pill--overridden";
      statusPill.textContent = `Overridden (${selectedThemeObj.code})`;
    } else if (isThemeOverride) {
      statusPill.className =
        "mageforge-template-pill mageforge-template-pill--theme";
      statusPill.textContent = "Theme Override";
    } else {
      statusPill.className =
        "mageforge-template-pill mageforge-template-pill--vendor";
      statusPill.textContent = "Module Default";
    }

    return statusPill;
  },

  /**
   * Build action bar with Open in IDE button, target theme dropdown, and Override & Open button
   */
  createTemplateActionsBar(
    data,
    element,
    editableThemes,
    inSelectedTheme,
    editorLabel,
  ) {
    const actionsBar = document.createElement("div");
    actionsBar.className = "mageforge-template-actions";
    actionsBar.onclick = (e) => e.stopPropagation();

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "mageforge-ide-btn mageforge-ide-btn--open";
    openBtn.textContent = `↗ Open in ${editorLabel}`;
    openBtn.title = `Open ${this.resolveHostFilePath(data.template)} in ${editorLabel}`;
    openBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.ideStatusMessage = null;
      this.openTemplateInIde(data.template, element);
    };
    actionsBar.appendChild(openBtn);

    if (this.frontendThemes.length > 0) {
      actionsBar.appendChild(
        this.createTargetThemeSelect(editableThemes, element),
      );
    }

    actionsBar.appendChild(
      this.createOverrideActionButton(
        data,
        element,
        editableThemes,
        inSelectedTheme,
        editorLabel,
      ),
    );

    return actionsBar;
  },

  /**
   * Build dropdown selector for choosing the target override theme
   */
  createTargetThemeSelect(editableThemes, element) {
    const themeSelect = document.createElement("select");
    themeSelect.className = "mageforge-ide-select mageforge-theme-select";
    themeSelect.title = "Target theme for 1-Click Override";
    themeSelect.setAttribute("aria-label", "Target theme for override");

    if (editableThemes.length === 0) {
      const placeholderOpt = document.createElement("option");
      placeholderOpt.value = "";
      placeholderOpt.textContent = "No app/design theme";
      themeSelect.appendChild(placeholderOpt);
    }

    this.frontendThemes.forEach((theme) => {
      themeSelect.appendChild(this.createThemeOptionElement(theme));
    });

    themeSelect.onchange = (e) => {
      e.stopPropagation();
      this.setSelectedOverrideTheme(e.target.value);
      this.ideStatusMessage = null;
      this.refreshCurrentBadge(element);
    };

    return themeSelect;
  },

  /**
   * Build a single <option> element for the target theme dropdown
   */
  createThemeOptionElement(theme) {
    const opt = document.createElement("option");
    opt.value = theme.code;

    if (!theme.editable) {
      opt.textContent = `${theme.code} (vendor — read-only)`;
      opt.disabled = true;
      return opt;
    }

    const isActive = theme.code === this.activeThemeCode;
    opt.textContent = isActive ? `${theme.code} (active)` : theme.code;
    opt.selected = theme.code === this.selectedOverrideTheme;

    return opt;
  },

  /**
   * Build the 1-Click Override & Open button reflecting current override state
   */
  createOverrideActionButton(
    data,
    element,
    editableThemes,
    inSelectedTheme,
    editorLabel,
  ) {
    const overrideBtn = document.createElement("button");
    overrideBtn.type = "button";
    overrideBtn.className = "mageforge-ide-btn mageforge-ide-btn--override";

    if (this.isOverridingTemplate) {
      overrideBtn.disabled = true;
      overrideBtn.textContent = "Overriding…";
      return overrideBtn;
    }

    if (editableThemes.length === 0) {
      overrideBtn.disabled = true;
      overrideBtn.textContent = "Override & Open";
      overrideBtn.title =
        "No editable theme found in app/design/frontend. Vendor themes are read-only.";
      return overrideBtn;
    }

    if (inSelectedTheme) {
      overrideBtn.disabled = true;
      overrideBtn.classList.add("is-overridden");
      overrideBtn.textContent = "✓ Overridden";
      overrideBtn.title = `Already overridden in ${this.selectedOverrideTheme}`;
      return overrideBtn;
    }

    overrideBtn.textContent = "⚡ Override & Open";
    overrideBtn.title = `Copy template into ${this.selectedOverrideTheme}, clean caches, and open in ${editorLabel}`;
    overrideBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.triggerTemplateOverride(data, element);
    };

    return overrideBtn;
  },

  /**
   * Create the copyable monospace path span matching createInfoSection behavior
   */
  createCopyableValueSpan(text) {
    const textSpan = document.createElement("span");
    textSpan.className = "mageforge-info-value";
    textSpan.textContent = text;
    textSpan.title = "Click to copy";

    const originalText = text;
    textSpan.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(originalText)
          .then(() => {
            textSpan.textContent = "copied!";
            textSpan.classList.add("copied");
            setTimeout(() => {
              textSpan.textContent = originalText;
              textSpan.classList.remove("copied");
            }, 1500);
          })
          .catch(() => {
            this.legacyCopy(originalText, textSpan);
          });
      } else {
        this.legacyCopy(originalText, textSpan);
      }
    };

    return textSpan;
  },

  /**
   * Build the inline browser-persisted IDE & Host Path configuration panel
   */
  createIdeSettingsPanel(element) {
    const panel = document.createElement("div");
    panel.className = "mageforge-ide-settings-panel";
    panel.onclick = (e) => e.stopPropagation();

    const { editorField, editorSelect } = this.createIdeEditorField();
    const { hostField, hostInput } = this.createIdeHostRootField();
    const { customField, customInput } = this.createIdeCustomPatternField();

    editorSelect.onchange = () => {
      customField.style.display =
        editorSelect.value === "custom" ? "block" : "none";
    };

    const submitSettings = () => {
      this.applyIdeSettingsForm(
        editorSelect.value,
        hostInput.value,
        customInput.value,
        element,
      );
    };

    const handleEnterKey = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        submitSettings();
      }
    };
    hostInput.addEventListener("keydown", handleEnterKey);
    customInput.addEventListener("keydown", handleEnterKey);

    panel.appendChild(editorField);
    panel.appendChild(hostField);
    panel.appendChild(customField);
    panel.appendChild(this.createIdeSettingsButtons(submitSettings, element));

    return panel;
  },

  /**
   * Build Editor / IDE select field
   */
  createIdeEditorField() {
    const editorField = document.createElement("div");
    editorField.className = "mageforge-ide-field";

    const editorLabel = document.createElement("label");
    editorLabel.className = "mageforge-ide-label";
    editorLabel.textContent = "Editor / IDE";

    const editorSelect = document.createElement("select");
    editorSelect.className = "mageforge-ide-select";
    Object.entries(IDE_PRESETS).forEach(([key, preset]) => {
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent = preset.label;
      opt.selected = key === this.ideSettings.editor;
      editorSelect.appendChild(opt);
    });

    editorField.appendChild(editorLabel);
    editorField.appendChild(editorSelect);

    return { editorField, editorSelect };
  },

  /**
   * Build Host Magento Root Path input field
   */
  createIdeHostRootField() {
    const hostField = document.createElement("div");
    hostField.className = "mageforge-ide-field";

    const hostLabel = document.createElement("label");
    hostLabel.className = "mageforge-ide-label";
    hostLabel.textContent = "Host Magento Root Path (for Docker / DDEV)";

    const hostInput = document.createElement("input");
    hostInput.type = "text";
    hostInput.className = "mageforge-ide-input mageforge-ide-host-input";
    hostInput.value = this.ideSettings.hostRoot || "";
    hostInput.placeholder =
      this.isServerContainerPath() || !this.magentoRoot
        ? "e.g. /Users/you/projects/shop/magento"
        : this.magentoRoot;

    const hostHint = document.createElement("div");
    hostHint.className = "mageforge-ide-hint";
    hostHint.textContent = this.magentoRoot
      ? `Server BP: ${this.magentoRoot} — leave empty only if PHP runs directly on your host.`
      : "Absolute path to your Magento root directory on your local machine.";

    hostField.appendChild(hostLabel);
    hostField.appendChild(hostInput);
    hostField.appendChild(hostHint);

    return { hostField, hostInput };
  },

  /**
   * Build Custom URL Pattern input field
   */
  createIdeCustomPatternField() {
    const customField = document.createElement("div");
    customField.className = "mageforge-ide-field";
    customField.style.display =
      this.ideSettings.editor === "custom" ? "block" : "none";

    const customLabel = document.createElement("label");
    customLabel.className = "mageforge-ide-label";
    customLabel.textContent =
      "Custom URL Pattern ({file}, {relativeFile}, {line})";

    const customInput = document.createElement("input");
    customInput.type = "text";
    customInput.className = "mageforge-ide-input";
    customInput.value = this.ideSettings.customUrlPattern || "";
    customInput.placeholder = "phpstorm://open?file={file}&line={line}";

    customField.appendChild(customLabel);
    customField.appendChild(customInput);

    return { customField, customInput };
  },

  /**
   * Persist settings form and open pending file if one triggered the dialog
   */
  applyIdeSettingsForm(editor, hostRoot, customUrlPattern, element) {
    this.saveIdeSettings({ editor, hostRoot, customUrlPattern });

    const pendingPath = this.pendingIdeOpenPath;
    this.pendingIdeOpenPath = null;
    this.ideSettingsOpen = false;
    this.ideStatusMessage = {
      type: "success",
      text: "IDE settings saved in browser.",
    };

    this.refreshCurrentBadge(element);

    if (pendingPath) {
      this.openTemplateInIde(pendingPath, element);
    }
  },

  /**
   * Build Cancel + Save button row for IDE settings
   */
  createIdeSettingsButtons(submitSettings, element) {
    const btnRow = document.createElement("div");
    btnRow.className = "mageforge-ide-settings-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "mageforge-ide-btn mageforge-ide-btn--ghost";
    cancelBtn.textContent = "Cancel";
    cancelBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.ideSettingsOpen = false;
      this.pendingIdeOpenPath = null;
      this.ideStatusMessage = null;
      this.refreshCurrentBadge(element);
    };

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "mageforge-ide-btn mageforge-ide-btn--save";
    saveBtn.textContent = this.pendingIdeOpenPath ? "Save & Open" : "Save";
    saveBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      submitSettings();
    };

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(saveBtn);

    return btnRow;
  },
};
