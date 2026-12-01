<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Service\Inspector;

use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\Exception\FileSystemException;
use Magento\Framework\Filesystem\Driver\File;

/**
 * Automatically detects host filesystem paths for containerised environments (DDEV / Docker).
 *
 * Reads DDEV's read-only mounted `.ddev-docker-compose-full.yaml` inside `/mnt/ddev_config`
 * (covering both standard bind mounts and Mutagen `com.ddev.approot` labels) or an explicit
 * `MAGEFORGE_HOST_ROOT` environment variable so 1-click "Open in IDE" works out of the box.
 *
 * @phpstan-type DetectedHostPaths array{hostRoot: string, externalMappings: string}
 */
class HostPathDetector
{
    public const DEFAULT_DDEV_COMPOSE_PATH = '/mnt/ddev_config/.ddev-docker-compose-full.yaml';

    private const APP_CONTAINER_PREFIXES = [
        '/var/www',
        '/srv/',
        '/app/',
        '/opt/',
        '/workspace',
    ];

    /**
     * @param DirectoryList $directoryList
     * @param File $fileDriver
     */
    public function __construct(
        private readonly DirectoryList $directoryList,
        private readonly File $fileDriver,
    ) {
    }

    /**
     * Detect host Magento root and external bind-mount mappings.
     *
     * @param string $ddevComposePath
     * @param string|null $envHostRoot
     * @param string|null $ddevAppRoot
     * @return array<string, string>
     * @phpstan-return DetectedHostPaths
     */
    public function detect(
        string $ddevComposePath = self::DEFAULT_DDEV_COMPOSE_PATH,
        ?string $envHostRoot = null,
        ?string $ddevAppRoot = null,
    ): array {
        $magentoRoot = $this->normalizePath($this->directoryList->getRoot());
        $explicitHostRoot = $this->normalizePath($envHostRoot ?? $this->readEnvironmentVariable('MAGEFORGE_HOST_ROOT'));

        $bindMounts = $this->parseDdevMounts($ddevComposePath, $magentoRoot, $ddevAppRoot);
        if ($bindMounts === []) {
            return [
                'hostRoot' => $explicitHostRoot,
                'externalMappings' => '',
            ];
        }

        [$detectedRoot, $matchedContainerTarget] = $this->resolveMagentoHostRoot($magentoRoot, $bindMounts);

        $externalPairs = [];
        foreach ($bindMounts as $target => $source) {
            if ($target === $matchedContainerTarget) {
                continue;
            }
            $externalPairs[] = $target . '=' . $source;
        }

        return [
            'hostRoot' => $explicitHostRoot !== '' ? $explicitHostRoot : $detectedRoot,
            'externalMappings' => implode(', ', $externalPairs),
        ];
    }

    /**
     * Parse bind mounts and DDEV approot fallback from `.ddev-docker-compose-full.yaml`.
     *
     * @param string $composePath
     * @param string $magentoRoot
     * @param string|null $ddevAppRoot
     * @return array<string, string> Container target => Host source
     */
    private function parseDdevMounts(string $composePath, string $magentoRoot, ?string $ddevAppRoot): array
    {
        try {
            if (!$this->fileDriver->isExists($composePath) || !$this->fileDriver->isReadable($composePath)) {
                return [];
            }

            $content = $this->fileDriver->fileGetContents($composePath);
        } catch (FileSystemException) {
            return [];
        }

        if ($content === '') {
            return [];
        }

        $webSection = $this->extractWebServiceSection($content);
        [$mounts, $namedVolumeTarget] = $this->extractVolumeEntries($webSection, $magentoRoot);
        $approotHost = $this->extractDdevApprootLabel($webSection);
        if ($approotHost === '') {
            $approotHost = $this->extractDdevApprootLabel($content);
        }

        if ($approotHost !== '') {
            $fallbackRoot = $namedVolumeTarget !== '' ? $namedVolumeTarget : '/var/www/html';
            $appRootContainer = $this->normalizePath($ddevAppRoot ?? $fallbackRoot);
            $canAddApproot =
                $this->isAppContainerTarget($appRootContainer)
                && $this->containsMagentoRoot($appRootContainer, $magentoRoot);
            if ($canAddApproot && !isset($mounts[$appRootContainer])) {
                $mounts[$appRootContainer] = $approotHost;
            }
        }

        return $mounts;
    }

    /**
     * Isolate the `services.web` block so mounts from `worker`/`db` services do not overwrite `web`.
     *
     * @param string $yamlContent
     * @return string
     */
    private function extractWebServiceSection(string $yamlContent): string
    {
        $lines = preg_split('/\R/', $yamlContent) ?: [];
        $inServices = false;
        $servicesIndent = 0;
        $inWeb = false;
        $webIndent = 0;
        $collected = [];

        foreach ($lines as $line) {
            if (preg_match('/^\s*(?:#.*)?$/', $line) === 1) {
                if ($inWeb) {
                    $collected[] = $line;
                }
                continue;
            }

            $indentMatch = null;
            preg_match('/^(\s*)/', $line, $indentMatch);
            $indent = strlen($indentMatch[1] ?? '');

            if (!$inServices) {
                if (preg_match('/^\s*services:\s*$/', $line) === 1) {
                    $inServices = true;
                    $servicesIndent = $indent;
                }
                continue;
            }

            if ($indent <= $servicesIndent) {
                break;
            }

            if (!$inWeb) {
                if (preg_match('/^\s*web:\s*$/', $line) === 1) {
                    $inWeb = true;
                    $webIndent = $indent;
                    $collected[] = $line;
                }
                continue;
            }

            if ($indent <= $webIndent) {
                break;
            }

            $collected[] = $line;
        }

        return $collected !== [] ? implode("\n", $collected) : $yamlContent;
    }

    /**
     * Extract `type: bind` mount pairs and the most specific named volume target containing Magento's root.
     *
     * @param string $yamlSection
     * @param string $magentoRoot
     * @return array{0: array<string, string>, 1: string}
     */
    private function extractVolumeEntries(string $yamlSection, string $magentoRoot): array
    {
        $lines = preg_split('/\R/', $yamlSection) ?: [];
        $mounts = [];
        $namedVolumeTarget = '';
        $inVolumeItem = false;
        $itemIndent = 0;
        $itemType = '';
        $itemSource = '';
        $itemTarget = '';

        foreach ($lines as $line) {
            $m = null;
            if (preg_match('/^(\s*)-\s+type:\s*(.+)$/', $line, $m) === 1) {
                $this->recordVolumeItem($mounts, $namedVolumeTarget, $itemType, $itemSource, $itemTarget, $magentoRoot);
                $inVolumeItem = true;
                $itemIndent = strlen($m[1]);
                $itemType = $this->unquoteYamlScalar($m[2]);
                $itemSource = '';
                $itemTarget = '';
                continue;
            }

            if (!$inVolumeItem || preg_match('/^\s*(?:#.*)?$/', $line) === 1) {
                continue;
            }

            $indentMatch = null;
            preg_match('/^(\s*)/', $line, $indentMatch);
            $currentIndent = strlen($indentMatch[1] ?? '');
            if ($currentIndent <= $itemIndent) {
                $this->recordVolumeItem($mounts, $namedVolumeTarget, $itemType, $itemSource, $itemTarget, $magentoRoot);
                $inVolumeItem = false;
                $itemType = '';
                $itemSource = '';
                $itemTarget = '';
                continue;
            }

            if (preg_match('/^\s*source:\s*(.+)$/', $line, $m) === 1) {
                $itemSource = $this->normalizePath($this->unquoteYamlScalar($m[1]));
            } elseif (preg_match('/^\s*target:\s*(.+)$/', $line, $m) === 1) {
                $itemTarget = $this->normalizePath($this->unquoteYamlScalar($m[1]));
            }
        }

        if ($inVolumeItem) {
            $this->recordVolumeItem($mounts, $namedVolumeTarget, $itemType, $itemSource, $itemTarget, $magentoRoot);
        }

        return [$mounts, $namedVolumeTarget];
    }

    /**
     * Record a parsed volume item as either an app bind mount or a Mutagen volume containing Magento's root.
     *
     * @param array $mounts
     * @param string $namedVolumeTarget
     * @param string $type
     * @param string $source
     * @param string $target
     * @param string $magentoRoot
     * @phpstan-param array<string, string> $mounts
     * @phpstan-param-out array<string, string> $mounts
     * @return void
     */
    private function recordVolumeItem(
        array &$mounts,
        string &$namedVolumeTarget,
        string $type,
        string $source,
        string $target,
        string $magentoRoot,
    ): void {
        if ($target === '' || !$this->isAppContainerTarget($target)) {
            return;
        }

        if ($type === 'bind' && $source !== '') {
            $mounts[$target] = $source;
            return;
        }

        $isCandidateVolume = $type === 'volume' && $this->containsMagentoRoot($target, $magentoRoot);
        if ($isCandidateVolume && strlen($target) > strlen($namedVolumeTarget)) {
            $namedVolumeTarget = $target;
        }
    }

    /**
     * Check whether the container mount target equals or contains Magento's root path.
     *
     * @param string $containerTarget
     * @param string $magentoRoot
     * @return bool
     */
    private function containsMagentoRoot(string $containerTarget, string $magentoRoot): bool
    {
        if ($containerTarget === '' || $magentoRoot === '') {
            return false;
        }

        return $magentoRoot === $containerTarget || str_starts_with($magentoRoot, $containerTarget . '/');
    }

    /**
     * Extract `com.ddev.approot` label for DDEV Mutagen setups where `/var/www/html` uses a named volume.
     *
     * @param string $yamlContent
     * @return string
     */
    private function extractDdevApprootLabel(string $yamlContent): string
    {
        $m = null;
        if (preg_match('/^\s*com\.ddev\.approot:\s*(.+)$/m', $yamlContent, $m) !== 1) {
            return '';
        }

        return $this->normalizePath($this->unquoteYamlScalar($m[1]));
    }

    /**
     * Match Magento's server root against the most specific container bind mount.
     *
     * @param string $magentoRoot
     * @param array $bindMounts
     * @phpstan-param array<string, string> $bindMounts
     * @return array{0: string, 1: string}
     */
    private function resolveMagentoHostRoot(string $magentoRoot, array $bindMounts): array
    {
        if ($magentoRoot === '') {
            return ['', ''];
        }

        $targets = array_keys($bindMounts);
        usort($targets, static fn(string $a, string $b): int => strlen($b) <=> strlen($a));

        foreach ($targets as $target) {
            if ($magentoRoot === $target || str_starts_with($magentoRoot, $target . '/')) {
                $suffix = substr($magentoRoot, strlen($target));
                $source = $bindMounts[$target];

                return [$this->normalizePath($source . $suffix), $target];
            }
        }

        return ['', ''];
    }

    /**
     * Keep only application filesystem mount targets (excluding `/mnt/ddev_config`, `/etc`, etc.).
     *
     * @param string $target
     * @return bool
     */
    private function isAppContainerTarget(string $target): bool
    {
        foreach (self::APP_CONTAINER_PREFIXES as $prefix) {
            $trimmed = rtrim($prefix, '/');
            if ($target === $trimmed || str_starts_with($target, $prefix)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Strip surrounding YAML quotes and trailing whitespace.
     *
     * @param string $raw
     * @return string
     */
    private function unquoteYamlScalar(string $raw): string
    {
        $trimmed = trim($raw);
        $doubleQuoted = str_starts_with($trimmed, '"') && str_ends_with($trimmed, '"');
        $singleQuoted = str_starts_with($trimmed, "'") && str_ends_with($trimmed, "'");
        if (strlen($trimmed) >= 2 && ($doubleQuoted || $singleQuoted)) {
            return substr($trimmed, 1, -1);
        }

        return $trimmed;
    }

    /**
     * Normalize path separators and trim trailing slashes.
     *
     * @param string $path
     * @return string
     */
    private function normalizePath(string $path): string
    {
        $normalized = str_replace('\\', '/', trim($path));
        if ($normalized === '/') {
            return '/';
        }

        return rtrim($normalized, '/');
    }

    /**
     * Read environment variable safely from server/env inputs without discouraged functions.
     *
     * @param string $name
     * @return string
     */
    private function readEnvironmentVariable(string $name): string
    {
        /** @var string $serverVal */
        $serverVal = filter_input(INPUT_SERVER, $name, FILTER_UNSAFE_RAW) ?: '';
        if ($serverVal !== '') {
            return $serverVal;
        }

        /** @var string $envVal */
        $envVal = filter_input(INPUT_ENV, $name, FILTER_UNSAFE_RAW) ?: '';

        return $envVal;
    }
}
