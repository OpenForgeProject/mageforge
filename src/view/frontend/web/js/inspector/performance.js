/**
 * MageForge Inspector - Performance & Cache Tab + Web Vitals Tab Rendering
 */

export const performanceMethods = {
  /**
   * Render Performance tab content
   *
   * @param {HTMLElement} container - Tab content container
   * @param {HTMLElement|null} element - Inspected element
   * @return {void}
   */
  renderPerformanceTab(container, element) {
    // Guard: No element
    if (!element) {
      this.renderNoPerformanceData(container);
      return;
    }

    // Get block metadata (may be null)
    const blockData = this.getBlockMetaData(element);

    // Guard: No block data or missing cache data
    if (!blockData || !blockData.cache) {
      this.renderNoPerformanceData(container);
      return;
    }

    // Render cache section only
    this.renderCacheSection(container, blockData.cache);
  },

  /**
   * Render "No Performance Data" message
   */
  renderNoPerformanceData(container) {
    const noDataDiv = document.createElement("div");
    noDataDiv.className = "mageforge-no-data";
    noDataDiv.innerHTML = `
      <div class="mageforge-no-data-icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path></svg>
      </div>
      <div class="mageforge-no-data-title">No Cache Metadata</div>
      <div class="mageforge-no-data-desc">This element is outside a Magento template block with cache telemetry.</div>
    `;
    container.appendChild(noDataDiv);
  },

  /**
   * Render cache section
   */
  renderCacheSection(container, cacheData) {
    if (cacheData.pageCacheable === false) {
      const warningDiv = document.createElement("div");
      warningDiv.className = "mageforge-warning-box";
      warningDiv.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
        <div>
          <div class="mageforge-note-title">Full Page Cache Bypassed</div>
          <div class="mageforge-metric-subtext">Layout XML declares <code class="mageforge-code-tag">cacheable="false"</code> on this page.</div>
        </div>
      `;
      container.appendChild(warningDiv);
    }

    const cacheGrid = document.createElement("div");
    cacheGrid.className = "mageforge-meta-grid";

    const cacheableText = cacheData.cacheable ? "Cacheable" : "Not Cacheable";
    const cacheableColor = cacheData.cacheable ? "green" : "amber";
    const cacheableLabel =
      cacheData.pageCacheable === false
        ? "Block Cache (overridden)"
        : "Block Cache";
    cacheGrid.appendChild(
      this.createInfoSection(cacheableLabel, cacheableText, cacheableColor),
    );

    if (cacheData.cacheable) {
      const lifetimeText =
        cacheData.lifetime === null || cacheData.lifetime === 0
          ? "Unlimited"
          : `${cacheData.lifetime}s`;
      cacheGrid.appendChild(
        this.createInfoSection("Cache Lifetime", lifetimeText, "blue"),
      );
    }

    container.appendChild(cacheGrid);

    if (cacheData.key && cacheData.key !== "") {
      container.appendChild(
        this.createInfoSection("Cache Key", cacheData.key, "purple"),
      );
    }

    if (cacheData.tags && cacheData.tags.length > 0) {
      const tagsCard = document.createElement("div");
      tagsCard.className = "mageforge-info-section";
      const title = document.createElement("div");
      title.className = "mageforge-info-title mageforge-text-cyan";
      title.textContent = `Cache Tags (${cacheData.tags.length})`;
      const tagList = document.createElement("div");
      tagList.className = "mageforge-tag-list";
      cacheData.tags.forEach((t) => {
        const chip = document.createElement("span");
        chip.className = "mageforge-tag";
        chip.textContent = t;
        chip.title = "Click to copy cache tag";
        chip.onclick = (e) => {
          e.stopPropagation();
          navigator.clipboard?.writeText(t);
        };
        tagList.appendChild(chip);
      });
      tagsCard.appendChild(title);
      tagsCard.appendChild(tagList);
      container.appendChild(tagsCard);
    }
  },

  /**
   * Render Browser Metrics tab content (element-specific)
   *
   * @param {HTMLElement} container - Tab content container
   * @param {HTMLElement|null} element - Inspected element
   * @return {void}
   */
  renderBrowserMetricsTab(container, element) {
    if (!element) {
      this.renderNoBrowserMetrics(container);
      return;
    }

    let hasMetrics = false;

    if (this.renderRenderTimeMetric(container, element)) hasMetrics = true;
    if (this.renderLCPMetric(container, element)) hasMetrics = true;
    if (this.renderCLSMetric(container, element)) hasMetrics = true;
    if (this.renderElementTimingMetric(container, element)) hasMetrics = true;
    if (this.renderImageOptimizationMetric(container, element))
      hasMetrics = true;
    if (this.renderResourceMetric(container, element)) hasMetrics = true;

    if (!hasMetrics) {
      this.renderNoBrowserMetrics(container);
    }

    this.renderPageTimingsSection(container);
  },

  /**
   * Render page-level timing metrics (not element-specific)
   *
   * @param {HTMLElement} container
   */
  renderPageTimingsSection(container) {
    // Re-read if not yet cached or still 0 (init ran before load event)
    if (!this.pageTimings || this.pageTimings.domContentLoaded === 0) {
      this.cachePageTimings();
    }

    if (!this.pageTimings || this.pageTimings.domContentLoaded === 0) {
      return;
    }

    const divider = document.createElement("div");
    divider.className = "mageforge-section-divider";
    divider.textContent = "Global Page Metrics";
    container.appendChild(divider);

    const dclColor =
      this.pageTimings.domContentLoaded < 1500
        ? "#34d399"
        : this.pageTimings.domContentLoaded < 3000
          ? "#f59e0b"
          : "#ef4444";
    container.appendChild(
      this.createInfoSection(
        "DOM Content Loaded",
        `${this.pageTimings.domContentLoaded} ms`,
        dclColor,
      ),
    );

    if (this.pageTimings.loadComplete > 0) {
      const loadColor =
        this.pageTimings.loadComplete < 2500
          ? "#34d399"
          : this.pageTimings.loadComplete < 5000
            ? "#f59e0b"
            : "#ef4444";
      container.appendChild(
        this.createInfoSection(
          "Page Load Complete",
          `${this.pageTimings.loadComplete} ms`,
          loadColor,
        ),
      );
    }
  },

  renderRenderTimeMetric(container, element) {
    const blockData = this.getBlockMetaData(element);
    if (blockData && blockData.performance) {
      const renderTime = parseFloat(blockData.performance.renderTime);
      const color = this.getRenderTimeColor(renderTime);
      const formattedTime = `${blockData.performance.renderTime} ms`;
      const section = this.createInfoSection(
        "PHP Render Time",
        formattedTime,
        color,
      );

      const desc = document.createElement("div");
      desc.className = "mageforge-metric-subtext";
      desc.textContent = "Server-side processing time for this Magento block";
      section.appendChild(desc);

      container.appendChild(section);
      return true;
    }
    return false;
  },

  renderLCPMetric(container, element) {
    if (this.webVitals.lcp && this.webVitals.lcp.element) {
      const isLCP =
        this.webVitals.lcp.element === element ||
        element.contains(this.webVitals.lcp.element);
      if (isLCP) {
        const lcpValue = this.webVitals.lcp.value.toFixed(0);
        const lcpColor =
          lcpValue < 2500 ? "green" : lcpValue < 4000 ? "amber" : "red";
        container.appendChild(
          this.createInfoSection(
            "LCP (Largest Contentful Paint)",
            `${lcpValue} ms — Critical LCP Element`,
            lcpColor,
          ),
        );
        return true;
      }
    }
    return false;
  },

  renderCLSMetric(container, element) {
    const elementCLS = this.getElementCLS(element);
    if (elementCLS > 0) {
      const clsColor =
        elementCLS < 0.1
          ? "#34d399"
          : elementCLS < 0.25
            ? "#f59e0b"
            : "#ef4444";
      container.appendChild(
        this.createInfoSection(
          "CLS (Layout Shift)",
          elementCLS.toFixed(3),
          clsColor,
        ),
      );
      const stabilityScore = Math.max(0, 1 - elementCLS * 4).toFixed(2);
      const stabilityColor =
        stabilityScore > 0.75
          ? "#34d399"
          : stabilityScore > 0.5
            ? "#f59e0b"
            : "#ef4444";
      container.appendChild(
        this.createInfoSection(
          "Layout Stability Score",
          stabilityScore,
          stabilityColor,
        ),
      );
      return true;
    }
    return false;
  },

  renderElementTimingMetric(container, element) {
    const elementTiming = this.getElementTiming(element);
    if (elementTiming) {
      const timingValue = (
        elementTiming.renderTime || elementTiming.loadTime
      ).toFixed(0);
      const timingColor =
        timingValue < 2500
          ? "#34d399"
          : timingValue < 4000
            ? "#f59e0b"
            : "#ef4444";
      container.appendChild(
        this.createInfoSection(
          "Element Timing",
          `${timingValue} ms (${elementTiming.identifier})`,
          timingColor,
        ),
      );
      return true;
    }
    return false;
  },

  renderImageOptimizationMetric(container, element) {
    const imageAnalysis = this.analyzeImageOptimization(element);
    if (imageAnalysis) {
      const modernScore =
        imageAnalysis.totalImages > 0
          ? (
              (imageAnalysis.modernFormats / imageAnalysis.totalImages) *
              100
            ).toFixed(0)
          : 0;
      const modernColor =
        modernScore > 75 ? "#34d399" : modernScore > 25 ? "#f59e0b" : "#ef4444";
      container.appendChild(
        this.createInfoSection(
          "Modern Image Formats",
          `${modernScore}% (${imageAnalysis.modernFormats}/${imageAnalysis.totalImages})`,
          modernColor,
        ),
      );

      const responsiveScore =
        imageAnalysis.totalImages > 0
          ? (
              (imageAnalysis.hasResponsive / imageAnalysis.totalImages) *
              100
            ).toFixed(0)
          : 0;
      const responsiveColor =
        responsiveScore > 75
          ? "#34d399"
          : responsiveScore > 25
            ? "#f59e0b"
            : "#ef4444";
      const responsiveText = `${imageAnalysis.hasResponsive} of ${imageAnalysis.totalImages} ${imageAnalysis.totalImages === 1 ? "image uses" : "images use"} srcset`;
      container.appendChild(
        this.createInfoSection(
          "Adaptive Images (srcset)",
          responsiveText,
          responsiveColor,
        ),
      );

      if (imageAnalysis.oversized > 0) {
        container.appendChild(
          this.createInfoSection(
            "Oversized Images",
            `${imageAnalysis.oversized} oversized`,
            "#ef4444",
          ),
        );
      }

      if (imageAnalysis.issues.length > 0) {
        const issuesText = imageAnalysis.issues.slice(0, 3).join(" • ");
        const moreText =
          imageAnalysis.issues.length > 3
            ? ` (+${imageAnalysis.issues.length - 3} more)`
            : "";
        container.appendChild(
          this.createInfoSection(
            "Optimization Tips",
            issuesText + moreText,
            "#f59e0b",
          ),
        );
      }
      return true;
    }
    return false;
  },

  renderResourceMetric(container, element) {
    const elementResources = this.getElementResources(element);
    if (elementResources.count > 0) {
      this.renderElementResourceMetrics(container, elementResources);
      return true;
    }
    return false;
  },

  /**
   * Render no browser metrics message
   */
  renderNoBrowserMetrics(container) {
    const noDataDiv = document.createElement("div");
    noDataDiv.className = "mageforge-no-data";
    noDataDiv.innerHTML = `
      <div class="mageforge-no-data-icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
      </div>
      <div class="mageforge-no-data-title">No Element-Specific Browser Metrics</div>
      <div class="mageforge-no-data-desc">This element recorded no layout shifts, LCP candidate entry, or media resources.</div>
    `;
    container.appendChild(noDataDiv);
  },

  /**
   * Render resource metrics for specific element
   *
   * @param {HTMLElement} container
   * @param {object} resourceData
   */
  renderElementResourceMetrics(container, resourceData) {
    const sizeText = this.formatResourceSize(resourceData.size);
    const resourceLabel = this.determineResourceLabel(resourceData);

    container.appendChild(
      this.createInfoSection(
        "Element Resources",
        `${resourceData.count} ${resourceLabel} (${sizeText})`,
        "#60a5fa",
      ),
    );

    this.renderResourceBreakdown(container, resourceData);
  },

  formatResourceSize(size) {
    if (size < 1024) {
      return `${size} B`;
    } else if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(1)} KB`;
    } else {
      return `${(size / (1024 * 1024)).toFixed(2)} MB`;
    }
  },

  /**
   * Get stats about active resource types
   */
  getResourceTypeStats(resourceData) {
    const definitions = [
      { key: "img", label: "Image", plural: "Images" },
      { key: "script", label: "Script", plural: "Scripts" },
      { key: "css", label: "Stylesheet", plural: "Stylesheets" },
      { key: "font", label: "Font", plural: "Fonts" },
      { key: "other", label: "Resource", plural: "Resources" },
    ];

    const activeTypes = definitions
      .map((def) => ({ ...def, count: resourceData.byType[def.key] }))
      .filter((item) => item.count > 0);

    return {
      activeTypes,
      typeCount: activeTypes.length,
    };
  },

  determineResourceLabel(resourceData) {
    const { activeTypes, typeCount } = this.getResourceTypeStats(resourceData);

    if (typeCount === 1) {
      const type = activeTypes[0];
      return type.count === 1 ? type.label : type.plural;
    }
    return resourceData.count === 1 ? "Resource" : "Resources";
  },

  renderResourceBreakdown(container, resourceData) {
    const { activeTypes, typeCount } = this.getResourceTypeStats(resourceData);

    if (typeCount > 1) {
      const typesText = activeTypes
        .map((t) => `${t.plural}: ${t.count}`)
        .join(", ");

      container.appendChild(
        this.createInfoSection("Resource Types", typesText, "#a78bfa"),
      );
    }
  },

  /**
   * Analyze image optimization for element
   *
   * @param {HTMLElement} element
   * @return {object|null} Image optimization metrics
   */
  analyzeImageOptimization(element) {
    // Find all images in/on element
    const images =
      element.tagName === "IMG"
        ? [element]
        : Array.from(element.querySelectorAll("img"));
    if (images.length === 0) return null;

    const analysis = {
      totalImages: images.length,
      modernFormats: 0,
      hasResponsive: 0,
      oversized: 0,
      issues: [],
    };

    images.forEach((img, idx) => {
      const src = img.currentSrc || img.src;
      if (!src) return;

      // Check modern formats (WebP, AVIF)
      if (src.match(/\.(webp|avif)$/i)) {
        analysis.modernFormats++;
      } else if (src.match(/\.(jpg|jpeg|png|gif)$/i)) {
        analysis.issues.push(`Image ${idx + 1}: Consider WebP/AVIF format`);
      }

      // Check responsive images
      if (img.hasAttribute("srcset") || img.hasAttribute("sizes")) {
        analysis.hasResponsive++;
      } else if (img.width > 400) {
        analysis.issues.push(
          `Image ${idx + 1}: Missing srcset for responsive optimization`,
        );
      }

      // Check oversizing (rendered size vs natural size)
      if (img.naturalWidth && img.width) {
        const oversizeRatio = img.naturalWidth / img.width;
        if (oversizeRatio > 1.5) {
          analysis.oversized++;
          const wastedPercent = Math.round((1 - 1 / oversizeRatio) * 100);
          analysis.issues.push(
            `Image ${idx + 1}: ${wastedPercent}% oversized (${img.naturalWidth}px served, ${img.width}px displayed)`,
          );
        }
      }
    });

    return analysis;
  },
};
