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

        $bindMounts = $this->parseDdevMounts($ddevComposePath, $ddevAppRoot);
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
     * @param string|null $ddevAppRoot
     * @return array<string, string> Container target => Host source
     */
    private function parseDdevMounts(string $composePath, ?string $ddevAppRoot): array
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

        $mounts = $this->extractBindVolumePairs($content);
        $approotHost = $this->extractDdevApprootLabel($content);
        if ($approotHost !== '') {
            $detectedWorkingDir = $this->extractWorkingDir($content);
            $fallbackRoot = $this->isAppContainerTarget($detectedWorkingDir) ? $detectedWorkingDir : '/var/www/html';
            $appRootContainer = $this->normalizePath($ddevAppRoot ?? $fallbackRoot);
            $canAddApproot = $appRootContainer !== '' && $this->isAppContainerTarget($appRootContainer);
            if ($canAddApproot && !isset($mounts[$appRootContainer])) {
                $mounts[$appRootContainer] = $approotHost;
            }
        }

        return $mounts;
    }

    /**
     * Extract `type: bind` `source` and `target` pairs inside application container paths.
     *
     * @param string $yamlContent
     * @return array<string, string>
     */
    private function extractBindVolumePairs(string $yamlContent): array
    {
        $lines = preg_split('/\R/', $yamlContent) ?: [];
        $mounts = [];
        $inVolumeItem = false;
        $itemIndent = 0;
        $itemType = '';
        $itemSource = '';
        $itemTarget = '';

        foreach ($lines as $line) {
            $m = null;
            if (preg_match('/^(\s*)-\s+type:\s*(.+)$/', $line, $m) === 1) {
                $this->appendBindMountIfValid($mounts, $itemType, $itemSource, $itemTarget);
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
                $this->appendBindMountIfValid($mounts, $itemType, $itemSource, $itemTarget);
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
            $this->appendBindMountIfValid($mounts, $itemType, $itemSource, $itemTarget);
        }

        return $mounts;
    }

    /**
     * Record a parsed volume item when it is an application-level bind mount.
     *
     * @param array $mounts
     * @param string $type
     * @param string $source
     * @param string $target
     * @phpstan-param array<string, string> $mounts
     * @phpstan-param-out array<string, string> $mounts
     * @return void
     */
    private function appendBindMountIfValid(array &$mounts, string $type, string $source, string $target): void
    {
        if ($type === 'bind' && $source !== '' && $target !== '' && $this->isAppContainerTarget($target)) {
            $mounts[$target] = $source;
        }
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
     * Extract `working_dir` from compose file when present.
     *
     * @param string $yamlContent
     * @return string
     */
    private function extractWorkingDir(string $yamlContent): string
    {
        $m = null;
        if (preg_match('/^\s*working_dir:\s*(.+)$/m', $yamlContent, $m) !== 1) {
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
