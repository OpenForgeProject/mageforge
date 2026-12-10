/**
 * MageForge DevTools – Resizable Overlay Panel & Persistent Size State
 *
 * Allows dragging the free outer edges/corners of the floating popover or the
 * inner left edge of the docked right-hand drawer. Dimensions are persisted
 * per layout mode in localStorage and exposed via CSS custom properties so
 * responsive viewport clamping remains automatic.
 */

import { ICON_RESET } from "./constants.js";

const PANEL_SIZE_STORAGE_KEY = "mageforge-panel-size";

export const DEFAULT_FLOATING_WIDTH = 740;
export const DEFAULT_FLOATING_HEIGHT = 640;
export const DEFAULT_DOCKED_WIDTH = 620;

const MIN_FLOATING_WIDTH = 480;
const MIN_FLOATING_HEIGHT = 360;
const MIN_DOCKED_WIDTH = 440;
const MAX_STORED_DIMENSION = 4096;
const VIEWPORT_MARGIN = 16;
const DOCKED_MARGIN = 24;
const MOBILE_BREAKPOINT = 680;
const KEY_STEP = 16;
const KEY_FAST_STEP = 64;

const RESIZE_DIRECTIONS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

const HANDLE_LABELS = {
  n: "Resize panel height",
  s: "Resize panel height",
  e: "Resize panel width",
  w: "Resize panel width",
  ne: "Resize panel width and height",
  nw: "Resize panel width and height",
  se: "Resize panel width and height",
  sw: "Resize panel width and height",
};

function clampDimension(value, min, max) {
  const safeMax = Math.max(min, max);
  return Math.round(Math.min(safeMax, Math.max(min, value)));
}

function sanitizeStoredValue(value, min) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return clampDimension(value, min, MAX_STORED_DIMENSION);
}

function loadStoredPanelSize() {
  const empty = { width: null, height: null, dockedWidth: null };
  try {
    const raw = localStorage.getItem(PANEL_SIZE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return empty;
    return {
      width: sanitizeStoredValue(parsed.width, MIN_FLOATING_WIDTH),
      height: sanitizeStoredValue(parsed.height, MIN_FLOATING_HEIGHT),
      dockedWidth: sanitizeStoredValue(parsed.dockedWidth, MIN_DOCKED_WIDTH),
    };
  } catch (_) {
    return empty;
  }
}

function saveStoredPanelSize(size) {
  try {
    if (
      size.width === null &&
      size.height === null &&
      size.dockedWidth === null
    ) {
      localStorage.removeItem(PANEL_SIZE_STORAGE_KEY);
      return;
    }
    localStorage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(size));
  } catch (_) {}
}

function computeMaxBounds(rect, dir, isDocked) {
  if (isDocked) {
    return {
      maxWidth: Math.max(MIN_DOCKED_WIDTH, window.innerWidth - DOCKED_MARGIN),
      maxHeight: rect.height,
    };
  }
  const maxWidth = dir.includes("e")
    ? window.innerWidth - rect.left - VIEWPORT_MARGIN
    : rect.right - VIEWPORT_MARGIN;
  const maxHeight = dir.includes("s")
    ? window.innerHeight - rect.top - VIEWPORT_MARGIN
    : rect.bottom - VIEWPORT_MARGIN;
  return {
    maxWidth: Math.max(MIN_FLOATING_WIDTH, maxWidth),
    maxHeight: Math.max(MIN_FLOATING_HEIGHT, maxHeight),
  };
}

function applyHorizontalDelta(session, deltaX) {
  const { dir, startWidth, maxWidth, isDocked } = session;
  if (!dir.includes("e") && !dir.includes("w")) return null;
  const rawWidth = dir.includes("e")
    ? startWidth + deltaX
    : startWidth - deltaX;
  const minW = isDocked ? MIN_DOCKED_WIDTH : MIN_FLOATING_WIDTH;
  return clampDimension(rawWidth, minW, maxWidth);
}

function applyVerticalDelta(session, deltaY) {
  const { dir, startHeight, maxHeight, isDocked } = session;
  if (isDocked || (!dir.includes("n") && !dir.includes("s"))) return null;
  const rawHeight = dir.includes("s")
    ? startHeight + deltaY
    : startHeight - deltaY;
  return clampDimension(rawHeight, MIN_FLOATING_HEIGHT, maxHeight);
}

function configureHandleA11y(handle, dir) {
  handle.tabIndex = 0;
  handle.setAttribute("aria-label", HANDLE_LABELS[dir] || "Resize panel");
  handle.title =
    "Drag or use arrow keys to resize · Double-click or Home to reset";

  if (dir.length === 1) {
    handle.setAttribute("role", "separator");
    handle.setAttribute(
      "aria-orientation",
      dir === "e" || dir === "w" ? "vertical" : "horizontal",
    );
  } else {
    handle.setAttribute("role", "button");
    handle.setAttribute("aria-roledescription", "2D resize handle");
  }
}

function setAriaRange(handle, min, max, now) {
  handle.setAttribute("aria-valuemin", String(min));
  handle.setAttribute("aria-valuemax", String(Math.round(max)));
  handle.setAttribute("aria-valuenow", String(Math.round(now)));
}

function updateSeparatorAriaValues(handle, dir, isDocked, size) {
  if (dir.length !== 1) return;
  if (dir === "n" || dir === "s") {
    const currentH = size?.height ?? DEFAULT_FLOATING_HEIGHT;
    const maxH = Math.max(MIN_FLOATING_HEIGHT, window.innerHeight - 84);
    setAriaRange(handle, MIN_FLOATING_HEIGHT, maxH, currentH);
    return;
  }
  const min = isDocked ? MIN_DOCKED_WIDTH : MIN_FLOATING_WIDTH;
  const current = isDocked
    ? (size?.dockedWidth ?? DEFAULT_DOCKED_WIDTH)
    : (size?.width ?? DEFAULT_FLOATING_WIDTH);
  const margin = isDocked ? DOCKED_MARGIN : VIEWPORT_MARGIN * 2;
  setAriaRange(handle, min, Math.max(min, window.innerWidth - margin), current);
}

function isResetKey(key) {
  return key === "Home" || key === "Enter" || key === " ";
}

function resolveKeyboardDelta(key, step) {
  const deltas = {
    ArrowRight: [step, 0],
    ArrowLeft: [-step, 0],
    ArrowDown: [0, step],
    ArrowUp: [0, -step],
  };
  return deltas[key] || null;
}

function isAxisSupported(dir, isDocked, dx, dy) {
  if (dx !== 0) return dir.includes("e") || dir.includes("w");
  if (dy !== 0) return !isDocked && (dir.includes("n") || dir.includes("s"));
  return false;
}

function resolveResetScope(dir, isDocked) {
  if (isDocked) return "docked";
  if (dir === "e" || dir === "w") return "width";
  if (dir === "n" || dir === "s") return "height";
  return "both";
}

function formatDockedSizeSummary(size) {
  const w = size?.dockedWidth;
  return w !== null && w !== undefined
    ? `Right Drawer: ${w} px wide (drag or arrow keys on left edge · Home to reset)`
    : `Default (${DEFAULT_DOCKED_WIDTH} px) · Drag or use arrow keys on left edge`;
}

function formatFloatingSizeSummary(size) {
  const w = size?.width ?? DEFAULT_FLOATING_WIDTH;
  const h = size?.height ?? DEFAULT_FLOATING_HEIGHT;
  const isCustom =
    (size?.width !== null && size?.width !== undefined) ||
    (size?.height !== null && size?.height !== undefined);
  return isCustom
    ? `Floating: ${w} × ${h} px (drag or arrow keys on edges · Home to reset)`
    : `Default (${DEFAULT_FLOATING_WIDTH} × ${DEFAULT_FLOATING_HEIGHT} px) · Drag or use arrow keys on edges`;
}

function formatPanelSizeSummary(panelMode, size) {
  return panelMode === "docked"
    ? formatDockedSizeSummary(size)
    : formatFloatingSizeSummary(size);
}

export const resizeMethods = {
  /**
   * Append directional resize handles to the panel menu element.
   *
   * @param {HTMLDivElement} menu
   */
  _attachResizeHandles(menu) {
    this._resizeHandles = [];
    RESIZE_DIRECTIONS.forEach((dir) => {
      const handle = document.createElement("div");
      handle.className = `mageforge-resize-handle mageforge-resize-handle--${dir}`;
      handle.dataset.resizeDir = dir;
      configureHandleA11y(handle, dir);
      handle.addEventListener("pointerdown", (e) =>
        this._handleResizePointerDown(e, dir, handle),
      );
      handle.addEventListener("dblclick", (e) =>
        this._handleResizeDoubleClick(e, dir),
      );
      handle.addEventListener("keydown", (e) =>
        this._handleResizeKeyDown(e, dir),
      );
      menu.appendChild(handle);
      this._resizeHandles.push(handle);
    });
  },

  /**
   * Load persisted panel dimensions from localStorage and apply CSS variables.
   */
  initPanelSize() {
    this.panelSize = loadStoredPanelSize();
    this._applyPanelSizeStyles();
    this._syncResetSizeControls();
  },

  /**
   * Apply current floating and docked custom dimensions as CSS variables.
   */
  _applyPanelSizeStyles() {
    if (!this.menu) return;
    const size = this.panelSize || {
      width: null,
      height: null,
      dockedWidth: null,
    };

    if (size.width !== null) {
      this.menu.style.setProperty("--mageforge-panel-width", `${size.width}px`);
    } else {
      this.menu.style.removeProperty("--mageforge-panel-width");
    }

    if (size.height !== null) {
      this.menu.style.setProperty(
        "--mageforge-panel-height",
        `${size.height}px`,
      );
    } else {
      this.menu.style.removeProperty("--mageforge-panel-height");
    }

    if (size.dockedWidth !== null) {
      this.menu.style.setProperty(
        "--mageforge-docked-width",
        `${size.dockedWidth}px`,
      );
    } else {
      this.menu.style.removeProperty("--mageforge-docked-width");
    }
  },

  /**
   * Whether any custom panel dimension is currently persisted.
   *
   * @returns {boolean}
   */
  hasCustomPanelSize() {
    const s = this.panelSize;
    if (!s) return false;
    return s.width !== null || s.height !== null || s.dockedWidth !== null;
  },

  /**
   * Reset persisted panel dimensions ('width', 'height', 'both', 'docked', or 'all').
   *
   * @param {'width'|'height'|'both'|'docked'|'all'} [scope='all']
   */
  resetPanelSize(scope = "all") {
    if (!this.panelSize) {
      this.panelSize = { width: null, height: null, dockedWidth: null };
    }
    if (scope === "docked") {
      this.panelSize.dockedWidth = null;
    } else if (scope === "width") {
      this.panelSize.width = null;
    } else if (scope === "height") {
      this.panelSize.height = null;
    } else if (scope === "both") {
      this.panelSize.width = null;
      this.panelSize.height = null;
    } else {
      this.panelSize.width = null;
      this.panelSize.height = null;
      this.panelSize.dockedWidth = null;
    }
    saveStoredPanelSize(this.panelSize);
    this._applyPanelSizeStyles();
    this._syncResetSizeControls();
  },

  _handleResizePointerDown(e, dir, handle) {
    if (
      e.button !== 0 ||
      !this.menu ||
      window.innerWidth <= MOBILE_BREAKPOINT
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    this._finishResize(false);

    const rect = this.menu.getBoundingClientRect();
    const isDocked = this.panelMode === "docked";
    const { maxWidth, maxHeight } = computeMaxBounds(rect, dir, isDocked);

    const onMove = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      this._handleResizePointerMove(ev);
    };
    const onEnd = (ev) => {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== e.pointerId) {
        return;
      }
      this._finishResize(true);
    };

    this._resizeSession = {
      dir,
      handle,
      pointerId: e.pointerId,
      isDocked,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: rect.width,
      startHeight: rect.height,
      maxWidth,
      maxHeight,
      onMove,
      onEnd,
    };

    this._isResizing = true;
    handle.classList.add("is-active");
    this.menu.classList.add("mageforge-is-resizing");

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    handle.addEventListener("lostpointercapture", onEnd);

    try {
      handle.setPointerCapture?.(e.pointerId);
    } catch (_) {}
  },

  _applySessionDeltas(session, deltaX, deltaY) {
    if (!this.panelSize) {
      this.panelSize = { width: null, height: null, dockedWidth: null };
    }

    const nextWidth = applyHorizontalDelta(session, deltaX);
    const nextHeight = applyVerticalDelta(session, deltaY);

    if (nextWidth !== null) {
      if (session.isDocked) {
        this.panelSize.dockedWidth = nextWidth;
      } else {
        this.panelSize.width = nextWidth;
      }
    }
    if (nextHeight !== null) {
      this.panelSize.height = nextHeight;
    }

    this._applyPanelSizeStyles();
    this._syncResetSizeControls();
  },

  _handleResizePointerMove(e) {
    const session = this._resizeSession;
    if (!session) return;
    this._applySessionDeltas(
      session,
      e.clientX - session.startX,
      e.clientY - session.startY,
    );
  },

  _handleResizeKeyDown(e, dir) {
    if (!this.menu || window.innerWidth <= MOBILE_BREAKPOINT) return;
    const isDocked = this.panelMode === "docked";

    if (isResetKey(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      this.resetPanelSize(resolveResetScope(dir, isDocked));
      return;
    }

    const step = e.shiftKey ? KEY_FAST_STEP : KEY_STEP;
    const delta = resolveKeyboardDelta(e.key, step);
    if (!delta || !isAxisSupported(dir, isDocked, delta[0], delta[1])) return;

    e.preventDefault();
    e.stopPropagation();

    const rect = this.menu.getBoundingClientRect();
    const { maxWidth, maxHeight } = computeMaxBounds(rect, dir, isDocked);
    this._applySessionDeltas(
      {
        dir,
        isDocked,
        startWidth: rect.width,
        startHeight: rect.height,
        maxWidth,
        maxHeight,
      },
      delta[0],
      delta[1],
    );
    saveStoredPanelSize(this.panelSize);
  },

  _finishResize(persist = true) {
    const session = this._resizeSession;
    if (!session) return;
    this._resizeSession = null;
    this._isResizing = false;
    this._suppressOutsideClickUntil = Date.now() + 140;

    const { handle, pointerId, onMove, onEnd } = session;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onEnd);
    window.removeEventListener("pointercancel", onEnd);
    handle.removeEventListener("lostpointercapture", onEnd);
    try {
      if (handle.hasPointerCapture?.(pointerId)) {
        handle.releasePointerCapture(pointerId);
      }
    } catch (_) {}

    handle.classList.remove("is-active");
    this.menu?.classList.remove("mageforge-is-resizing");

    if (persist && this.panelSize) {
      saveStoredPanelSize(this.panelSize);
    }
  },

  _handleResizeDoubleClick(e, dir) {
    e.preventDefault();
    e.stopPropagation();
    this.resetPanelSize(resolveResetScope(dir, this.panelMode === "docked"));
  },

  /**
   * Build the Panel Size row inside Settings -> Appearance & Layout.
   *
   * @returns {HTMLDivElement}
   */
  _buildPanelSizeSettingRow() {
    const row = document.createElement("div");
    row.className = "mageforge-settings-row";

    const info = document.createElement("div");
    info.className = "mageforge-settings-row-info";
    const title = document.createElement("span");
    title.className = "mageforge-settings-row-title";
    title.textContent = "Panel Size";
    const desc = document.createElement("span");
    desc.className = "mageforge-settings-row-desc";
    info.appendChild(title);
    info.appendChild(desc);

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "mageforge-btn-secondary";
    resetBtn.innerHTML = `${ICON_RESET} Reset Size`;
    resetBtn.title = "Restore default floating and docked panel dimensions";
    resetBtn.setAttribute(
      "aria-label",
      "Reset toolbar panel size to default dimensions",
    );
    resetBtn.onclick = (e) => {
      e.stopPropagation();
      this.resetPanelSize("all");
    };

    this._settingsSizeDescEl = desc;
    this._resetSizeBtn = resetBtn;
    this._syncResetSizeControls();

    row.appendChild(info);
    row.appendChild(resetBtn);
    return row;
  },

  /**
   * Keep the Settings Panel Size description, Reset button, and handle ARIA synced.
   */
  _syncResetSizeControls() {
    const isDocked = this.panelMode === "docked";
    if (this._settingsSizeDescEl) {
      this._settingsSizeDescEl.textContent = formatPanelSizeSummary(
        this.panelMode || "floating",
        this.panelSize,
      );
    }
    if (this._resetSizeBtn) {
      const hasCustom = this.hasCustomPanelSize();
      this._resetSizeBtn.disabled = !hasCustom;
      this._resetSizeBtn.setAttribute("aria-disabled", String(!hasCustom));
    }
    if (Array.isArray(this._resizeHandles)) {
      this._resizeHandles.forEach((handle) => {
        updateSeparatorAriaValues(
          handle,
          handle.dataset.resizeDir || "",
          isDocked,
          this.panelSize,
        );
      });
    }
  },
};
