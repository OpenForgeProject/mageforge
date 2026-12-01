/**
 * MageForge DevTools – Page Block & Template Explorer
 *
 * Lists all rendered Magento blocks ([data-mageforge-id]) on the current page
 * with instant search, filter pills (All / Overrides / Uncacheable / Slow),
 * live hover preview highlighting on the storefront, and 1-click handoff to
 * the Element Inspector.
 */

import { ICON_SEARCH, ICON_CLOSE, ICON_BLOCKS } from "./constants.js";

/**
 * Extract a concise readable template label from a relative/full template path.
 *
 * @param {string} templatePath
 * @returns {string}
 */
function formatShortTemplate(templatePath) {
  if (!templatePath) return "(no template)";
  const normalized = templatePath.replace(/\\/g, "/");
  const templatesIdx = normalized.indexOf("/templates/");
  if (templatesIdx !== -1) {
    return normalized.slice(templatesIdx + "/templates/".length);
  }
  const parts = normalized.split("/");
  return parts.length > 3 ? parts.slice(-3).join("/") : normalized;
}

export const blockExplorerMethods = {
  /**
   * Collect all rendered MageForge blocks from the page DOM.
   *
   * @returns {Array<{el: Element, data: object, depth: number, isOverride: boolean, isUncacheable: boolean, renderMs: number}>}
   */
  collectPageBlocks() {
    const nodes = Array.from(document.querySelectorAll("[data-mageforge-id]"));
    const entries = [];

    nodes.forEach((el) => {
      if (el.closest(".mageforge-toolbar, .mageforge-inspector")) return;
      const raw = el.getAttribute("data-mageforge-block");
      if (!raw) return;

      try {
        const data = JSON.parse(raw);
        let depth = 0;
        let ancestor = el.parentElement?.closest("[data-mageforge-id]");
        while (ancestor && depth < 6) {
          depth++;
          ancestor = ancestor.parentElement?.closest("[data-mageforge-id]");
        }

        const isOverride =
          data.override === "1" ||
          Boolean(data.template && data.template.startsWith("app/design/"));
        const isUncacheable = data.cache?.cacheable === false;
        const normalizedRenderTime = String(
          data.performance?.renderTime || "0",
        ).replace(/,/g, "");
        const renderMs = parseFloat(normalizedRenderTime) || 0;

        entries.push({
          el,
          data,
          depth,
          isOverride,
          isUncacheable,
          renderMs,
        });
      } catch (_) {
        // Ignore malformed block hint JSON
      }
    });

    return entries;
  },

  /**
   * Build the Block Explorer panel content.
   *
   * @returns {HTMLDivElement}
   */
  _buildBlocksPanel() {
    const wrapper = document.createElement("div");
    wrapper.className = "mageforge-inspector-panel-view";

    const filterBar = document.createElement("div");
    filterBar.className = "mageforge-filter-bar";

    // Search input
    const searchBox = document.createElement("div");
    searchBox.className = "mageforge-search-box";

    const searchIcon = document.createElement("span");
    searchIcon.className = "mageforge-search-icon";
    searchIcon.innerHTML = ICON_SEARCH;

    const searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.className = "mageforge-search-input";
    searchInput.placeholder = "Filter templates, blocks, modules, aliases…";
    searchInput.setAttribute("aria-label", "Filter Magento blocks on page");

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "mageforge-search-clear";
    clearBtn.innerHTML = ICON_CLOSE;
    clearBtn.title = "Clear filter";
    clearBtn.setAttribute("aria-label", "Clear block search");
    clearBtn.hidden = true;

    searchInput.addEventListener("input", () => {
      this._blockSearchQuery = searchInput.value.trim().toLowerCase();
      clearBtn.hidden = !this._blockSearchQuery;
      this.refreshBlocksList();
    });

    clearBtn.onclick = (e) => {
      e.stopPropagation();
      searchInput.value = "";
      this._blockSearchQuery = "";
      clearBtn.hidden = true;
      this.refreshBlocksList();
      searchInput.focus();
    };

    searchBox.appendChild(searchIcon);
    searchBox.appendChild(searchInput);
    searchBox.appendChild(clearBtn);
    filterBar.appendChild(searchBox);

    // Filter pills
    const pills = document.createElement("div");
    pills.className = "mageforge-filter-pills";
    [
      ["all", "All"],
      ["overrides", "Overrides"],
      ["uncacheable", "No Cache"],
      ["slow", "Slow >50ms"],
    ].forEach(([filterKey, label]) => {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className =
        "mageforge-filter-pill" +
        ((this._blockFilterMode || "all") === filterKey ? " is-active" : "");
      pill.dataset.blockFilter = filterKey;
      pill.textContent = label;
      pill.onclick = (e) => {
        e.stopPropagation();
        this._blockFilterMode = filterKey;
        pills.querySelectorAll(".mageforge-filter-pill").forEach((btn) => {
          btn.classList.toggle(
            "is-active",
            btn.dataset.blockFilter === filterKey,
          );
        });
        this.refreshBlocksList();
      };
      pills.appendChild(pill);
    });
    filterBar.appendChild(pills);

    const body = document.createElement("div");
    body.className = "mageforge-tab-panel-body";

    this._blocksListContainer = document.createElement("div");
    this._blocksListContainer.className = "mageforge-block-list";
    body.appendChild(this._blocksListContainer);

    wrapper.appendChild(filterBar);
    wrapper.appendChild(body);

    return wrapper;
  },

  /**
   * Re-scan and render the filtered Magento block rows & update dock/nav counts.
   */
  refreshBlocksList() {
    const allBlocks = this.collectPageBlocks();

    // Update block count pills in Dock & Nav Rail + Overview Quick Stats
    if (this._dockBlocksCountEl) {
      this._dockBlocksCountEl.textContent = String(allBlocks.length);
    }
    if (this.menu) {
      const navBadge = this.menu.querySelector(
        '[data-tab-badges-for="blocks"] [data-type="count"]',
      );
      if (navBadge) {
        navBadge.textContent = String(allBlocks.length);
        navBadge.style.display = allBlocks.length > 0 ? "inline-flex" : "none";
      }
    }

    if (!this._blocksListContainer) return;
    this._blocksListContainer.innerHTML = "";

    const query = this._blockSearchQuery || "";
    const mode = this._blockFilterMode || "all";

    const filtered = allBlocks.filter((item) => {
      if (mode === "overrides" && !item.isOverride) return false;
      if (mode === "uncacheable" && !item.isUncacheable) return false;
      if (mode === "slow" && item.renderMs < 50) return false;

      if (!query) return true;
      const haystack = [
        item.data.template,
        item.data.block,
        item.data.module,
        item.data.alias,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });

    if (this._blocksSubtitleEl) {
      this._blocksSubtitleEl.textContent = `${filtered.length} of ${allBlocks.length} rendered Magento blocks`;
    }

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "mageforge-no-data";
      empty.innerHTML = `
        <div class="mageforge-no-data-icon">${ICON_BLOCKS}</div>
        <div class="mageforge-no-data-title">${
          allBlocks.length === 0
            ? "No Magento Block Hints Detected"
            : "No Matching Blocks"
        }</div>
        <div class="mageforge-no-data-desc">${
          allBlocks.length === 0
            ? "Block metadata hints are injected on uncached developer-mode renders."
            : "Try adjusting your search term or active filter pill."
        }</div>
      `;
      this._blocksListContainer.appendChild(empty);
      return;
    }

    filtered.forEach((entry) => {
      const row = document.createElement("div");
      row.className = "mageforge-block-row";
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");
      row.style.paddingLeft = `${10 + entry.depth * 12}px`;

      const main = document.createElement("div");
      main.className = "mageforge-block-row-main";

      const top = document.createElement("div");
      top.className = "mageforge-block-row-top";

      const tplSpan = document.createElement("span");
      tplSpan.className = "mageforge-block-row-template";
      tplSpan.textContent = formatShortTemplate(entry.data.template);
      tplSpan.title = entry.data.template || "";
      top.appendChild(tplSpan);

      const sub = document.createElement("div");
      sub.className = "mageforge-block-row-sub";
      const subParts = [];
      if (entry.data.module) subParts.push(entry.data.module);
      if (entry.data.alias) subParts.push(`#${entry.data.alias}`);
      else if (entry.data.block) {
        const shortBlock = entry.data.block.split("\\").slice(-2).join("\\");
        subParts.push(shortBlock);
      }
      sub.textContent = subParts.join(" · ") || "Block";

      main.appendChild(top);
      main.appendChild(sub);

      const badges = document.createElement("div");
      badges.className = "mageforge-block-row-badges";

      if (entry.isOverride) {
        const b = document.createElement("span");
        b.className = "mageforge-template-pill mageforge-template-pill--theme";
        b.textContent = "Override";
        badges.appendChild(b);
      }

      if (entry.isUncacheable) {
        const b = document.createElement("span");
        b.className = "mageforge-template-pill mageforge-template-pill--danger";
        b.textContent = "No Cache";
        badges.appendChild(b);
      }

      if (entry.renderMs > 0) {
        const b = document.createElement("span");
        b.className =
          "mageforge-template-pill " +
          (entry.renderMs >= 200
            ? "mageforge-template-pill--danger"
            : entry.renderMs >= 50
              ? "mageforge-template-pill--theme"
              : "mageforge-template-pill--vendor");
        b.textContent = `${entry.renderMs.toFixed(1)}ms`;
        badges.appendChild(b);
      }

      row.appendChild(main);
      row.appendChild(badges);

      row.addEventListener("mouseenter", () => {
        window.dispatchEvent(
          new CustomEvent("mageforge:toolbar:preview-element", {
            detail: { element: entry.el },
          }),
        );
      });

      row.addEventListener("mouseleave", () => {
        window.dispatchEvent(
          new CustomEvent("mageforge:toolbar:preview-element", {
            detail: { element: null },
          }),
        );
      });

      const selectBlock = (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.dispatchEvent(
          new CustomEvent("mageforge:toolbar:preview-element", {
            detail: { element: null },
          }),
        );
        window.dispatchEvent(
          new CustomEvent("mageforge:toolbar:inspect-element", {
            detail: {
              element: entry.el,
              scrollIntoView: true,
              openPanel: true,
            },
          }),
        );
      };

      row.onclick = selectBlock;
      row.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") selectBlock(e);
      };

      this._blocksListContainer.appendChild(row);
    });
  },
};
