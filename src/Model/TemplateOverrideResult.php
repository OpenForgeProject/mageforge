<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Model;

/**
 * Value object representing the outcome of a browser-triggered template override
 */
class TemplateOverrideResult
{
    /**
     * @param bool $created Whether a new override file was copied (false when already overridden in target theme)
     * @param string $targetPath Relative path to the target override file from Magento root
     * @param string $sourcePath Relative path to the source file from Magento root
     * @param string $themeCode Target theme code (Vendor/theme)
     * @param string $templateId Magento template identifier (Module_Name::path/to/file.phtml)
     */
    public function __construct(
        public readonly bool $created,
        public readonly string $targetPath,
        public readonly string $sourcePath,
        public readonly string $themeCode,
        public readonly string $templateId,
    ) {
    }
}
