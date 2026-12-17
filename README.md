# MageForge for Magento 2

![Mageforge Hero](./.github/assets/MageForge-Header.png)

[![Release](https://img.shields.io/github/v/release/OpenForgeProject/mageforge)](https://github.com/OpenForgeProject/mageforge/releases)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)
[![Downloads](https://img.shields.io/packagist/dt/openforgeproject/mageforge)](https://packagist.org/packages/openforgeproject/mageforge)
[![PHP](https://img.shields.io/packagist/dependency-v/openforgeproject/mageforge/php?logo=php&logoColor=white)](composer.json)

[![PHPUnit](https://github.com/OpenForgeProject/mageforge/actions/workflows/phpunit.yml/badge.svg?branch=main)](https://github.com/OpenForgeProject/mageforge/actions/workflows/phpunit.yml)
[![Coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FOpenForgeProject%2Fmageforge%2Fbadges%2Fcoverage.json)](https://github.com/OpenForgeProject/mageforge/actions/workflows/phpunit.yml)
[![Mutation Score](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FOpenForgeProject%2Fmageforge%2Fbadges%2Fmsi.json)](https://github.com/OpenForgeProject/mageforge/actions/workflows/phpunit.yml)
[![Functional Tests](https://github.com/OpenForgeProject/mageforge/actions/workflows/functional-tests.yml/badge.svg?branch=main)](https://github.com/OpenForgeProject/mageforge/actions/workflows/functional-tests.yml)
[![Magento Compatibility](https://github.com/OpenForgeProject/mageforge/actions/workflows/magento-compatibility.yml/badge.svg?branch=main)](https://github.com/OpenForgeProject/mageforge/actions/workflows/magento-compatibility.yml)

[![PHPCS](https://github.com/OpenForgeProject/mageforge/actions/workflows/phpcs.yml/badge.svg?branch=main)](https://github.com/OpenForgeProject/mageforge/actions/workflows/phpcs.yml)
[![Static Analysis](https://github.com/OpenForgeProject/mageforge/actions/workflows/static-analysis.yml/badge.svg?branch=main)](https://github.com/OpenForgeProject/mageforge/actions/workflows/static-analysis.yml)
[![Lint](https://github.com/OpenForgeProject/mageforge/actions/workflows/lint.yml/badge.svg?branch=main)](https://github.com/OpenForgeProject/mageforge/actions/workflows/lint.yml)

MageForge is a powerful CLI toolkit for Magento 2 front-end development. It simplifies theme building workflows, supports multiple theme types (Magento Standard, Hyvä, TailwindCSS, custom), and includes developer tools like the Frontend Inspector.

## Table of Contents

- [Requirements](#requirements)
- [Supported Theme Types](#supported-theme-types)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Frontend Inspector](#frontend-inspector)
- [Commands Reference](#commands-reference)
- [Documentation](#documentation)
- [Get your Merch](#get-your-merch)
- [Credits](#credits)

> **Contributor?** Jump to the [Development Guide](./docs/development.md).

## Requirements

- Magento 2.4.7+ (tested on 2.4.7-p10, 2.4.8-p5, 2.4.9)
- PHP 8.3+
- Node.js (LTS recommended)
- Composer

## Supported Theme Types

![Mageforge Hero](./.github/assets/MageForge-cli-chooser.png)

| Theme Type                   | Support Status                                             |
| ---------------------------- | ---------------------------------------------------------- |
| Magento Standard             | ✅ Supported                                               |
| Hyvä (TailwindCSS 3.x / 4.x) | ✅ Supported                                               |
| Hyvä Checkout                | ✅ Supported                                               |
| Hyvä Fallback                | ✅ Supported                                               |
| Custom TailwindCSS (no Hyvä) | ✅ Supported                                               |
| Avanta B2B                   | ✅ Supported                                               |
| Your Custom Theme            | [Create your own Builder](./docs/custom_theme_builders.md) |

## Installation

1. Install via Composer:

   ```bash
   composer require openforgeproject/mageforge
   ```

2. Enable the module:

   ```bash
   bin/magento module:enable OpenForgeProject_MageForge
   bin/magento setup:upgrade
   ```

## Quick Start

```bash
# 1. List available themes
bin/magento mageforge:theme:list

# 2. Build a theme
bin/magento mageforge:theme:build Magento/luma

# 3. Watch for changes (development mode)
bin/magento mageforge:theme:watch Magento/luma
```

See [Commands Reference](./docs/commands_reference.md) for the full command list with options and examples.

## Frontend Inspector

MageForge includes a unified in-browser DevTools dock and panel (strictly CSS-isolated from storefront styles across Luma, Hyvä, and custom themes) for auditing pages and inspecting Magento blocks, templates, cache telemetry, and Web Vitals.

**Features:**

- **Unified DevTools Dock & Panel** — Switch between a resizable floating popover and a resizable docked right-hand sidebar drawer in Dark, Light, or Auto colour schemes
- **Interactive Element Inspector** — Compact non-intrusive Hover-HUD on storefront elements, interactive layout/DOM breadcrumbs, and `↑` / `↓` parent/child stepping
- **Page Block & Template Explorer** — Searchable, filterable tree of every rendered Magento block on the page (`All`, `Overrides`, `No Cache`, `Slow >50ms`) with live hover highlighting
- **Main-Thread & Core Web Vitals Profiler** — Live browser `PerformanceObserver` telemetry for TTFB & `Server-Timing` waterfalls, Google 4-phase `LCP` breakdown, `CLS` layout-shift culprits mapped to Magento `.phtml` blocks, runtime Magento AJAX/GraphQL/`customer-data` requests, Long Tasks (`>50 ms`) & `TBT`, Chromium `long-animation-frame` (LoAF) script/reflow attribution, render-blocking resources, and `INP` interactions
- **27 Automated Storefront Audits** — Accessibility (WCAG), SEO, Performance (including Main-Thread Blockers), HTML Quality, and Schema/JSON-LD checks with 1-click **Inspect** handoff from any finding straight to its `.phtml` template
- **1-Click Open in IDE & Template Override** — Open templates in PhpStorm, VS Code, Cursor, Zed, Sublime Text, or custom URLs (with automatic zero-config DDEV bind-mount / Mutagen host-path detection) or copy overrides into editable `app/design/frontend` themes
- **Unified Settings Hub** — Browser-persisted preferences for dock corner, panel layout and custom dimensions, dock labels, default override target theme, and IDE path mappings

### Screenshot

![Mageforge Toolbar](./.github/assets/MageForge-Toolbar.jpeg)

**Enable:**

```bash
bin/magento mageforge:theme:inspector enable
```

The Inspector can also be enabled in Admin: `Stores > Configuration > MageForge > Frontend Inspector`

**Use in Browser:**

- Toggle: `Ctrl+Shift+I` (Windows/Linux) or `Cmd+Option+I` (macOS)
- Hover over elements to inspect; click to lock on a specific block

> **Note:** Requires Developer Mode. If not already active, run `bin/magento deploy:mode:set developer`.

## Commands Reference

See the dedicated [Commands Reference](./docs/commands_reference.md) for complete documentation of all MageForge commands, including:

- Theme commands (`list`, `build`, `watch`, `clean`, `inspector`)
- Hyvä commands (`tokens`, `compatibility:check` including the Tailwind CSS v4 readiness check)
- System commands (`version`, `check`)
- Options, arguments, and usage examples

## Documentation

- [Commands Reference](./docs/commands_reference.md) — Full command documentation
- [Custom Theme Builders](./docs/custom_theme_builders.md) — Extend MageForge for custom themes
- [Development Guide](./docs/development.md) — Local dev setup, workflow, and contribution guide

## Get your Merch

[![Mageforge Hero](./.github/assets/MageForge-Merch.jpg)](https://mageforge.myspreadshop.de/)

## Support

- **Bugs / Features:** [GitHub Issues](https://github.com/OpenForgeProject/mageforge/issues)
- **Discussions:** [GitHub Discussions](https://github.com/OpenForgeProject/mageforge/discussions)
- **Contributing:** See [Contributing Guidelines](./CONTRIBUTING.md)

## Credits

MageForge uses the following third-party libraries:

| Library                                 | Author   | License                                                         |
| --------------------------------------- | -------- | --------------------------------------------------------------- |
| [Tabler Icons](https://tabler.io/icons) | codecalm | [MIT](https://github.com/tabler/tabler-icons/blob/main/LICENSE) |

---

## Special Thanks

A big thank you to **[e3n-team](https://github.com/e3n-team)** for their continuous support and collaboration in the further development of MageForge.

Your contributions have been invaluable!

---

Thank you for using MageForge!
