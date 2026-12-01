<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Service\TemplateOverride;

use InvalidArgumentException;
use Magento\Framework\App\Area;
use Magento\Framework\App\Cache\TypeListInterface;
use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\Component\ComponentRegistrar;
use Magento\Framework\Component\ComponentRegistrarInterface;
use Magento\Framework\Filesystem\Driver\File;
use Magento\Framework\View\DesignInterface;
use OpenForgeProject\MageForge\Model\TemplateReference;
use OpenForgeProject\MageForge\Model\TemplateType;
use OpenForgeProject\MageForge\Model\ThemeList;
use OpenForgeProject\MageForge\Service\TemplateOverride\BrowserTemplateOverrider;
use OpenForgeProject\MageForge\Service\TemplateOverride\TemplateCopier;
use OpenForgeProject\MageForge\Service\TemplateOverride\TemplateFallbackResolver;
use OpenForgeProject\MageForge\Service\TemplateOverride\TemplatePathParser;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;
use RuntimeException;

class BrowserTemplateOverriderTest extends TestCase
{
    private const MAGENTO_ROOT = '/magento';
    private const THEME_ROOT = '/magento/app/design/frontend/Vendor/theme';
    private const THEME_DIR = '/magento/app/design/frontend/Vendor/theme/Magento_Catalog/templates';
    private const SIBLING_THEME_ROOT = '/magento/app/design/frontend/Vendor/sibling';
    private const SIBLING_THEME_DIR = '/magento/app/design/frontend/Vendor/sibling/Magento_Catalog/templates';
    private const MODULE_DIR = '/magento/vendor/magento/module-catalog/view/frontend/templates';

    /**
     * @var ThemeList&Stub
     */
    private Stub $themeList;

    /**
     * @var TemplatePathParser&Stub
     */
    private Stub $templatePathParser;

    /**
     * @var TemplateFallbackResolver&Stub
     */
    private Stub $fallbackResolver;

    /**
     * @var TemplateCopier&Stub
     */
    private Stub $templateCopier;

    /**
     * @var TypeListInterface&Stub
     */
    private Stub $cacheTypeList;

    /**
     * @var ComponentRegistrarInterface&Stub
     */
    private Stub $componentRegistrar;

    /**
     * @var DirectoryList&Stub
     */
    private Stub $directoryList;

    /**
     * @var File&Stub
     */
    private Stub $fileDriver;

    /**
     * @var DesignInterface&Stub
     */
    private Stub $design;

    /**
     * @var BrowserTemplateOverrider
     */
    private BrowserTemplateOverrider $overrider;

    protected function setUp(): void
    {
        $this->themeList = $this->createStub(ThemeList::class);
        $this->templatePathParser = $this->createStub(TemplatePathParser::class);
        $this->fallbackResolver = $this->createStub(TemplateFallbackResolver::class);
        $this->templateCopier = $this->createStub(TemplateCopier::class);
        $this->cacheTypeList = $this->createStub(TypeListInterface::class);
        $this->componentRegistrar = $this->createStub(ComponentRegistrarInterface::class);
        $this->directoryList = $this->createStub(DirectoryList::class);
        $this->directoryList->method('getRoot')->willReturn(self::MAGENTO_ROOT);
        $this->fileDriver = $this->createStub(File::class);
        $this->design = $this->createStub(DesignInterface::class);

        $this->overrider = $this->createOverrider();
    }

    private function createOverrider(
        ?ThemeList $themeList = null,
        ?TemplatePathParser $templatePathParser = null,
        ?TemplateFallbackResolver $fallbackResolver = null,
        ?TemplateCopier $templateCopier = null,
        ?TypeListInterface $cacheTypeList = null,
        ?ComponentRegistrarInterface $componentRegistrar = null,
        ?DirectoryList $directoryList = null,
        ?File $fileDriver = null,
        ?DesignInterface $design = null,
    ): BrowserTemplateOverrider {
        return new BrowserTemplateOverrider(
            $themeList ?? $this->themeList,
            $templatePathParser ?? $this->templatePathParser,
            $fallbackResolver ?? $this->fallbackResolver,
            $templateCopier ?? $this->templateCopier,
            $cacheTypeList ?? $this->cacheTypeList,
            $componentRegistrar ?? $this->componentRegistrar,
            $directoryList ?? $this->directoryList,
            $fileDriver ?? $this->fileDriver,
            $design ?? $this->design,
        );
    }

    public function testThrowsWhenTemplateInputIsEmpty(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('Template path must not be empty.');

        $this->overrider->override('   ', 'Vendor/theme');
    }

    public function testThrowsWhenThemeCodeIsEmpty(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('Target theme code must not be empty.');

        $this->overrider->override('Magento_Catalog::product/view.phtml', '  ');
    }

    public function testThrowsWhenFrontendThemeIsNotFound(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([
            new FakeTheme('Magento/backend', 'adminhtml'),
        ]);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage("Frontend theme 'Magento/backend' was not found.");

        $this->overrider->override('Magento_Catalog::product/view.phtml', 'Magento/backend');
    }

    public function testThrowsWhenThemeFilesystemPathCannotBeResolved(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([new FakeTheme('Vendor/theme')]);
        $this->componentRegistrar->method('getPath')->willReturn(null);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage("Could not resolve filesystem path for theme 'Vendor/theme'.");

        $this->overrider->override('Magento_Catalog::product/view.phtml', 'Vendor/theme');
    }

    public function testRejectsVendorThemeAsReadOnly(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([new FakeTheme('Magento/luma')]);
        $this->componentRegistrar
            ->method('getPath')
            ->willReturn('/magento/vendor/magento/theme-frontend-luma');

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage("Theme 'Magento/luma' is located in vendor/ and is read-only.");

        $this->overrider->override('Magento_Catalog::product/view.phtml', 'Magento/luma');
    }

    public function testRejectsDirectoryReference(): void
    {
        $this->configureEditableTheme();
        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product', TemplateType::TEMPLATE, true),
        );

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('Only single template files can be overridden from the Inspector.');

        $this->overrider->override('Magento_Catalog::product', 'Vendor/theme');
    }

    public function testThrowsWhenNoFallbackDirectoriesExist(): void
    {
        $this->configureEditableTheme();
        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product/view.phtml'),
        );
        $this->fallbackResolver->method('getFallbackDirs')->willReturn([]);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('No fallback directories found for Magento_Catalog::product/view.phtml.');

        $this->overrider->override('Magento_Catalog::product/view.phtml', 'Vendor/theme');
    }

    public function testThrowsWhenThemeTargetDirectoryCannotBeResolved(): void
    {
        $this->configureEditableTheme();
        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product/view.phtml'),
        );
        $this->fallbackResolver->method('getFallbackDirs')->willReturn([self::MODULE_DIR]);
        $this->fallbackResolver->method('getThemeTargetDir')->willReturn(null);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage("Could not determine the override directory inside theme 'Vendor/theme'.");

        $this->overrider->override('Magento_Catalog::product/view.phtml', 'Vendor/theme');
    }

    public function testThrowsWhenSourceTemplateDoesNotExist(): void
    {
        $this->configureEditableTheme();
        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product/missing.phtml'),
        );
        $this->fallbackResolver->method('getFallbackDirs')->willReturn([self::THEME_DIR, self::MODULE_DIR]);
        $this->fallbackResolver->method('getThemeTargetDir')->willReturn(self::THEME_DIR);
        $this->fallbackResolver->method('findFirstExistingFile')->willReturn(null);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage(
            'Template Magento_Catalog::product/missing.phtml was not found in any fallback location.',
        );

        $this->overrider->override('Magento_Catalog::product/missing.phtml', 'Vendor/theme');
    }

    public function testReturnsCreatedFalseWithoutCopyingWhenAlreadyOverriddenInTargetTheme(): void
    {
        $this->configureEditableTheme();
        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product/view.phtml'),
        );
        $targetFile = self::THEME_DIR . '/product/view.phtml';
        $this->fallbackResolver->method('getFallbackDirs')->willReturn([self::THEME_DIR, self::MODULE_DIR]);
        $this->fallbackResolver->method('getThemeTargetDir')->willReturn(self::THEME_DIR);
        $this->fallbackResolver->method('findFirstExistingFile')->willReturn($targetFile);

        $copier = $this->createMock(TemplateCopier::class);
        $copier->expects($this->never())->method('copy');

        $cacheTypeList = $this->createMock(TypeListInterface::class);
        $cacheTypeList->expects($this->never())->method('cleanType');

        $overrider = $this->createOverrider(
            templateCopier: $copier,
            cacheTypeList: $cacheTypeList,
        );
        $result = $overrider->override(
            '  app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml  ',
            ' Vendor/theme ',
        );

        $this->assertFalse($result->created);
        $this->assertSame(
            'app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml',
            $result->targetPath,
        );
        $this->assertSame($result->targetPath, $result->sourcePath);
        $this->assertSame('Vendor/theme', $result->themeCode);
        $this->assertSame('Magento_Catalog::product/view.phtml', $result->templateId);
    }

    public function testCopiesTemplateVerifiesFallbackAndCleansCaches(): void
    {
        $this->configureEditableTheme();
        $reference = new TemplateReference('Magento_Catalog', 'product/view.phtml');
        $sourceFile = self::MODULE_DIR . '/product/view.phtml';
        $targetFile = self::THEME_DIR . '/product/view.phtml';

        $parser = $this->createMock(TemplatePathParser::class);
        $parser->expects($this->once())
            ->method('parse')
            ->with('vendor/magento/module-catalog/view/frontend/templates/product/view.phtml')
            ->willReturn($reference);

        $fileDriver = $this->createStub(File::class);
        $fileDriver->method('isFile')->willReturnCallback(
            static fn(string $path): bool => $path === $sourceFile,
        );

        $fallbackResolver = $this->createStub(TemplateFallbackResolver::class);
        $fallbackResolver->method('getFallbackDirs')->willReturn([self::THEME_DIR, self::MODULE_DIR]);
        $fallbackResolver->method('getThemeTargetDir')->willReturn(self::THEME_DIR);
        $fallbackResolver->method('findFirstExistingFile')->willReturnOnConsecutiveCalls(null, $targetFile);

        $copier = $this->createMock(TemplateCopier::class);
        $copier->expects($this->once())
            ->method('copy')
            ->with($sourceFile, $targetFile, 'Magento_Catalog');

        $cleanedTypes = [];
        $cacheTypeList = $this->createMock(TypeListInterface::class);
        $cacheTypeList->expects($this->exactly(4))
            ->method('cleanType')
            ->willReturnCallback(static function (string $type) use (&$cleanedTypes): void {
                $cleanedTypes[] = $type;
            });

        $result = $this->createOverrider(
            templatePathParser: $parser,
            fallbackResolver: $fallbackResolver,
            templateCopier: $copier,
            cacheTypeList: $cacheTypeList,
            fileDriver: $fileDriver,
        )->override('vendor/magento/module-catalog/view/frontend/templates/product/view.phtml', 'Vendor/theme');

        $this->assertTrue($result->created);
        $this->assertSame(
            'app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml',
            $result->targetPath,
        );
        $this->assertSame(
            'vendor/magento/module-catalog/view/frontend/templates/product/view.phtml',
            $result->sourcePath,
        );
        $this->assertSame('Vendor/theme', $result->themeCode);
        $this->assertSame('Magento_Catalog::product/view.phtml', $result->templateId);
        $this->assertSame(['full_page', 'block_html', 'layout', 'translate'], $cleanedTypes);
    }

    public function testExtractsNestedModuleSegmentFromFallbackSourceWhenPresent(): void
    {
        $this->configureEditableTheme();
        $compatBase = '/magento/vendor/hyva-themes/magento2-compat-module/view/frontend/templates';
        $sourceFile = $compatBase . '/Hyva_CompatCatalog/product/view.phtml';
        $targetFile = self::THEME_DIR . '/Hyva_CompatCatalog/product/view.phtml';

        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'Hyva_CompatCatalog/product/view.phtml'),
        );

        $fallbackResolver = $this->createStub(TemplateFallbackResolver::class);
        $fallbackResolver->method('getFallbackDirs')->willReturn([self::THEME_DIR, $compatBase]);
        $fallbackResolver->method('getThemeTargetDir')->willReturn(self::THEME_DIR);
        $fallbackResolver
            ->method('findFirstExistingFile')
            ->willReturnOnConsecutiveCalls($sourceFile, null, $targetFile);

        $copier = $this->createMock(TemplateCopier::class);
        $copier->expects($this->once())
            ->method('copy')
            ->with($sourceFile, $targetFile, 'Hyva_CompatCatalog');

        $result = $this->createOverrider(
            fallbackResolver: $fallbackResolver,
            templateCopier: $copier,
        )->override('Magento_Catalog::Hyva_CompatCatalog/product/view.phtml', 'Vendor/theme');

        $this->assertTrue($result->created);
    }

    public function testThrowsWhenCopiedOverrideDoesNotWinFallbackResolution(): void
    {
        $this->configureEditableTheme();
        $sourceFile = self::MODULE_DIR . '/product/view.phtml';

        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product/view.phtml'),
        );
        $this->fallbackResolver->method('getFallbackDirs')->willReturn([self::THEME_DIR, self::MODULE_DIR]);
        $this->fallbackResolver->method('getThemeTargetDir')->willReturn(self::THEME_DIR);
        $this->fallbackResolver
            ->method('findFirstExistingFile')
            ->willReturnOnConsecutiveCalls($sourceFile, null, $sourceFile);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Magento resolves the template to vendor/magento/module-catalog');

        $this->overrider->override('Magento_Catalog::product/view.phtml', 'Vendor/theme');
    }

    public function testRetainsInspectedSiblingThemeSourceInsteadOfTargetThemeModuleFallback(): void
    {
        $inspectedTheme = new FakeTheme('Vendor/sibling');
        $targetTheme = new FakeTheme('Vendor/theme');
        $this->themeList->method('getAllThemes')->willReturn([$inspectedTheme, $targetTheme]);
        $this->componentRegistrar->method('getPath')->willReturnMap([
            [ComponentRegistrar::THEME, 'frontend/Vendor/sibling', self::SIBLING_THEME_ROOT],
            [ComponentRegistrar::THEME, 'frontend/Vendor/theme', self::THEME_ROOT],
        ]);

        $inspectedFile = self::SIBLING_THEME_DIR . '/product/view.phtml';
        $targetFile = self::THEME_DIR . '/product/view.phtml';

        $fileDriver = $this->createStub(File::class);
        $fileDriver->method('isFile')->willReturnCallback(
            static fn(string $path): bool => $path === $inspectedFile,
        );

        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product/view.phtml'),
        );

        // Target theme's fallback chain does NOT include Vendor/sibling — only Vendor/theme and module
        $fallbackResolver = $this->createStub(TemplateFallbackResolver::class);
        $fallbackResolver->method('getFallbackDirs')->willReturn([self::THEME_DIR, self::MODULE_DIR]);
        $fallbackResolver->method('getThemeTargetDir')->willReturn(self::THEME_DIR);
        $fallbackResolver->method('findFirstExistingFile')->willReturnOnConsecutiveCalls(null, $targetFile);

        $copier = $this->createMock(TemplateCopier::class);
        $copier->expects($this->once())
            ->method('copy')
            ->with($inspectedFile, $targetFile, 'Magento_Catalog');

        $result = $this->createOverrider(
            fallbackResolver: $fallbackResolver,
            templateCopier: $copier,
            fileDriver: $fileDriver,
        )->override(
            'app/design/frontend/Vendor/sibling/Magento_Catalog/templates/product/view.phtml',
            'Vendor/theme',
        );

        $this->assertTrue($result->created);
        $this->assertSame(
            'app/design/frontend/Vendor/sibling/Magento_Catalog/templates/product/view.phtml',
            $result->sourcePath,
        );
        $this->assertSame(
            'app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml',
            $result->targetPath,
        );
    }

    public function testPreservesExistingTargetThemeOverrideWhenInspectingSiblingThemeFile(): void
    {
        $inspectedTheme = new FakeTheme('Vendor/sibling');
        $targetTheme = new FakeTheme('Vendor/theme');
        $this->themeList->method('getAllThemes')->willReturn([$inspectedTheme, $targetTheme]);
        $this->componentRegistrar->method('getPath')->willReturnMap([
            [ComponentRegistrar::THEME, 'frontend/Vendor/sibling', self::SIBLING_THEME_ROOT],
            [ComponentRegistrar::THEME, 'frontend/Vendor/theme', self::THEME_ROOT],
        ]);

        $inspectedFile = self::SIBLING_THEME_DIR . '/product/view.phtml';
        $targetFile = self::THEME_DIR . '/product/view.phtml';

        $fileDriver = $this->createStub(File::class);
        $fileDriver->method('isFile')->willReturnCallback(
            static fn(string $path): bool => $path === $inspectedFile || $path === $targetFile,
        );

        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product/view.phtml'),
        );

        $fallbackResolver = $this->createStub(TemplateFallbackResolver::class);
        $fallbackResolver->method('getFallbackDirs')->willReturn([self::THEME_DIR, self::MODULE_DIR]);
        $fallbackResolver->method('getThemeTargetDir')->willReturn(self::THEME_DIR);
        $fallbackResolver->method('findFirstExistingFile')->willReturn($targetFile);

        $copier = $this->createMock(TemplateCopier::class);
        $copier->expects($this->never())->method('copy');

        $result = $this->createOverrider(
            fallbackResolver: $fallbackResolver,
            templateCopier: $copier,
            fileDriver: $fileDriver,
        )->override(
            'app/design/frontend/Vendor/sibling/Magento_Catalog/templates/product/view.phtml',
            'Vendor/theme',
        );

        $this->assertFalse($result->created);
        $this->assertSame(
            'app/design/frontend/Vendor/sibling/Magento_Catalog/templates/product/view.phtml',
            $result->sourcePath,
        );
        $this->assertSame(
            'app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml',
            $result->targetPath,
        );
    }

    public function testResolvesLogicalTemplateIdFromActiveStorefrontThemeAndRestoresDesignTheme(): void
    {
        $activeTheme = new FakeTheme('Vendor/sibling');
        $targetTheme = new FakeTheme('Vendor/theme');
        $this->themeList->method('getAllThemes')->willReturn([$activeTheme, $targetTheme]);
        $this->componentRegistrar->method('getPath')->willReturnMap([
            [ComponentRegistrar::THEME, 'frontend/Vendor/sibling', self::SIBLING_THEME_ROOT],
            [ComponentRegistrar::THEME, 'frontend/Vendor/theme', self::THEME_ROOT],
        ]);

        $inspectedFile = self::SIBLING_THEME_DIR . '/product/view.phtml';
        $targetFile = self::THEME_DIR . '/product/view.phtml';

        $design = $this->createMock(DesignInterface::class);
        $design->method('getDesignTheme')->willReturn($activeTheme);
        $design->expects($this->once())
            ->method('setDesignTheme')
            ->with($activeTheme, Area::AREA_FRONTEND);

        $this->templatePathParser->method('parse')->willReturn(
            new TemplateReference('Magento_Catalog', 'product/view.phtml'),
        );

        $fallbackResolver = $this->createStub(TemplateFallbackResolver::class);
        $fallbackResolver->method('getFallbackDirs')->willReturnOnConsecutiveCalls(
            [self::SIBLING_THEME_DIR, self::MODULE_DIR],
            [self::THEME_DIR, self::MODULE_DIR],
        );
        $fallbackResolver->method('getThemeTargetDir')->willReturn(self::THEME_DIR);
        $fallbackResolver->method('findFirstExistingFile')->willReturnOnConsecutiveCalls(
            $inspectedFile,
            null,
            $targetFile,
        );

        $copier = $this->createMock(TemplateCopier::class);
        $copier->expects($this->once())
            ->method('copy')
            ->with($inspectedFile, $targetFile, 'Magento_Catalog');

        $result = $this->createOverrider(
            fallbackResolver: $fallbackResolver,
            templateCopier: $copier,
            design: $design,
        )->override('Magento_Catalog::product/view.phtml', 'Vendor/theme');

        $this->assertTrue($result->created);
        $this->assertSame(
            'app/design/frontend/Vendor/sibling/Magento_Catalog/templates/product/view.phtml',
            $result->sourcePath,
        );
    }

    private function configureEditableTheme(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([new FakeTheme('Vendor/theme')]);
        $this->componentRegistrar
            ->method('getPath')
            ->willReturnMap([
                [ComponentRegistrar::THEME, 'frontend/Vendor/theme', self::THEME_ROOT],
            ]);
    }
}
