/**
 * MageForge Inspector - Sub-Tab System & Structure Rendering (SVG-based)
 */

const TAB_ICON_STRUCTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>';

const TAB_ICON_A11Y =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"></path><circle cx="12" cy="12" r="3"></circle></svg>';

const TAB_ICON_CACHE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path></svg>';

const TAB_ICON_VITALS =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>';

const ICON_INHERITED =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 11 12 6 7 11"></polyline><line x1="12" y1="6" x2="12" y2="18"></line></svg>';

export const tabsMethods = {
  /**
   * Create sub-tab bar and scrollable content region inside mount root.
   */
  createTabSystem(data, element, mountRoot = null) {
    const targetMount = mountRoot || this.getUnifiedHost() || this.infoBadge;
    if (!targetMount) return;

    const tabContainer = document.createElement("div");
    tabContainer.className = "mageforge-tabs-container";

    const tabHeader = document.createElement("div");
    tabHeader.className = "mageforge-tabs-header";

    const tabs = [
      { id: "structure", label: "Structure", icon: TAB_ICON_STRUCTURE },
      { id: "accessibility", label: "Accessibility", icon: TAB_ICON_A11Y },
      { id: "performance", label: "Cache", icon: TAB_ICON_CACHE },
      { id: "core-web-vitals", label: "Web Vitals", icon: TAB_ICON_VITALS },
    ];

    const tabContentContainer = document.createElement("div");
    tabContentContainer.className = "mageforge-tab-content-scroll";

    tabs.forEach((tab) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className =
        "mageforge-tab-button" + (this.activeTab === tab.id ? " active" : "");
      button.innerHTML = `${tab.icon}<span></span>`;
      button.querySelector("span").textContent = tab.label;

      button.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.switchTab(tab.id, data, element);
      };

      tabHeader.appendChild(button);
    });

    tabContainer.appendChild(tabHeader);
    tabContainer.appendChild(tabContentContainer);
    targetMount.appendChild(tabContainer);

    this.renderTabContent(this.activeTab, data, tabContentContainer, element);
  },

  /**
   * Switch active Inspector sub-tab.
   */
  switchTab(tabId, _data, element) {
    this.activeTab = tabId;
    const targetElement =
      element || this.selectedElement || this.hoveredElement;
    if (targetElement) {
      this.renderInspectorView(targetElement);
    }
  },

  /**
   * Render content for active sub-tab.
   */
  renderTabContent(tabId, data, container, element) {
    container.innerHTML = "";

    if (tabId === "structure") {
      this.renderStructureTab(data, container, element);
    } else if (tabId === "accessibility") {
      this.renderAccessibilityTab(container, element);
    } else if (tabId === "performance") {
      this.renderPerformanceTab(container, element);
    } else if (tabId === "core-web-vitals") {
      this.renderBrowserMetricsTab(container, element);
    }
  },

  /**
   * Render Structure tab content.
   */
  renderStructureTab(data, container, element) {
    const isDirectBlock = element?.hasAttribute?.("data-mageforge-id");
    const hasTemplateData = data.template || data.blockClass || data.module;

    if (!hasTemplateData) {
      this.renderStructureWithParentData(container, element);
      return;
    }

    if (!isDirectBlock) {
      const inheritanceNote = document.createElement("div");
      inheritanceNote.className = "mageforge-inheritance-note";
      inheritanceNote.innerHTML = `
        <span>${ICON_INHERITED}</span>
        <div>
          <div class="mageforge-note-title">Rendered inside Parent Block</div>
          <div class="mageforge-metric-subtext">Element <code class="mageforge-code-tag">&lt;${element.tagName.toLowerCase()}&gt;</code> belongs to the Magento block below.</div>
        </div>
      `;
      container.appendChild(inheritanceNote);
    }

    this.renderStructureSections(data, container, element);
  },

  /**
   * Walk up DOM to find nearest parent Magento block if direct data is absent.
   */
  renderStructureWithParentData(container, element) {
    let parent = element?.parentElement;
    let maxDepth = 12;

    while (parent && maxDepth > 0) {
      const parentBlock = this.findBlockForElement(parent);
      if (parentBlock) {
        this.renderInheritedStructure(container, element, parentBlock);
        return;
      }
      parent = parent.parentElement;
      maxDepth--;
    }

    this.renderNoTemplateData(container, element);
  },

  renderInheritedStructure(container, element, parentBlock) {
    const src = parentBlock.data || {};
    const parentData = {
      template: src.template || "",
      block: src.block || "",
      module: src.module || "",
      viewModel: src.viewModel || "",
      parent: src.parent || "",
      alias: src.alias || "",
      override: src.override || "0",
      blockClass: src.block || "",
      parentBlock: src.parent || "",
      blockAlias: src.alias || "",
      isOverride: src.override === "1",
      cmsBlockId: src.cmsBlockId || "",
    };

    const inheritanceNote = document.createElement("div");
    inheritanceNote.className = "mageforge-inheritance-note";
    inheritanceNote.innerHTML = `
      <span>${ICON_INHERITED}</span>
      <div>
        <div class="mageforge-note-title">Inherited from Parent Block</div>
        <div class="mageforge-metric-subtext">Element <code class="mageforge-code-tag">&lt;${element.tagName.toLowerCase()}&gt;</code> is rendered inside this Magento block.</div>
      </div>
    `;
    container.appendChild(inheritanceNote);

    this.renderStructureSections(parentData, container, element);
  },

  renderNoTemplateData(container, element) {
    const noDataDiv = document.createElement("div");
    noDataDiv.className = "mageforge-no-data";
    noDataDiv.innerHTML = `
      <div class="mageforge-no-data-icon">${TAB_ICON_STRUCTURE}</div>
      <div class="mageforge-no-data-title">No Magento Block Metadata</div>
      <div class="mageforge-no-data-desc">This <code class="mageforge-code-tag">&lt;${element.tagName.toLowerCase()}&gt;</code> element lies outside instrumented Magento template blocks.</div>
    `;
    container.appendChild(noDataDiv);
  },

  /**
   * Render Template IDE card + Block metadata grid.
   */
  renderStructureSections(data, container, element) {
    if (data.template && typeof this.createTemplateSection === "function") {
      container.appendChild(this.createTemplateSection(data, element));
    } else if (data.template) {
      container.appendChild(
        this.createInfoSection("Template", data.template, "blue"),
      );
    }

    if (data.blockClass) {
      container.appendChild(
        this.createInfoSection("Block Class", data.blockClass, "purple"),
      );
    }

    // Secondary metadata in a crisp 2-column grid when multiple fields exist
    const secondary = [];
    if (data.module) {
      secondary.push(this.createInfoSection("Module", data.module, "amber"));
    }
    if (data.blockAlias) {
      secondary.push(
        this.createInfoSection("Layout Alias", data.blockAlias, "green"),
      );
    }
    if (data.parentBlock) {
      secondary.push(
        this.createInfoSection("Parent Block", data.parentBlock, "orange"),
      );
    }
    if (data.cmsBlockId) {
      secondary.push(
        this.createInfoSection("CMS Block ID", data.cmsBlockId, "purple"),
      );
    }

    if (secondary.length > 0) {
      const grid = document.createElement("div");
      grid.className = "mageforge-meta-grid";
      secondary.forEach((sec) => grid.appendChild(sec));
      container.appendChild(grid);
    }

    if (data.viewModel) {
      container.appendChild(
        this.createInfoSection("ViewModel", data.viewModel, "cyan"),
      );
    }
  },
};
