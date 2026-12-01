<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Service\TemplateOverride;

use InvalidArgumentException;
use Magento\Framework\App\Area;
use Magento\Framework\App\Cache\TypeListInterface;
use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\Component\ComponentRegistrar;
use Magento\Framework\Component\ComponentRegistrarInterface;
use Magento\Framework\Filesystem\Driver\File;
use Magento\Framework\View\Design\ThemeInterface;
use Magento\Framework\View\DesignInterface;
use OpenForgeProject\MageForge\Model\TemplateOverrideResult;
use OpenForgeProject\MageForge\Model\TemplateReference;
use OpenForgeProject\MageForge\Model\ThemeList;
use RuntimeException;

/**
 * Creates a single-file template override from the frontend Inspector
 *
 * Resolves the source file from the inspected template (or the active storefront theme's
 * fallback chain when a logical template ID is passed) rather than the target theme's
 * fallback, enforces that only editable frontend themes outside vendor/ can be targeted,
 * preserves existing overrides in the target theme, and cleans affected caches in-process.
 */
class BrowserTemplateOverrider
{
    private const CACHE_TYPES = ['full_page', 'block_html', 'layout', 'translate'];

    /**
     * @param ThemeList $themeList
     * @param TemplatePathParser $templatePathParser
     * @param TemplateFallbackResolver $fallbackResolver
     * @param TemplateCopier $templateCopier
     * @param TypeListInterface $cacheTypeList
     * @param ComponentRegistrarInterface $componentRegistrar
     * @param DirectoryList $directoryList
     * @param File $fileDriver
     * @param DesignInterface $design
     */
    public function __construct(
        private readonly ThemeList $themeList,
        private readonly TemplatePathParser $templatePathParser,
        private readonly TemplateFallbackResolver $fallbackResolver,
        private readonly TemplateCopier $templateCopier,
        private readonly TypeListInterface $cacheTypeList,
        private readonly ComponentRegistrarInterface $componentRegistrar,
        private readonly DirectoryList $directoryList,
        private readonly File $fileDriver,
        private readonly DesignInterface $design,
    ) {
    }

    /**
     * Copy a template into the selected frontend theme if not already overridden there
     *
     * @param string $templateInput Relative/absolute file path or Module_Name::path/to/template.phtml
     * @param string $themeCode Target frontend theme code (Vendor/theme)
     * @return TemplateOverrideResult
     * @throws InvalidArgumentException When inputs are invalid or the target theme is read-only
     * @throws RuntimeException When fallback resolution or copying fails
     */
    public function override(string $templateInput, string $themeCode): TemplateOverrideResult
    {
        $templateInput = trim($templateInput);
        $themeCode = trim($themeCode);

        if ($templateInput === '') {
            throw new InvalidArgumentException('Template path must not be empty.');
        }

        if ($themeCode === '') {
            throw new InvalidArgumentException('Target theme code must not be empty.');
        }

        $theme = $this->findFrontendTheme($themeCode);
        if ($theme === null) {
            throw new InvalidArgumentException(sprintf("Frontend theme '%s' was not found.", $themeCode));
        }

        $this->assertEditableTheme($theme);

        $reference = $this->templatePathParser->parse($templateInput);
        if ($reference->isDirectory()) {
            throw new InvalidArgumentException('Only single template files can be overridden from the Inspector.');
        }

        /** @var ThemeInterface|null $activeTheme */
        $activeTheme = $this->design->getDesignTheme();
        $inspectedTheme =
            $activeTheme instanceof ThemeInterface
            && $activeTheme->getArea() === Area::AREA_FRONTEND
            && $activeTheme->getCode() !== ''
                ? $activeTheme
                : null;

        try {
            [$inspectedSourceFile, $inspectedFallbackDirs] = $this->resolveInspectedSource(
                $templateInput,
                $reference,
                $inspectedTheme,
                $theme,
            );

            $templatePath = $reference->getTemplatePath();
            $fallbackDirs = $this->fallbackResolver->getFallbackDirs($reference, $theme);
            if ($fallbackDirs === []) {
                throw new RuntimeException(sprintf(
                    'No fallback directories found for %s.',
                    $reference->getTemplateId(),
                ));
            }

            $targetDir = $this->fallbackResolver->getThemeTargetDir($fallbackDirs, $theme);
            if ($targetDir === null) {
                throw new RuntimeException(sprintf(
                    "Could not determine the override directory inside theme '%s'.",
                    $theme->getCode(),
                ));
            }

            $targetFile = $targetDir . '/' . $templatePath;
            $sourceFile = $inspectedSourceFile ?? $this->fallbackResolver->findFirstExistingFile(
                $fallbackDirs,
                $templatePath,
            );
            $existingTargetOverride = $this->fallbackResolver->findFirstExistingFile([$targetDir], $templatePath);

            if ($existingTargetOverride !== null || $sourceFile === $targetFile) {
                return new TemplateOverrideResult(
                    created: false,
                    targetPath: $this->toRelativePath($targetFile),
                    sourcePath: $this->toRelativePath($sourceFile ?? $targetFile),
                    themeCode: $theme->getCode(),
                    templateId: $reference->getTemplateId(),
                );
            }

            if ($sourceFile === null) {
                throw new RuntimeException(sprintf(
                    'Template %s was not found in any fallback location.',
                    $reference->getTemplateId(),
                ));
            }

            $sourceModuleName = $this->resolveSourceModuleName(
                $sourceFile,
                [...$inspectedFallbackDirs, ...$fallbackDirs],
                $reference,
            );
            $this->templateCopier->copy($sourceFile, $targetFile, $sourceModuleName);

            $resolved = $this->fallbackResolver->findFirstExistingFile($fallbackDirs, $templatePath);
            if ($resolved !== $targetFile) {
                throw new RuntimeException(sprintf(
                    'The file was copied, but Magento resolves the template to %s instead of the new override.',
                    $resolved === null ? 'nothing' : $this->toRelativePath($resolved),
                ));
            }

            foreach (self::CACHE_TYPES as $cacheType) {
                $this->cacheTypeList->cleanType($cacheType);
            }

            return new TemplateOverrideResult(
                created: true,
                targetPath: $this->toRelativePath($targetFile),
                sourcePath: $this->toRelativePath($sourceFile),
                themeCode: $theme->getCode(),
                templateId: $reference->getTemplateId(),
            );
        } finally {
            if ($inspectedTheme !== null && $inspectedTheme->getCode() !== $theme->getCode()) {
                $this->design->setDesignTheme($inspectedTheme, Area::AREA_FRONTEND);
            }
        }
    }

    /**
     * Resolve the inspected source file separately from the target theme's fallback chain
     *
     * When a concrete file path was inspected in the browser (e.g. a customized template in
     * sibling theme A), that exact file is retained as the copy source. When a Module::path
     * identifier was given and the active storefront theme differs from the target theme, the
     * active storefront theme's fallback chain is consulted first.
     *
     * @param string $templateInput
     * @param TemplateReference $reference
     * @param ThemeInterface|null $activeTheme
     * @param ThemeInterface $targetTheme
     * @return array{0: string|null, 1: string[]}
     */
    private function resolveInspectedSource(
        string $templateInput,
        TemplateReference $reference,
        ?ThemeInterface $activeTheme,
        ThemeInterface $targetTheme,
    ): array {
        if (!str_contains($templateInput, '::')) {
            $directFile = $this->locateTemplateFile($templateInput);
            if ($directFile !== null) {
                return [$directFile, []];
            }
        }

        if ($activeTheme !== null && $activeTheme->getCode() !== $targetTheme->getCode()) {
            $inspectedDirs = $this->fallbackResolver->getFallbackDirs($reference, $activeTheme);
            $inspectedFile = $this->fallbackResolver->findFirstExistingFile(
                $inspectedDirs,
                $reference->getTemplatePath(),
            );
            if ($inspectedFile !== null) {
                return [$inspectedFile, $inspectedDirs];
            }
        }

        return [null, []];
    }

    /**
     * Locate an existing file path either relative to the Magento root or as an absolute path
     *
     * @param string $path
     * @return string|null
     */
    private function locateTemplateFile(string $path): ?string
    {
        $normalized = str_replace('\\', '/', $path);
        $candidates = [$normalized];
        if (!str_starts_with($normalized, '/') && preg_match('/^[A-Za-z]:\//', $normalized) !== 1) {
            $root = rtrim(str_replace('\\', '/', $this->directoryList->getRoot()), '/');
            if ($root !== '') {
                array_unshift($candidates, $root . '/' . ltrim($normalized, '/'));
            }
        }

        foreach ($candidates as $candidate) {
            if ($this->fileDriver->isFile($candidate)) {
                return rtrim($candidate, '/');
            }
        }

        return null;
    }

    /**
     * Find a registered frontend theme by code
     *
     * @param string $themeCode
     * @return ThemeInterface|null
     */
    private function findFrontendTheme(string $themeCode): ?ThemeInterface
    {
        foreach ($this->themeList->getAllThemes() as $theme) {
            if ($theme->getArea() === Area::AREA_FRONTEND && $theme->getCode() === $themeCode) {
                return $theme;
            }
        }

        return null;
    }

    /**
     * Ensure the theme is located outside vendor/ so Composer packages are never modified
     *
     * @param ThemeInterface $theme
     * @return void
     * @throws InvalidArgumentException
     */
    private function assertEditableTheme(ThemeInterface $theme): void
    {
        $themePath = $this->componentRegistrar->getPath(ComponentRegistrar::THEME, $theme->getFullPath());
        if ($themePath === null || $themePath === '') {
            throw new InvalidArgumentException(sprintf(
                "Could not resolve filesystem path for theme '%s'.",
                $theme->getCode(),
            ));
        }

        $relativePath = $this->toRelativePath($themePath);
        if (str_starts_with($relativePath, 'vendor/')) {
            throw new InvalidArgumentException(sprintf(
                "Theme '%s' is located in vendor/ and is read-only. Select a custom theme in app/design/frontend.",
                $theme->getCode(),
            ));
        }
    }

    /**
     * Determine the module name the source file belongs to, falling back to the reference
     *
     * @param string $sourceFile
     * @param string[] $fallbackDirs
     * @param TemplateReference $reference
     * @return string
     */
    private function resolveSourceModuleName(
        string $sourceFile,
        array $fallbackDirs,
        TemplateReference $reference,
    ): string {
        $normalizedSource = str_replace('\\', '/', $sourceFile);

        foreach ($fallbackDirs as $dir) {
            $dirWithTrailingSlash = rtrim(str_replace('\\', '/', $dir), '/') . '/';
            if (!str_starts_with($normalizedSource, $dirWithTrailingSlash)) {
                continue;
            }

            $relativePath = substr($normalizedSource, strlen($dirWithTrailingSlash));
            if (!str_contains($relativePath, '/')) {
                continue;
            }

            $firstSegment = explode('/', $relativePath)[0];
            if (str_contains($firstSegment, '_')) {
                return $firstSegment;
            }
        }

        return $reference->getModuleName();
    }

    /**
     * Convert an absolute path to a path relative to the Magento root
     *
     * @param string $absolutePath
     * @return string
     */
    private function toRelativePath(string $absolutePath): string
    {
        $root = rtrim(str_replace('\\', '/', $this->directoryList->getRoot()), '/');
        $normalized = str_replace('\\', '/', $absolutePath);

        if ($root !== '' && str_starts_with($normalized, $root . '/')) {
            return substr($normalized, strlen($root) + 1);
        }

        return $normalized;
    }
}
