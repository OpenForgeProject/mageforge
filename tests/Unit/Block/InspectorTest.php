<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Block;

use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\App\State;
use Magento\Framework\Component\ComponentRegistrar;
use Magento\Framework\Component\ComponentRegistrarInterface;
use Magento\Framework\UrlInterface;
use Magento\Framework\View\DesignInterface;
use Magento\Framework\View\Element\Template\Context;
use OpenForgeProject\MageForge\Block\Inspector;
use OpenForgeProject\MageForge\Model\Config\Inspector as InspectorConfig;
use OpenForgeProject\MageForge\Model\ThemeList;
use OpenForgeProject\MageForge\Service\DeveloperAccessChecker;
use OpenForgeProject\MageForge\Service\Inspector\HostPathDetector;
use OpenForgeProject\MageForge\Service\Inspector\OverrideTokenManager;
use OpenForgeProject\MageForge\Test\Unit\Service\TemplateOverride\FakeTheme;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;

class InspectorTest extends TestCase
{
    /**
     * @var Context&Stub
     */
    private $context;
    /**
     * @var State&Stub
     */
    private $state;
    /**
     * @var ScopeConfigInterface&Stub
     */
    private $scopeConfig;
    /**
     * @var DeveloperAccessChecker&Stub
     */
    private $developerAccessChecker;
    /**
     * @var OverrideTokenManager&Stub
     */
    private Stub $overrideTokenManager;
    /**
     * @var ThemeList&Stub
     */
    private Stub $themeList;
    /**
     * @var ComponentRegistrarInterface&Stub
     */
    private Stub $componentRegistrar;
    /**
     * @var DirectoryList&Stub
     */
    private Stub $directoryList;
    /**
     * @var DesignInterface&Stub
     */
    private Stub $design;
    /**
     * @var HostPathDetector&Stub
     */
    private Stub $hostPathDetector;
    /**
     * @var Inspector
     */
    private Inspector $block;

    protected function setUp(): void
    {
        $this->context = $this->createStub(Context::class);
        $this->state = $this->createStub(State::class);
        $this->scopeConfig = $this->createStub(ScopeConfigInterface::class);
        $this->developerAccessChecker = $this->createStub(DeveloperAccessChecker::class);
        $this->overrideTokenManager = $this->createStub(OverrideTokenManager::class);
        $this->themeList = $this->createStub(ThemeList::class);
        $this->componentRegistrar = $this->createStub(ComponentRegistrarInterface::class);
        $this->directoryList = $this->createStub(DirectoryList::class);
        $this->design = $this->createStub(DesignInterface::class);
        $this->hostPathDetector = $this->createStub(HostPathDetector::class);

        $this->block = $this->createBlock();
    }

    private function createBlock(
        ?Context $context = null,
        ?ScopeConfigInterface $scopeConfig = null,
        ?OverrideTokenManager $overrideTokenManager = null,
        ?ThemeList $themeList = null,
        ?ComponentRegistrarInterface $componentRegistrar = null,
        ?DirectoryList $directoryList = null,
        ?DesignInterface $design = null,
        ?HostPathDetector $hostPathDetector = null,
    ): Inspector {
        return new Inspector(
            $context ?? $this->context,
            $this->state,
            $scopeConfig ?? $this->scopeConfig,
            $this->developerAccessChecker,
            $overrideTokenManager ?? $this->overrideTokenManager,
            $themeList ?? $this->themeList,
            $componentRegistrar ?? $this->componentRegistrar,
            $directoryList ?? $this->directoryList,
            $design ?? $this->design,
            $hostPathDetector ?? $this->hostPathDetector,
        );
    }

    public function testShouldRenderReturnsFalseWhenNotInDeveloperMode(): void
    {
        $this->state->method('getMode')->willReturn(State::MODE_PRODUCTION);
        // Every later gate passes, so only the developer-mode check can make this return false
        $this->scopeConfig->method('isSetFlag')->willReturn(true);
        $this->developerAccessChecker->method('isDevAllowed')->willReturn(true);

        $this->assertFalse($this->block->shouldRender());
    }

    public function testShouldRenderReturnsFalseWhenInspectorDisabled(): void
    {
        $this->state->method('getMode')->willReturn(State::MODE_DEVELOPER);
        $this->scopeConfig->method('isSetFlag')->willReturn(false);
        // The IP gate passes, so only the disabled config flag can make this return false
        $this->developerAccessChecker->method('isDevAllowed')->willReturn(true);

        $this->assertFalse($this->block->shouldRender());
    }

    public function testShouldRenderReturnsFalseWhenIpNotAllowed(): void
    {
        $this->state->method('getMode')->willReturn(State::MODE_DEVELOPER);
        $this->scopeConfig->method('isSetFlag')->willReturn(true);
        $this->developerAccessChecker->method('isDevAllowed')->willReturn(false);

        $this->assertFalse($this->block->shouldRender());
    }

    public function testShouldRenderReturnsTrueWhenAllChecksPass(): void
    {
        $this->state->method('getMode')->willReturn(State::MODE_DEVELOPER);
        $this->scopeConfig->method('isSetFlag')->willReturn(true);
        $this->developerAccessChecker->method('isDevAllowed')->willReturn(true);

        $this->assertTrue($this->block->shouldRender());
    }

    public function testGetShowButtonLabelsDefaultsToTrue(): void
    {
        $this->scopeConfig->method('getValue')->willReturn(null);

        $this->assertTrue($this->block->getShowButtonLabels());
    }

    public function testGetShowButtonLabelsReturnsFalseWhenExplicitlyDisabled(): void
    {
        $this->scopeConfig->method('getValue')->willReturn('0');

        $this->assertFalse($this->block->getShowButtonLabels());
    }

    public function testGetShowButtonLabelsReturnsTrueForOtherValues(): void
    {
        $this->scopeConfig->method('getValue')->willReturn('1');

        $this->assertTrue($this->block->getShowButtonLabels());
    }

    public function testGetThemeReturnsConfiguredValue(): void
    {
        $scopeConfig = $this->createMock(ScopeConfigInterface::class);
        $scopeConfig->expects($this->once())
            ->method('getValue')
            ->with(InspectorConfig::XML_PATH_THEME, InspectorConfig::SCOPE_STORE)
            ->willReturn('light');

        $this->assertSame('light', $this->createBlock(scopeConfig: $scopeConfig)->getTheme());
    }

    public function testGetThemeReturnsDefaultWhenEmpty(): void
    {
        $this->scopeConfig->method('getValue')->willReturn('');

        $this->assertSame(InspectorConfig::DEFAULT_THEME, $this->block->getTheme());
    }

    public function testGetThemeReturnsDefaultWhenNotAString(): void
    {
        $this->scopeConfig->method('getValue')->willReturn(null);

        $this->assertSame(InspectorConfig::DEFAULT_THEME, $this->block->getTheme());
    }

    public function testGetPositionReturnsConfiguredValue(): void
    {
        $scopeConfig = $this->createMock(ScopeConfigInterface::class);
        $scopeConfig->expects($this->once())
            ->method('getValue')
            ->with(InspectorConfig::XML_PATH_POSITION, InspectorConfig::SCOPE_STORE)
            ->willReturn('top-right');

        $this->assertSame('top-right', $this->createBlock(scopeConfig: $scopeConfig)->getPosition());
    }

    public function testGetPositionReturnsDefaultWhenEmpty(): void
    {
        $this->scopeConfig->method('getValue')->willReturn('');

        $this->assertSame(InspectorConfig::DEFAULT_POSITION, $this->block->getPosition());
    }

    public function testGetKeyboardShortcutsEnabledDefaultsToTrue(): void
    {
        $this->scopeConfig->method('getValue')->willReturn(null);

        $this->assertTrue($this->block->getKeyboardShortcutsEnabled());
    }

    public function testGetKeyboardShortcutsEnabledReturnsFalseWhenExplicitlyDisabled(): void
    {
        $this->scopeConfig->method('getValue')->willReturn('0');

        $this->assertFalse($this->block->getKeyboardShortcutsEnabled());
    }

    public function testGetKeyboardShortcutsEnabledReturnsTrueForOtherValues(): void
    {
        $this->scopeConfig->method('getValue')->willReturn('1');

        $this->assertTrue($this->block->getKeyboardShortcutsEnabled());
    }

    public function testGetToolbarShortcutReturnsConfiguredValue(): void
    {
        $scopeConfig = $this->createMock(ScopeConfigInterface::class);
        $scopeConfig->expects($this->once())
            ->method('getValue')
            ->with(InspectorConfig::XML_PATH_TOOLBAR_SHORTCUT, InspectorConfig::SCOPE_STORE)
            ->willReturn('Shift+F8');

        $this->assertSame('Shift+F8', $this->createBlock(scopeConfig: $scopeConfig)->getToolbarShortcut());
    }

    public function testGetToolbarShortcutReturnsDefaultWhenEmpty(): void
    {
        $this->scopeConfig->method('getValue')->willReturn('');

        $this->assertSame(InspectorConfig::DEFAULT_TOOLBAR_SHORTCUT, $this->block->getToolbarShortcut());
    }

    public function testGetInspectorShortcutReturnsConfiguredValue(): void
    {
        $scopeConfig = $this->createMock(ScopeConfigInterface::class);
        $scopeConfig->expects($this->once())
            ->method('getValue')
            ->with(InspectorConfig::XML_PATH_INSPECTOR_SHORTCUT, InspectorConfig::SCOPE_STORE)
            ->willReturn('F12');

        $this->assertSame('F12', $this->createBlock(scopeConfig: $scopeConfig)->getInspectorShortcut());
    }

    public function testGetInspectorShortcutReturnsDefaultWhenEmpty(): void
    {
        $this->scopeConfig->method('getValue')->willReturn(null);

        $this->assertSame(InspectorConfig::DEFAULT_INSPECTOR_SHORTCUT, $this->block->getInspectorShortcut());
    }

    public function testGetOverrideUrlBuildsFrontendRouteUrl(): void
    {
        $urlBuilder = $this->createMock(UrlInterface::class);
        $urlBuilder->expects($this->once())
            ->method('getUrl')
            ->with('mageforge/inspector/override', [])
            ->willReturn('https://shop.ddev.site/mageforge/inspector/override/');

        $context = $this->createStub(Context::class);
        $context->method('getUrlBuilder')->willReturn($urlBuilder);

        $this->assertSame(
            'https://shop.ddev.site/mageforge/inspector/override/',
            $this->createBlock(context: $context)->getOverrideUrl(),
        );
    }

    public function testGetOverrideTokenDelegatesToTokenManager(): void
    {
        $tokenManager = $this->createMock(OverrideTokenManager::class);
        $tokenManager->expects($this->once())
            ->method('generate')
            ->willReturn('hmac-token-123');

        $this->assertSame(
            'hmac-token-123',
            $this->createBlock(overrideTokenManager: $tokenManager)->getOverrideToken(),
        );
    }

    public function testGetMagentoRootNormalizesSlashesAndTrailingSeparator(): void
    {
        $directoryList = $this->createStub(DirectoryList::class);
        $directoryList->method('getRoot')->willReturn('C:\\projects\\magento\\');

        $this->assertSame('C:/projects/magento', $this->createBlock(directoryList: $directoryList)->getMagentoRoot());
    }

    public function testGetActiveThemeCodeReturnsDesignThemeCode(): void
    {
        $design = $this->createStub(DesignInterface::class);
        $design->method('getDesignTheme')->willReturn(new FakeTheme('Vendor/custom'));

        $this->assertSame('Vendor/custom', $this->createBlock(design: $design)->getActiveThemeCode());
    }

    public function testGetFrontendThemesJsonSortsEditableThemesBeforeVendorThemesAndSkipsAdminhtml(): void
    {
        $directoryList = $this->createStub(DirectoryList::class);
        $directoryList->method('getRoot')->willReturn('/var/www/html');

        $themeList = $this->createStub(ThemeList::class);
        $themeList->method('getAllThemes')->willReturn([
            new FakeTheme('Magento/luma', 'frontend'),
            new FakeTheme('Magento/backend', 'adminhtml'),
            new FakeTheme('Zurich/shop', 'frontend'),
            new FakeTheme('Acme/base', 'frontend'),
        ]);

        $componentRegistrar = $this->createStub(ComponentRegistrarInterface::class);
        $componentRegistrar->method('getPath')->willReturnMap([
            [ComponentRegistrar::THEME, 'frontend/Magento/luma', '/var/www/html/vendor/magento/theme-frontend-luma'],
            [ComponentRegistrar::THEME, 'frontend/Zurich/shop', '/var/www/html/app/design/frontend/Zurich/shop'],
            [ComponentRegistrar::THEME, 'frontend/Acme/base', '/var/www/html/app/design/frontend/Acme/base'],
        ]);

        $json = $this->createBlock(
            themeList: $themeList,
            componentRegistrar: $componentRegistrar,
            directoryList: $directoryList,
        )->getFrontendThemesJson();

        $this->assertSame([
            ['code' => 'Acme/base', 'path' => 'app/design/frontend/Acme/base', 'editable' => true],
            ['code' => 'Zurich/shop', 'path' => 'app/design/frontend/Zurich/shop', 'editable' => true],
            ['code' => 'Magento/luma', 'path' => 'vendor/magento/theme-frontend-luma', 'editable' => false],
        ], json_decode($json, true, 512, JSON_THROW_ON_ERROR));
    }

    public function testDetectedHostPathsMemoizeSingleDetectorCall(): void
    {
        $detector = $this->createMock(HostPathDetector::class);
        $detector->expects($this->once())
            ->method('detect')
            ->willReturn([
                'hostRoot' => '/Users/dev/mageforge/magento',
                'externalMappings' => '/var/www/packages=/Users/dev/packages',
            ]);

        $block = $this->createBlock(hostPathDetector: $detector);

        $this->assertSame('/Users/dev/mageforge/magento', $block->getDetectedHostRoot());
        $this->assertSame('/var/www/packages=/Users/dev/packages', $block->getDetectedExternalMappings());
    }
}
