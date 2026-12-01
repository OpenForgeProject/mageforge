/**
 * MageForge Inspector - Highlight Overlay, Hover-HUD Pill & Unified Panel View
 */

import { blockDataMap } from "./blockData.js";

const ICON_PICKER =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4l7.07 17 2.51-7.39L21 11.07z"></path><path d="M13.5 13.5L19 19"></path></svg>';

const ICON_ARROW_UP =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"></polyline></svg>';

const ICON_ARROW_DOWN =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';

const ICON_LOCATE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path></svg>';

const ICON_LAYERS =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>';

function formatElementTagSelector(el) {
  if (!el || !el.tagName) return "element";
  const tag = el.tagName.toLowerCase();
  if (el.id) return `<${tag}#${el.id}>`;
  const cls = Array.from(el.classList || [])
    .filter((c) => !c.startsWith("mageforge"))
    .slice(0, 2)
    .join(".");
  return cls ? `<${tag}.${cls}>` : `<${tag}>`;
}

function formatShortTemplatePath(templatePath) {
  if (!templatePath) return "";
  const normalized = templatePath.replace(/\\/g, "/");
  const idx = normalized.indexOf("/templates/");
  if (idx !== -1) return normalized.slice(idx + "/templates/".length);
  const parts = normalized.split("/");
  return parts.length > 3 ? parts.slice(-3).join("/") : normalized;
}

export const uiMethods = {
  createHighlightBox() {
    this.highlightBox = document.createElement("div");
    this.highlightBox.className = "mageforge-inspector-highlight";
    this.highlightBox.style.display = "none";
    document.body.appendChild(this.highlightBox);
  },

  createHoverHud() {
    this.hoverHud = document.createElement("div");
    this.hoverHud.className = "mageforge-inspector-hover-hud";
    this.hoverHud.style.display = "none";
    document.body.appendChild(this.hoverHud);
  },

  createInfoBadge() {
    this.infoBadge = document.createElement("div");
    this.infoBadge.className =
      "mageforge-inspector mageforge-inspector-info-badge";
    if (this.$el?.hasAttribute("data-theme")) {
      this.infoBadge.setAttribute(
        "data-theme",
        this.$el.getAttribute("data-theme"),
      );
    }
    this.infoBadge.style.display = "none";
    document.body.appendChild(this.infoBadge);
  },

  getUnifiedHost() {
    return document.querySelector("[data-inspector-host]");
  },

  updateFloatingButton() {
    window.dispatchEvent(
      new CustomEvent("mageforge:toolbar:inspector-state", {
        detail: {
          active: Boolean(this.isPickerActive),
          pinned: Boolean(this.isPinned && this.selectedElement),
        },
      }),
    );
  },

  getElementRect(element) {
    if (!element || !element.isConnected) {
      return { top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 };
    }
    let targetElement = element;
    const style = window.getComputedStyle(element);
    if (style.display === "contents" && element.children.length > 0) {
      targetElement = element.children[0];
    }
    return targetElement.getBoundingClientRect();
  },

  showHighlight(element, mode = "hover") {
    if (!this.highlightBox || !element || !element.isConnected) return;

    const rect = this.getElementRect(element);
    if (rect.width === 0 || rect.height === 0) {
      this.highlightBox.style.display = "none";
      return;
    }

    this.highlightBox.classList.toggle("is-pinned", mode === "pinned");
    this.highlightBox.classList.toggle("is-preview", mode === "preview");
    this.highlightBox.style.display = "block";
    this.highlightBox.style.top = `${rect.top}px`;
    this.highlightBox.style.left = `${rect.left}px`;
    this.highlightBox.style.width = `${rect.width}px`;
    this.highlightBox.style.height = `${rect.height}px`;
  },

  syncActiveHighlightPosition() {
    if (this._highlightRafPending) return;
    this._highlightRafPending = true;
    requestAnimationFrame(() => {
      this._highlightRafPending = false;
      if (this.previewElement?.isConnected) {
        this.showHighlight(this.previewElement, "preview");
      } else if (this.isPickerActive && this.hoveredElement?.isConnected) {
        this.showHighlight(this.hoveredElement, "hover");
        this.positionHoverHud(this.getElementRect(this.hoveredElement));
      } else if (this.isPinned && this.selectedElement?.isConnected) {
        this.showHighlight(this.selectedElement, "pinned");
      } else if (this.highlightBox) {
        this.highlightBox.style.display = "none";
      }
    });
  },

  setPreviewElement(element) {
    this.previewElement = element && element.isConnected ? element : null;
    if (this.previewElement) {
      this.showHighlight(this.previewElement, "preview");
    } else if (this.isPinned && this.selectedElement?.isConnected) {
      this.showHighlight(this.selectedElement, "pinned");
    } else if (this.highlightBox && !this.isPickerActive) {
      this.highlightBox.style.display = "none";
    }
  },

  hideHighlight() {
    if (this.highlightBox) {
      this.highlightBox.style.display = "none";
      this.highlightBox.classList.remove("is-pinned", "is-preview");
    }
    this.hideHoverHud();
    if (this.infoBadge) {
      this.infoBadge.style.display = "none";
    }
  },

  hideHoverHud() {
    if (this.hoverHud) {
      this.hoverHud.style.display = "none";
    }
  },

  showInfoBadge(element) {
    if (!element) return;

    if (this.isPickerActive && !this.isPinned) {
      this.renderHoverHud(element);
      this.positionHoverHud(this.getElementRect(element));
      return;
    }

    this.hideHoverHud();
    this.buildBadgeContent(element);
  },

  renderHoverHud(element) {
    if (!this.hoverHud) return;
    const block = this.findBlockForElement(element);
    const data = block?.data || blockDataMap.get(element) || {};
    const rect = this.getElementRect(element);

    this.hoverHud.innerHTML = "";

    const topRow = document.createElement("div");
    topRow.className = "mageforge-hud-row";

    const tagEl = document.createElement("span");
    tagEl.className = "mageforge-hud-tag";
    tagEl.textContent = formatElementTagSelector(element);
    topRow.appendChild(tagEl);

    const dimsEl = document.createElement("span");
    dimsEl.className = "mageforge-hud-dims";
    dimsEl.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
    topRow.appendChild(dimsEl);

    const isOverride =
      data.override === "1" ||
      Boolean(data.template?.startsWith("app/design/"));
    if (isOverride) {
      const p = document.createElement("span");
      p.className = "mageforge-template-pill mageforge-template-pill--theme";
      p.textContent = "Override";
      topRow.appendChild(p);
    }

    if (data.cache?.cacheable === false) {
      const p = document.createElement("span");
      p.className = "mageforge-template-pill mageforge-template-pill--danger";
      p.textContent = "No Cache";
      topRow.appendChild(p);
    }

    if (data.performance?.renderTime) {
      const ms = parseFloat(data.performance.renderTime);
      const p = document.createElement("span");
      p.className =
        "mageforge-template-pill " +
        (ms >= 200
          ? "mageforge-template-pill--danger"
          : ms >= 50
            ? "mageforge-template-pill--theme"
            : "mageforge-template-pill--vendor");
      p.textContent = `${ms.toFixed(1)}ms`;
      topRow.appendChild(p);
    }

    this.hoverHud.appendChild(topRow);

    if (data.template) {
      const tplEl = document.createElement("div");
      tplEl.className = "mageforge-hud-template";
      tplEl.textContent = formatShortTemplatePath(data.template);
      this.hoverHud.appendChild(tplEl);
    }

    const metaRow = document.createElement("div");
    metaRow.className = "mageforge-hud-meta";

    const modEl = document.createElement("span");
    modEl.textContent =
      [data.module, data.alias ? `#${data.alias}` : ""]
        .filter(Boolean)
        .join(" · ") || "DOM Element";

    const hintEl = document.createElement("span");
    hintEl.className = "mageforge-hud-hint";
    hintEl.textContent = "Click to inspect · ↑↓ step";

    metaRow.appendChild(modEl);
    metaRow.appendChild(hintEl);
    this.hoverHud.appendChild(metaRow);
  },

  positionHoverHud(rect) {
    if (!this.hoverHud) return;
    this.hoverHud.style.display = "flex";

    const hudRect = this.hoverHud.getBoundingClientRect();
    const margin = 10;

    let x = rect.left;
    if (x + hudRect.width > window.innerWidth - margin) {
      x = window.innerWidth - hudRect.width - margin;
    }
    if (x < margin) x = margin;

    let y = rect.top - hudRect.height - 8;
    if (y < margin) {
      y = rect.bottom + 8;
      if (y + hudRect.height > window.innerHeight - margin) {
        y = Math.max(margin, window.innerHeight - hudRect.height - margin);
      }
    }

    this.hoverHud.style.left = `${Math.round(x)}px`;
    this.hoverHud.style.top = `${Math.round(y)}px`;
  },

  buildBadgeContent(element) {
    this.renderInspectorView(element);
  },

  renderInspectorView(element = null) {
    const host = this.getUnifiedHost();
    const mount = host || this.infoBadge;
    if (!mount) return;

    if (host && this.infoBadge) {
      this.infoBadge.style.display = "none";
    } else if (!host && this.infoBadge) {
      this.infoBadge.style.display = element ? "block" : "none";
    }

    mount._currentElement = element || null;
    mount.dataset.currentElement =
      element?.getAttribute?.("data-mageforge-id") ?? "";
    mount.innerHTML = "";

    mount.appendChild(this.buildInspectorControlsBar(element));

    if (!element || !element.isConnected) {
      mount.appendChild(this.buildInspectorEmptyState());
      return;
    }

    mount.appendChild(this.buildBreadcrumbsBar(element));

    const block = this.findBlockForElement(element);
    if (block?.data) {
      blockDataMap.set(element, block.data);
    }
    const rawData = blockDataMap.get(element) || {
      template: "",
      block: "",
      module: "",
      viewModel: "",
      parent: "",
      alias: "",
      override: "0",
    };

    const data = {
      ...rawData,
      isOverride: rawData.override === "1",
      blockClass: rawData.block,
      parentBlock: rawData.parent,
      blockAlias: rawData.alias,
    };

    this.createTabSystem(data, element, mount);
  },

  buildInspectorControlsBar(element) {
    const bar = document.createElement("div");
    bar.className = "mageforge-inspector-controls-bar";

    const leftGroup = document.createElement("div");
    leftGroup.className = "mageforge-inspector-controls-group";

    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className =
      "mageforge-inspector-action-btn" +
      (this.isPickerActive ? " is-active" : "");
    pickBtn.innerHTML = `${ICON_PICKER} ${this.isPickerActive ? "Picking…" : "Pick Element"}`;
    pickBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleInspector();
    };
    leftGroup.appendChild(pickBtn);

    const parentBtn = document.createElement("button");
    parentBtn.type = "button";
    parentBtn.className = "mageforge-inspector-action-btn";
    parentBtn.innerHTML = `${ICON_ARROW_UP} Parent`;
    parentBtn.title = "Inspect parent element / Magento block (↑)";
    parentBtn.disabled = !this.canStepParent(element);
    parentBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.stepParentElement();
    };
    leftGroup.appendChild(parentBtn);

    const childBtn = document.createElement("button");
    childBtn.type = "button";
    childBtn.className = "mageforge-inspector-action-btn";
    childBtn.innerHTML = `${ICON_ARROW_DOWN} Child`;
    childBtn.title = "Inspect child element (↓)";
    childBtn.disabled = !this.canStepChild(element);
    childBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.stepChildElement();
    };
    leftGroup.appendChild(childBtn);

    const rightGroup = document.createElement("div");
    rightGroup.className = "mageforge-inspector-controls-group";

    if (element) {
      const locateBtn = document.createElement("button");
      locateBtn.type = "button";
      locateBtn.className = "mageforge-inspector-action-btn";
      locateBtn.innerHTML = `${ICON_LOCATE} Locate`;
      locateBtn.title = "Scroll selected element into view";
      locateBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        element.scrollIntoView({ behavior: "smooth", block: "center" });
        element.classList.add("mageforge-finding-flash");
        setTimeout(
          () => element.classList.remove("mageforge-finding-flash"),
          1200,
        );
      };
      rightGroup.appendChild(locateBtn);

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "mageforge-inspector-action-btn";
      clearBtn.textContent = "Clear";
      clearBtn.title = "Clear selected element";
      clearBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.unpinBadge(false);
      };
      rightGroup.appendChild(clearBtn);
    }

    bar.appendChild(leftGroup);
    bar.appendChild(rightGroup);
    return bar;
  },

  _formatBreadcrumbNodeLabel(node, parsedData) {
    if (!parsedData) return formatElementTagSelector(node);
    if (parsedData.alias) return parsedData.alias;
    if (parsedData.template) {
      return formatShortTemplatePath(parsedData.template).split("/").pop();
    }
    return parsedData.module || formatElementTagSelector(node);
  },

  _collectDomBreadcrumbChain(element, seenBlockEls) {
    const chain = [];
    let cursor = element;
    while (
      cursor &&
      cursor !== document.body &&
      cursor !== document.documentElement
    ) {
      const shouldInclude =
        cursor === element || cursor.hasAttribute("data-mageforge-id");
      if (shouldInclude && !seenBlockEls.has(cursor)) {
        seenBlockEls.add(cursor);
        const parsed = cursor.hasAttribute("data-mageforge-id")
          ? this._parseBlockElement(cursor)
          : null;
        chain.unshift({
          el: cursor,
          label: this._formatBreadcrumbNodeLabel(cursor, parsed?.data),
          parentAlias: parsed?.data?.parent || "",
        });
      }
      cursor = cursor.parentElement;
    }
    return chain;
  },

  _prependLayoutParentBreadcrumbs(chain, seenBlockEls) {
    if (!chain[0]?.parentAlias) return;

    const aliasMap = new Map();
    document.querySelectorAll("[data-mageforge-id]").forEach((node) => {
      const parsed = this._parseBlockElement(node);
      const alias = parsed?.data?.alias;
      if (alias && !aliasMap.has(alias)) {
        aliasMap.set(alias, { el: node, data: parsed.data });
      }
    });

    let nextAlias = chain[0].parentAlias;
    for (let guard = 0; nextAlias && guard < 8; guard++) {
      const match = aliasMap.get(nextAlias);
      if (!match || seenBlockEls.has(match.el)) break;
      seenBlockEls.add(match.el);
      chain.unshift({
        el: match.el,
        label: match.data.alias || nextAlias,
        parentAlias: match.data.parent || "",
      });
      nextAlias = match.data.parent || "";
    }
  },

  _createBreadcrumbChip(item, activeElement) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className =
      "mageforge-breadcrumb-chip" +
      (item.el === activeElement ? " is-current" : "");
    chip.textContent = item.label;
    chip.title = formatElementTagSelector(item.el);

    chip.addEventListener("mouseenter", () => this.setPreviewElement(item.el));
    chip.addEventListener("mouseleave", () => this.setPreviewElement(null));
    chip.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setPreviewElement(null);
      if (item.el !== activeElement) {
        this.selectElementForInspection(item.el, {
          scrollIntoView: false,
          openPanel: false,
        });
      }
    };
    return chip;
  },

  buildBreadcrumbsBar(element) {
    const bar = document.createElement("div");
    bar.className = "mageforge-breadcrumbs";
    bar.setAttribute("aria-label", "Block hierarchy breadcrumbs");

    const seenBlockEls = new Set();
    const chain = this._collectDomBreadcrumbChain(element, seenBlockEls);
    this._prependLayoutParentBreadcrumbs(chain, seenBlockEls);

    chain.forEach((item, idx) => {
      if (idx > 0) {
        const sep = document.createElement("span");
        sep.className = "mageforge-breadcrumb-sep";
        sep.textContent = "›";
        bar.appendChild(sep);
      }
      bar.appendChild(this._createBreadcrumbChip(item, element));
    });

    requestAnimationFrame(() => {
      bar.scrollLeft = bar.scrollWidth;
    });

    return bar;
  },

  buildInspectorEmptyState() {
    const empty = document.createElement("div");
    empty.className = "mageforge-no-data";
    empty.innerHTML = `
      <div class="mageforge-no-data-icon">${ICON_PICKER}</div>
      <div class="mageforge-no-data-title">No Element Selected</div>
      <div class="mageforge-no-data-desc">
        Start the interactive element picker to hover any element on the storefront, or browse all rendered Magento blocks.
      </div>
    `;

    const actions = document.createElement("div");
    actions.className = "mageforge-no-data-actions";

    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "mageforge-group-run-btn";
    pickBtn.innerHTML = `${ICON_PICKER} Start Element Picker`;
    pickBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleInspector();
    };

    const blocksBtn = document.createElement("button");
    blocksBtn.type = "button";
    blocksBtn.className = "mageforge-btn-secondary";
    blocksBtn.innerHTML = `${ICON_LAYERS} Browse Page Blocks`;
    blocksBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(
        new CustomEvent("mageforge:inspector:open-panel", {
          detail: { tab: "blocks" },
        }),
      );
    };

    actions.appendChild(pickBtn);
    actions.appendChild(blocksBtn);
    empty.appendChild(actions);

    return empty;
  },

  createInfoSection(title, text, colorTokenOrHex = "gray") {
    const container = document.createElement("div");
    container.className = "mageforge-info-section";

    const colorMap = {
      blue: "mageforge-text-blue",
      purple: "mageforge-text-purple",
      green: "mageforge-text-green",
      orange: "mageforge-text-orange",
      cyan: "mageforge-text-cyan",
      amber: "mageforge-text-amber",
      yellow: "mageforge-text-amber",
      red: "mageforge-text-red",
      gray: "mageforge-text-gray",
      "#60a5fa": "mageforge-text-blue",
      "#a78bfa": "mageforge-text-purple",
      "#34d399": "mageforge-text-green",
      "#fb923c": "mageforge-text-orange",
      "#22d3ee": "mageforge-text-cyan",
      "#fbbf24": "mageforge-text-amber",
      "#ef4444": "mageforge-text-red",
      "#f59e0b": "mageforge-text-amber",
      "#f472b6": "mageforge-text-purple",
      "#94a3b8": "mageforge-text-gray",
    };
    const colorClass = colorMap[colorTokenOrHex] || "mageforge-text-gray";

    const titleDiv = document.createElement("div");
    titleDiv.className = `mageforge-info-title ${colorClass}`;
    titleDiv.textContent = title;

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

      const markCopied = (ok) => {
        copyHint.textContent = ok ? "Copied" : "Failed";
        valueBtn.classList.add(ok ? "copied" : "copy-failed");
        setTimeout(() => {
          copyHint.textContent = "Copy";
          valueBtn.classList.remove("copied", "copy-failed");
        }, 1400);
      };

      if (navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(originalText)
          .then(() => markCopied(true))
          .catch(() => this.legacyCopy(originalText, valueBtn, copyHint));
      } else {
        this.legacyCopy(originalText, valueBtn, copyHint);
      }
    };

    valueBtn.onclick = performCopy;
    valueBtn.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") performCopy(e);
    };

    container.appendChild(titleDiv);
    container.appendChild(valueBtn);

    return container;
  },

  legacyCopy(text, valueContainer, hintEl = null) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.left = "-999999px";
    document.body.appendChild(textarea);
    textarea.select();

    try {
      const ok = document.execCommand("copy");
      if (hintEl) hintEl.textContent = ok ? "Copied" : "Failed";
      valueContainer.classList.add(ok ? "copied" : "copy-failed");
      setTimeout(() => {
        if (hintEl) hintEl.textContent = "Copy";
        valueContainer.classList.remove("copied", "copy-failed");
      }, 1400);
    } finally {
      document.body.removeChild(textarea);
    }
  },
};
