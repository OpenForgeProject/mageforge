/**
 * MageForge Inspector - 1-Click Template Override & Open in IDE
 */

const IDE_STORAGE_KEY = "mageforge_inspector_ide_settings";
const THEME_STORAGE_KEY = "mageforge_inspector_target_theme";

const ICON_IDE_GEAR =
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>';

const ICON_IDE_EXTERNAL =
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"></path><polyline points="7 7 17 7 17 17"></polyline></svg>';

const ICON_IDE_BOLT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>';

const ICON_IDE_CHECK =
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';

const CONTAINER_PATH_PREFIXES = [
  "/var/www",
  "/srv/",
  "/app/",
  "/opt/",
  "/workspace",
];

/**
 * Percent-encode path segments while preserving "/" and Windows drive prefixes (e.g. "C:")
 * so "#", "?", "%", spaces, and colons inside directory/file names never break IDE URLs.
 */
function encodeIdeFilePath(filePath) {
  const normalized = (filePath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  return normalized
    .split("/")
    .map((segment, index) => {
      if (index === 0 && /^[A-Za-z]:$/.test(segment)) {
        return segment;
      }
      return encodeURIComponent(segment);
    })
    .join("/");
}

function isAbsolutePath(filePath) {
  if (!filePath) return false;
  const normalized = filePath.replace(/\\/g, "/");
  return normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized);
}

function isContainerPath(filePath) {
  if (!filePath) return false;
  const normalized = filePath.replace(/\\/g, "/");
  return CONTAINER_PATH_PREFIXES.some(
    (prefix) =>
      normalized === prefix.replace(/\/$/, "") || normalized.startsWith(prefix),
  );
}

const IDE_PRESETS = {
  phpstorm: {
    label: "PhpStorm",
    buildUrl: (file, line) =>
      `phpstorm://open?file=${encodeURIComponent(file)}&line=${line}`,
  },
  vscode: {
    label: "VS Code",
    buildUrl: (file, line) =>
      `vscode://file/${encodeIdeFilePath(file)}:${line}`,
  },
  cursor: {
    label: "Cursor",
    buildUrl: (file, line) =>
      `cursor://file/${encodeIdeFilePath(file)}:${line}`,
  },
  zed: {
    label: "Zed",
    buildUrl: (file, line) => `zed://file/${encodeIdeFilePath(file)}:${line}`,
  },
  sublime: {
    label: "Sublime Text",
    buildUrl: (file, line) =>
      `subl://open?url=${encodeURIComponent(`file:///${encodeIdeFilePath(file)}`)}&line=${line}`,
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

export const ideMethods = {
  /**
   * Initialize IDE configuration and theme list from root data-* attributes
   */
  initIdeIntegration() {
    this.magentoRoot = (
      this.$el?.getAttribute("data-magento-root") || ""
    ).replace(/\/+$/, "");
    this.detectedHostRoot = (
      this.$el?.getAttribute("data-detected-host-root") || ""
    ).replace(/\/+$/, "");
    this.detectedExternalMappings = (
      this.$el?.getAttribute("data-detected-external-mappings") || ""
    ).trim();
    this.overrideUrl = this.$el?.getAttribute("data-override-url") || "";
    this.overrideToken = this.$el?.getAttribute("data-override-token") || "";
    this.activeThemeCode = this.$el?.getAttribute("data-active-theme") || "";
    this.frontendThemes = this.parseFrontendThemes(
      this.$el?.getAttribute("data-themes") || "[]",
    );

    this.ideSettings = this.loadIdeSettings();
    this.selectedOverrideTheme = this.resolveInitialTargetTheme();
    this.createdOverrides = new Map();
    this.ideSettingsOpen = false;
    this.ideStatusMessage = null;
    this.pendingIdeOpenPath = null;
    this.pendingIdeFocusSelector = null;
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
   * Load persisted IDE preferences from localStorage, falling back to auto-detected DDEV/container mounts
   */
  loadIdeSettings() {
    const defaults = {
      editor: "phpstorm",
      hostRoot: this.detectedHostRoot || "",
      externalMappings: this.detectedExternalMappings || "",
      customUrlPattern: "phpstorm://open?file={file}&line={line}",
    };

    try {
      const stored = window.localStorage.getItem(IDE_STORAGE_KEY);
      if (!stored) return defaults;

      const parsed = JSON.parse(stored);
      if (!parsed || typeof parsed !== "object") return defaults;

      const normalized = this.normalizeIdeSettings(parsed, defaults);
      return {
        ...normalized,
        hostRoot: normalized.hostRoot || defaults.hostRoot,
        externalMappings:
          normalized.externalMappings || defaults.externalMappings,
      };
    } catch {
      return defaults;
    }
  },

  /**
   * Normalize raw settings object with safe fallbacks
   */
  normalizeIdeSettings(raw, defaults) {
    const fallbackPattern =
      defaults?.customUrlPattern || "phpstorm://open?file={file}&line={line}";

    return {
      editor: IDE_PRESETS[raw.editor] ? raw.editor : "phpstorm",
      hostRoot:
        typeof raw.hostRoot === "string"
          ? raw.hostRoot.trim().replace(/[\\/]+$/, "")
          : "",
      externalMappings:
        typeof raw.externalMappings === "string"
          ? raw.externalMappings.trim()
          : "",
      customUrlPattern:
        typeof raw.customUrlPattern === "string" &&
        raw.customUrlPattern.trim() !== ""
          ? raw.customUrlPattern.trim()
          : fallbackPattern,
    };
  },

  /**
   * Save IDE preferences to localStorage
   */
  saveIdeSettings(settings) {
    this.ideSettings = this.normalizeIdeSettings(settings);

    try {
      window.localStorage.setItem(
        IDE_STORAGE_KEY,
        JSON.stringify(this.ideSettings),
      );
    } catch {
      // Ignore storage quota / private mode failures; keep in-memory state
    }

    window.dispatchEvent(
      new CustomEvent("mageforge:toolbar:ide-settings-updated", {
        detail: { source: "inspector", ideSettings: this.ideSettings },
      }),
    );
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
    window.dispatchEvent(
      new CustomEvent("mageforge:toolbar:ide-settings-updated", {
        detail: { source: "inspector", selectedTheme: themeCode },
      }),
    );
  },

  /**
   * Detect whether the PHP server root looks like a Docker/DDEV/Warden container path
   */
  isServerContainerPath() {
    return isContainerPath(this.magentoRoot);
  },

  /**
   * Parse configured external container=host path mappings (longest container prefix first)
   */
  parseExternalPathMappings() {
    const raw = this.ideSettings?.externalMappings || "";
    if (!raw) return [];

    return raw
      .split(/[\n,]+/)
      .map((entry) => {
        const idx = entry.indexOf("=");
        if (idx <= 0) return null;
        const from = entry
          .slice(0, idx)
          .trim()
          .replace(/\\/g, "/")
          .replace(/\/+$/, "");
        const to = entry
          .slice(idx + 1)
          .trim()
          .replace(/\\/g, "/")
          .replace(/\/+$/, "");
        return from && to ? { from, to } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.from.length - a.from.length);
  },

  /**
   * Combine explicit external mappings with the Magento container->host root mapping,
   * sorted by longest container prefix first so specific submounts beat ancestor mounts.
   */
  getEffectiveContainerMappings() {
    const mappings = this.parseExternalPathMappings();
    const serverRoot = (this.magentoRoot || "")
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");
    const hostRoot = (this.ideSettings?.hostRoot || "")
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");

    if (
      serverRoot &&
      hostRoot &&
      this.isServerContainerPath() &&
      !mappings.some((m) => m.from === serverRoot)
    ) {
      mappings.push({ from: serverRoot, to: hostRoot });
    }

    return mappings.sort((a, b) => b.from.length - a.from.length);
  },

  /**
   * Map a container path using the most specific configured container=host prefix
   */
  applyExternalPathMapping(normalizedPath) {
    for (const { from, to } of this.getEffectiveContainerMappings()) {
      if (normalizedPath === from) return to;
      if (normalizedPath.startsWith(`${from}/`)) {
        return `${to}${normalizedPath.slice(from.length)}`;
      }
    }
    return null;
  },

  /**
   * Resolve template path to a host path or report why container mapping is required
   */
  resolveIdeTargetPath(templatePath) {
    const normalized = (templatePath || "").replace(/\\/g, "/").trim();
    if (!normalized) {
      return { resolvedPath: "", unmappedReason: null, focusSelector: null };
    }

    const containerCandidate = isAbsolutePath(normalized)
      ? normalized
      : this.magentoRoot
        ? `${this.magentoRoot}/${normalized.replace(/^\/+/, "")}`
        : "";

    if (containerCandidate) {
      const subMountMapped = this.applyExternalPathMapping(containerCandidate);
      if (subMountMapped) {
        return {
          resolvedPath: subMountMapped,
          unmappedReason: null,
          focusSelector: null,
        };
      }
    }

    const rootPrefix = this.magentoRoot ? `${this.magentoRoot}/` : "";
    if (rootPrefix && normalized.startsWith(rootPrefix)) {
      return this.resolveRelativeMagentoPath(
        normalized.slice(rootPrefix.length),
      );
    }

    if (isAbsolutePath(normalized)) {
      return this.resolveExternalAbsolutePath(normalized);
    }

    return this.resolveRelativeMagentoPath(normalized);
  },

  /**
   * Resolve a Magento-root-relative path using hostRoot or server magentoRoot
   */
  resolveRelativeMagentoPath(relativePath) {
    const cleanRel = relativePath.replace(/^\/+/, "");
    if (!this.ideSettings.hostRoot && this.isServerContainerPath()) {
      return {
        resolvedPath: this.magentoRoot
          ? `${this.magentoRoot}/${cleanRel}`
          : cleanRel,
        unmappedReason: `Container path (${this.magentoRoot}) detected. Enter your host Magento root path below once to open files in your IDE.`,
        focusSelector: ".mageforge-ide-host-input",
      };
    }

    const baseRoot = (this.ideSettings.hostRoot || this.magentoRoot || "")
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");

    return {
      resolvedPath: baseRoot ? `${baseRoot}/${cleanRel}` : cleanRel,
      unmappedReason: null,
      focusSelector: null,
    };
  },

  /**
   * Resolve an absolute path outside the Magento root, preserving host paths directly
   */
  resolveExternalAbsolutePath(normalizedPath) {
    const mapped = this.applyExternalPathMapping(normalizedPath);
    if (mapped) {
      return {
        resolvedPath: mapped,
        unmappedReason: null,
        focusSelector: null,
      };
    }

    if (isContainerPath(normalizedPath)) {
      return {
        resolvedPath: normalizedPath,
        unmappedReason: `External container path (${normalizedPath}) is outside Magento root. Add a container=host mapping below to open it in your IDE.`,
        focusSelector: ".mageforge-ide-external-map-input",
      };
    }

    return {
      resolvedPath: normalizedPath,
      unmappedReason: null,
      focusSelector: null,
    };
  },

  /**
   * Resolve full host filesystem path for display/URL building
   */
  resolveHostFilePath(templatePath) {
    return this.resolveIdeTargetPath(templatePath).resolvedPath;
  },

  /**
   * Build editor protocol URL for a template path
   */
  buildIdeUrl(templatePath, line = 1) {
    const preset = IDE_PRESETS[this.ideSettings.editor] || IDE_PRESETS.phpstorm;
    const fullPath = this.resolveHostFilePath(templatePath);

    return preset.buildUrl(
      fullPath,
      line,
      this.ideSettings.customUrlPattern,
      templatePath,
    );
  },

  /**
   * Trigger OS protocol handler via synthetic anchor click without bubbling to picker document handlers
   */
  openTemplateInIde(templatePath) {
    if (!templatePath) return;

    const { unmappedReason, focusSelector } =
      this.resolveIdeTargetPath(templatePath);
    if (unmappedReason) {
      this.ideSettingsOpen = true;
      this.pendingIdeOpenPath = templatePath;
      this.pendingIdeFocusSelector = focusSelector;
      this.ideStatusMessage = {
        type: "warning",
        text: unmappedReason,
      };
      this.refreshCurrentBadge();
      return;
    }

    const url = this.buildIdeUrl(templatePath, 1);
    const link = document.createElement("a");
    link.href = url;
    link.rel = "noopener noreferrer";
    link.style.display = "none";
    link.addEventListener("click", (event) => {
      event.stopPropagation();
    });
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
   * Record a created/confirmed override target path without mutating rendered block metadata
   */
  recordCreatedOverride(renderedTemplate, themeCode, targetPath) {
    if (!renderedTemplate || !themeCode || !targetPath) return;
    if (!this.createdOverrides) {
      this.createdOverrides = new Map();
    }
    this.createdOverrides.set(`${renderedTemplate}::${themeCode}`, targetPath);
  },

  /**
   * Look up a session-recorded override path for the given template and target theme
   */
  getRecordedOverridePath(renderedTemplate, themeCode) {
    if (!renderedTemplate || !themeCode || !this.createdOverrides) {
      return null;
    }
    return (
      this.createdOverrides.get(`${renderedTemplate}::${themeCode}`) || null
    );
  },

  /**
   * Return the element currently displayed in the active Inspector view, if any
   */
  getDisplayedBadgeElement() {
    if (!this.isOpen && !this.isPinned) {
      return null;
    }
    const host =
      (typeof this.getUnifiedHost === "function" && this.getUnifiedHost()) ||
      this.infoBadge;
    return (
      this.selectedElement ||
      this.hoveredElement ||
      host?._currentElement ||
      null
    );
  },

  /**
   * Check whether the given element is still the active element shown in the badge
   */
  isElementCurrentlyActive(element) {
    return Boolean(element) && this.getDisplayedBadgeElement() === element;
  },

  /**
   * Execute 1-click template override via backend controller and open resulting file in IDE
   */
  async triggerTemplateOverride(data, element) {
    if (!this.canTriggerOverride(data)) {
      return;
    }

    const requestedTemplate = data.template;
    const requestedTheme = this.selectedOverrideTheme;

    this.isOverridingTemplate = true;
    this.ideStatusMessage = null;
    this.refreshCurrentBadge();

    try {
      const payload = await this.sendOverrideRequest(
        requestedTemplate,
        requestedTheme,
      );
      this.recordCreatedOverride(
        requestedTemplate,
        payload.themeCode || requestedTheme,
        payload.targetPath,
      );

      if (this.isElementCurrentlyActive(element)) {
        this.handleOverrideResponse(payload);
      }
    } catch (error) {
      if (this.isElementCurrentlyActive(element)) {
        this.ideStatusMessage = {
          type: "error",
          text: error?.message || "Network error while creating override.",
        };
      }
    } finally {
      this.isOverridingTemplate = false;
      this.refreshCurrentBadge();
    }
  },

  /**
   * Validate preconditions before sending an override request
   */
  canTriggerOverride(data) {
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
      this.refreshCurrentBadge();
      return false;
    }

    return true;
  },

  /**
   * Send POST request to the MageForge Inspector override endpoint
   */
  async sendOverrideRequest(template, theme) {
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
        theme,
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
   * Show status message and open the newly created override file in IDE
   */
  handleOverrideResponse(payload) {
    const editorLabel = IDE_PRESETS[this.ideSettings.editor]?.label || "IDE";
    const actionLabel = payload.created
      ? `Override created in ${payload.themeCode}`
      : `Already overridden in ${payload.themeCode}`;

    this.ideStatusMessage = {
      type: "success",
      text: `${actionLabel} — opening in ${editorLabel}…`,
    };

    this.openTemplateInIde(payload.targetPath);
  },

  /**
   * Rebuild the currently displayed badge and focus pending settings input if requested
   */
  refreshCurrentBadge() {
    const target = this.getDisplayedBadgeElement();
    if (!target) return;

    this.buildBadgeContent(target);

    const mount =
      (typeof this.getUnifiedHost === "function" && this.getUnifiedHost()) ||
      this.infoBadge;
    if (this.ideSettingsOpen && this.pendingIdeOpenPath && mount) {
      const selector =
        this.pendingIdeFocusSelector || ".mageforge-ide-host-input";
      const inputEl = mount.querySelector(selector);
      if (inputEl) {
        inputEl.focus();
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
    const recordedOverridePath = this.getRecordedOverridePath(
      data.template,
      this.selectedOverrideTheme,
    );
    const editorLabel =
      IDE_PRESETS[this.ideSettings?.editor]?.label || "PhpStorm";

    container.appendChild(
      this.createTemplateHeaderRow(
        data,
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
        recordedOverridePath,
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
      container.appendChild(this.createIdeSettingsPanel());
    }

    return container;
  },

  /**
   * Build Template section header row with title, status pill, and IDE settings toggle
   */
  createTemplateHeaderRow(
    data,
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
    settingsBtn.innerHTML = `${ICON_IDE_GEAR}<span></span>`;
    settingsBtn.querySelector("span").textContent = editorLabel;
    settingsBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.ideSettingsOpen = !this.ideSettingsOpen;
      if (!this.ideSettingsOpen) {
        this.pendingIdeOpenPath = null;
        this.pendingIdeFocusSelector = null;
      }
      this.refreshCurrentBadge();
    };

    headerRow.appendChild(titleGroup);
    headerRow.appendChild(settingsBtn);

    return headerRow;
  },

  /**
   * Build status pill indicating whether the rendered template is a module default or theme override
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
    recordedOverridePath,
    editorLabel,
  ) {
    const actionsBar = document.createElement("div");
    actionsBar.className = "mageforge-template-actions";
    actionsBar.onclick = (e) => e.stopPropagation();

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "mageforge-ide-btn mageforge-ide-btn--open";
    openBtn.innerHTML = `${ICON_IDE_EXTERNAL}<span></span>`;
    openBtn.querySelector("span").textContent = `Open in ${editorLabel}`;
    openBtn.title = `Open ${this.resolveHostFilePath(data.template)} in ${editorLabel}`;
    openBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.ideStatusMessage = null;
      this.openTemplateInIde(data.template);
    };
    actionsBar.appendChild(openBtn);

    if (this.frontendThemes.length > 0) {
      actionsBar.appendChild(this.createTargetThemeSelect(editableThemes));
    }

    actionsBar.appendChild(
      this.createOverrideActionButton(
        data,
        element,
        editableThemes,
        inSelectedTheme,
        recordedOverridePath,
        editorLabel,
      ),
    );

    return actionsBar;
  },

  /**
   * Build dropdown selector for choosing the target override theme
   */
  createTargetThemeSelect(editableThemes) {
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
      this.refreshCurrentBadge();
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
    recordedOverridePath,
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
      overrideBtn.innerHTML = `${ICON_IDE_CHECK}<span>Overridden</span>`;
      overrideBtn.title = `Rendered from ${this.selectedOverrideTheme}`;
      return overrideBtn;
    }

    if (recordedOverridePath) {
      overrideBtn.classList.add("is-overridden");
      overrideBtn.innerHTML = `${ICON_IDE_EXTERNAL}<span>Open Override</span>`;
      overrideBtn.title = `Open ${this.resolveHostFilePath(recordedOverridePath)} in ${editorLabel}`;
      overrideBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.ideStatusMessage = null;
        this.openTemplateInIde(recordedOverridePath);
      };
      return overrideBtn;
    }

    overrideBtn.innerHTML = `${ICON_IDE_BOLT}<span>Override & Open</span>`;
    overrideBtn.title = `Copy template into ${this.selectedOverrideTheme}, clean caches, and open in ${editorLabel}`;
    overrideBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.triggerTemplateOverride(data, element);
    };

    return overrideBtn;
  },

  /**
   * Create the copyable monospace path row matching createInfoSection behavior
   */
  createCopyableValueSpan(text) {
    const valueBtn = document.createElement("div");
    valueBtn.className = "mageforge-info-value";
    valueBtn.setAttribute("role", "button");
    valueBtn.setAttribute("tabindex", "0");
    valueBtn.title = "Click to copy";

    const valueText = document.createElement("span");
    valueText.className = "mageforge-info-value-text";
    valueText.textContent = text;

    const copyHint = document.createElement("span");
    copyHint.className = "mageforge-info-copy-hint";
    copyHint.textContent = "Copy";

    valueBtn.appendChild(valueText);
    valueBtn.appendChild(copyHint);

    const originalText = String(text ?? "");
    const performCopy = (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(originalText)
          .then(() => {
            copyHint.textContent = "Copied";
            valueBtn.classList.add("copied");
            setTimeout(() => {
              copyHint.textContent = "Copy";
              valueBtn.classList.remove("copied");
            }, 1400);
          })
          .catch(() => {
            this.legacyCopy(originalText, valueBtn, copyHint);
          });
      } else {
        this.legacyCopy(originalText, valueBtn, copyHint);
      }
    };

    valueBtn.onclick = performCopy;
    valueBtn.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") performCopy(e);
    };

    return valueBtn;
  },

  /**
   * Build the inline browser-persisted IDE & Host Path configuration panel
   */
  createIdeSettingsPanel() {
    const panel = document.createElement("div");
    panel.className = "mageforge-ide-settings-panel";
    panel.onclick = (e) => e.stopPropagation();

    const { editorField, editorSelect } = this.createIdeEditorField();
    const { hostField, hostInput } = this.createIdeHostRootField();
    const { externalField, externalInput } =
      this.createIdeExternalMappingsField();
    const { customField, customInput } = this.createIdeCustomPatternField();

    editorSelect.onchange = () => {
      customField.style.display =
        editorSelect.value === "custom" ? "block" : "none";
    };

    const submitSettings = () => {
      this.applyIdeSettingsForm(
        editorSelect.value,
        hostInput.value,
        externalInput.value,
        customInput.value,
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
    externalInput.addEventListener("keydown", handleEnterKey);
    customInput.addEventListener("keydown", handleEnterKey);

    panel.appendChild(editorField);
    panel.appendChild(hostField);
    panel.appendChild(externalField);
    panel.appendChild(customField);
    panel.appendChild(this.createIdeSettingsButtons(submitSettings));

    return panel;
  },

  /**
   * Build Editor / IDE select field with explicit label association
   */
  createIdeEditorField() {
    const editorField = document.createElement("div");
    editorField.className = "mageforge-ide-field";

    const selectId = "mageforge-ide-editor-select";
    const editorLabel = document.createElement("label");
    editorLabel.className = "mageforge-ide-label";
    editorLabel.htmlFor = selectId;
    editorLabel.textContent = "Editor / IDE";

    const editorSelect = document.createElement("select");
    editorSelect.id = selectId;
    editorSelect.className = "mageforge-ide-select";
    editorSelect.setAttribute("aria-label", "Editor / IDE");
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

    const inputId = "mageforge-ide-host-root-input";
    const hostLabel = document.createElement("label");
    hostLabel.className = "mageforge-ide-label";
    hostLabel.htmlFor = inputId;
    hostLabel.textContent = "Host Magento Root Path (for Docker / DDEV)";

    const hostInput = document.createElement("input");
    hostInput.id = inputId;
    hostInput.type = "text";
    hostInput.className = "mageforge-ide-input mageforge-ide-host-input";
    hostInput.value = this.ideSettings.hostRoot || "";
    hostInput.placeholder =
      this.isServerContainerPath() || !this.magentoRoot
        ? "e.g. /Users/you/projects/shop/magento"
        : this.magentoRoot;

    const hostHint = document.createElement("div");
    hostHint.className = "mageforge-ide-hint";
    hostHint.textContent = this.buildHostRootHintText();

    hostField.appendChild(hostLabel);
    hostField.appendChild(hostInput);
    hostField.appendChild(hostHint);

    return { hostField, hostInput };
  },

  buildHostRootHintText() {
    if (this.detectedHostRoot) {
      return `Auto-detected from container mount: ${this.detectedHostRoot} (Server BP: ${this.magentoRoot})`;
    }
    if (this.magentoRoot) {
      return `Server BP: ${this.magentoRoot} — leave empty only if PHP runs directly on your host.`;
    }
    return "Absolute path to your Magento root directory on your local machine.";
  },

  /**
   * Build optional External Container Path Mappings field for paths outside Magento root
   */
  createIdeExternalMappingsField() {
    const externalField = document.createElement("div");
    externalField.className = "mageforge-ide-field";

    const inputId = "mageforge-ide-external-map-input";
    const externalLabel = document.createElement("label");
    externalLabel.className = "mageforge-ide-label";
    externalLabel.htmlFor = inputId;
    externalLabel.textContent = "External Container Path Mappings (optional)";

    const externalInput = document.createElement("input");
    externalInput.id = inputId;
    externalInput.type = "text";
    externalInput.className =
      "mageforge-ide-input mageforge-ide-external-map-input";
    externalInput.value = this.ideSettings.externalMappings || "";
    externalInput.placeholder = "e.g. /var/www/packages=/Users/you/packages";

    const externalHint = document.createElement("div");
    externalHint.className = "mageforge-ide-hint";
    externalHint.textContent =
      "Comma-separated container=host prefixes for templates mounted outside Magento root.";

    externalField.appendChild(externalLabel);
    externalField.appendChild(externalInput);
    externalField.appendChild(externalHint);

    return { externalField, externalInput };
  },

  /**
   * Build Custom URL Pattern input field
   */
  createIdeCustomPatternField() {
    const customField = document.createElement("div");
    customField.className = "mageforge-ide-field";
    customField.style.display =
      this.ideSettings.editor === "custom" ? "block" : "none";

    const inputId = "mageforge-ide-custom-pattern-input";
    const customLabel = document.createElement("label");
    customLabel.className = "mageforge-ide-label";
    customLabel.htmlFor = inputId;
    customLabel.textContent =
      "Custom URL Pattern ({file}, {relativeFile}, {line})";

    const customInput = document.createElement("input");
    customInput.id = inputId;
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
  applyIdeSettingsForm(editor, hostRoot, externalMappings, customUrlPattern) {
    this.saveIdeSettings({
      editor,
      hostRoot,
      externalMappings,
      customUrlPattern,
    });

    const pendingPath = this.pendingIdeOpenPath;
    this.pendingIdeOpenPath = null;
    this.pendingIdeFocusSelector = null;
    this.ideSettingsOpen = false;
    this.ideStatusMessage = {
      type: "success",
      text: "IDE settings saved in browser.",
    };

    this.refreshCurrentBadge();

    if (pendingPath) {
      this.openTemplateInIde(pendingPath);
    }
  },

  /**
   * Build Cancel + Save button row for IDE settings
   */
  createIdeSettingsButtons(submitSettings) {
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
      this.pendingIdeFocusSelector = null;
      this.ideStatusMessage = null;
      this.refreshCurrentBadge();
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
