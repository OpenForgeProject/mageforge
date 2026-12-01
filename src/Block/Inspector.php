<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Block;

use Magento\Framework\App\Area;
use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\App\State;
use Magento\Framework\Component\ComponentRegistrar;
use Magento\Framework\Component\ComponentRegistrarInterface;
use Magento\Framework\View\Design\ThemeInterface;
use Magento\Framework\View\DesignInterface;
use Magento\Framework\View\Element\Template;
use Magento\Framework\View\Element\Template\Context;
use OpenForgeProject\MageForge\Model\Config\Inspector as InspectorConfig;
use OpenForgeProject\MageForge\Model\ThemeList;
use OpenForgeProject\MageForge\Service\DeveloperAccessChecker;
use OpenForgeProject\MageForge\Service\Inspector\HostPathDetector;
use OpenForgeProject\MageForge\Service\Inspector\OverrideTokenManager;

/**
 * Block for MageForge Inspector
 *
 * Only renders inspector assets when in developer mode, enabled in config, and from allowed IP
 *
 * @phpstan-import-type DetectedHostPaths from HostPathDetector
 */
class Inspector extends Template
{
    /**
     * @var array<string, string>|null
     * @phpstan-var DetectedHostPaths|null
     */
    private ?array $detectedHostPaths = null;

    /**
     * @param Context $context
     * @param State $state
     * @param ScopeConfigInterface $scopeConfig
     * @param DeveloperAccessChecker $developerAccessChecker
     * @param OverrideTokenManager $overrideTokenManager
     * @param ThemeList $themeList
     * @param ComponentRegistrarInterface $componentRegistrar
     * @param DirectoryList $directoryList
     * @param DesignInterface $design
     * @param HostPathDetector $hostPathDetector
     * @param array $data
     * @phpstan-param array<string, mixed> $data
     */
    public function __construct(
        Context $context,
        private readonly State $state,
        private readonly ScopeConfigInterface $scopeConfig,
        private readonly DeveloperAccessChecker $developerAccessChecker,
        private readonly OverrideTokenManager $overrideTokenManager,
        private readonly ThemeList $themeList,
        private readonly ComponentRegistrarInterface $componentRegistrar,
        private readonly DirectoryList $directoryList,
        private readonly DesignInterface $design,
        private readonly HostPathDetector $hostPathDetector,
        array $data = [],
    ) {
        parent::__construct($context, $data);
    }

    /**
     * Check if inspector should be rendered
     *
     * @return bool
     */
    public function shouldRender(): bool
    {
        // Check developer mode
        if ($this->state->getMode() !== State::MODE_DEVELOPER) {
            return false;
        }

        // Check if inspector is enabled in configuration
        if (!$this->scopeConfig->isSetFlag(InspectorConfig::XML_PATH_ENABLED, InspectorConfig::SCOPE_STORE)) {
            return false;
        }

        // Check if current IP is allowed
        if (!$this->developerAccessChecker->isDevAllowed()) {
            return false;
        }

        return true;
    }

    /**
     * Get CSS file URL
     *
     * @return string
     */
    public function getCssUrl(): string
    {
        return $this->getViewFileUrl('OpenForgeProject_MageForge::css/inspector.css');
    }

    /**
     * Get Toolbar CSS file URL
     *
     * @return string
     */
    public function getToolbarCssUrl(): string
    {
        return $this->getViewFileUrl('OpenForgeProject_MageForge::css/toolbar.css');
    }

    /**
     * Get JS file URL
     *
     * @return string
     */
    public function getJsUrl(): string
    {
        return $this->getViewFileUrl('OpenForgeProject_MageForge::js/inspector.js');
    }

    /**
     * Get Toolbar JS file URL
     *
     * @return string
     */
    public function getToolbarJsUrl(): string
    {
        return $this->getViewFileUrl('OpenForgeProject_MageForge::js/toolbar.js');
    }

    /**
     * Get local Alpine.js fallback URL
     *
     * @return string
     */
    public function getAlpineJsUrl(): string
    {
        return $this->getViewFileUrl('OpenForgeProject_MageForge::js/lib/alpine.min.js');
    }

    /**
     * Whether button labels should be displayed in the toolbar
     *
     * @return bool
     */
    public function getShowButtonLabels(): bool
    {
        $value = $this->scopeConfig->getValue(
            InspectorConfig::XML_PATH_SHOW_BUTTON_LABELS,
            InspectorConfig::SCOPE_STORE,
        );
        // Default to true when not explicitly set to '0'
        return !is_string($value) || $value !== '0';
    }

    /**
     * Get configured theme
     *
     * @return string
     */
    public function getTheme(): string
    {
        $value = $this->scopeConfig->getValue(InspectorConfig::XML_PATH_THEME, InspectorConfig::SCOPE_STORE);
        return is_string($value) && $value !== '' ? $value : InspectorConfig::DEFAULT_THEME;
    }

    /**
     * Get configured toolbar position
     *
     * @return string
     */
    public function getPosition(): string
    {
        $value = $this->scopeConfig->getValue(InspectorConfig::XML_PATH_POSITION, InspectorConfig::SCOPE_STORE);
        return is_string($value) && $value !== '' ? $value : InspectorConfig::DEFAULT_POSITION;
    }

    /**
     * Whether keyboard shortcuts are enabled for toolbar and inspector
     *
     * @return bool
     */
    public function getKeyboardShortcutsEnabled(): bool
    {
        $value = $this->scopeConfig->getValue(
            InspectorConfig::XML_PATH_KEYBOARD_SHORTCUTS_ENABLED,
            InspectorConfig::SCOPE_STORE,
        );
        // Default to true when not explicitly set to '0'
        return !is_string($value) || $value !== '0';
    }

    /**
     * Get configured toolbar keyboard shortcut
     *
     * @return string
     */
    public function getToolbarShortcut(): string
    {
        $value = $this->scopeConfig->getValue(InspectorConfig::XML_PATH_TOOLBAR_SHORTCUT, InspectorConfig::SCOPE_STORE);
        return is_string($value) && $value !== '' ? $value : InspectorConfig::DEFAULT_TOOLBAR_SHORTCUT;
    }

    /**
     * Get configured inspector keyboard shortcut
     *
     * @return string
     */
    public function getInspectorShortcut(): string
    {
        $value = $this->scopeConfig->getValue(
            InspectorConfig::XML_PATH_INSPECTOR_SHORTCUT,
            InspectorConfig::SCOPE_STORE,
        );
        return is_string($value) && $value !== '' ? $value : InspectorConfig::DEFAULT_INSPECTOR_SHORTCUT;
    }

    /**
     * Get URL for the 1-click template override endpoint
     *
     * @return string
     */
    public function getOverrideUrl(): string
    {
        return $this->getUrl('mageforge/inspector/override');
    }

    /**
     * Get HMAC security token for 1-click template override requests
     *
     * @return string
     */
    public function getOverrideToken(): string
    {
        return $this->overrideTokenManager->generate();
    }

    /**
     * Get normalized Magento root path on the server
     *
     * @return string
     */
    public function getMagentoRoot(): string
    {
        return rtrim(str_replace('\\', '/', $this->directoryList->getRoot()), '/');
    }

    /**
     * Get auto-detected host Magento root path from DDEV/container mounts when available
     *
     * @return string
     */
    public function getDetectedHostRoot(): string
    {
        return $this->getDetectedHostPaths()['hostRoot'];
    }

    /**
     * Get auto-detected external container=host bind-mount mappings when available
     *
     * @return string
     */
    public function getDetectedExternalMappings(): string
    {
        return $this->getDetectedHostPaths()['externalMappings'];
    }

    /**
     * Memoize container mount path detection per block instance
     *
     * @return array<string, string>
     * @phpstan-return DetectedHostPaths
     */
    private function getDetectedHostPaths(): array
    {
        if ($this->detectedHostPaths === null) {
            $this->detectedHostPaths = $this->hostPathDetector->detect();
        }

        return $this->detectedHostPaths;
    }

    /**
     * Get currently active frontend theme code
     *
     * @return string
     */
    public function getActiveThemeCode(): string
    {
        /** @var ThemeInterface|null $theme */
        $theme = $this->design->getDesignTheme();

        return $theme instanceof ThemeInterface ? $theme->getCode() : '';
    }

    /**
     * Get registered frontend themes as JSON metadata for the target theme selector
     *
     * Editable themes (outside vendor/, e.g. app/design/frontend/...) are sorted first.
     *
     * @return string
     */
    public function getFrontendThemesJson(): string
    {
        $root = $this->getMagentoRoot();
        $editable = [];
        $readOnly = [];

        foreach ($this->themeList->getAllThemes() as $theme) {
            if ($theme->getArea() !== Area::AREA_FRONTEND) {
                continue;
            }

            $code = $theme->getCode();
            if ($code === '') {
                continue;
            }

            $fullPath = $theme->getFullPath();
            $themePath = is_string($fullPath) && $fullPath !== ''
                ? $this->componentRegistrar->getPath(ComponentRegistrar::THEME, $fullPath)
                : null;
            $relativePath = '';
            if (is_string($themePath) && $themePath !== '') {
                $normalizedPath = rtrim(str_replace('\\', '/', $themePath), '/');
                $relativePath = $root !== '' && str_starts_with($normalizedPath, $root . '/')
                    ? substr($normalizedPath, strlen($root) + 1)
                    : $normalizedPath;
            }

            $isEditable = $relativePath !== '' && !str_starts_with($relativePath, 'vendor/');
            $entry = [
                'code' => $code,
                'path' => $relativePath,
                'editable' => $isEditable,
            ];

            if ($isEditable) {
                $editable[$code] = $entry;
            } else {
                $readOnly[$code] = $entry;
            }
        }

        ksort($editable);
        ksort($readOnly);

        $encoded = json_encode(
            array_values([...$editable, ...$readOnly]),
            JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE,
        );

        return $encoded !== false ? $encoded : '[]';
    }

    /**
     * Render block HTML
     *
     * @return string
     */
    protected function _toHtml(): string
    {
        if (!$this->shouldRender()) {
            return '';
        }

        return parent::_toHtml();
    }
}
