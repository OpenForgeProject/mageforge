<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Console\Command\System;

use GuzzleHttp\Client;
use Magento\Framework\Console\Cli;
use Magento\Framework\Filesystem\Driver\File;
use OpenForgeProject\MageForge\Console\Command\AbstractCommand;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;

/**
 * Command for displaying version information
 */
class VersionCommand extends AbstractCommand
{
    private const API_URL = 'https://api.github.com/repos/openforgeproject/mageforge/releases/latest';
    private const UNKNOWN_VERSION = 'Unknown';

    /**
     * @param File $fileDriver
     * @param Client|null $httpClient Guzzle client, injectable for tests
     */
    public function __construct(
        private readonly File $fileDriver,
        private readonly ?Client $httpClient = null,
    ) {
        parent::__construct();
    }

    /**
     * Configure command.
     *
     * @return void
     */
    protected function configure(): void
    {
        $this
            ->setName($this->getCommandName('system', 'version'))
            ->setDescription('Displays the module version and the latest version')
            ->setAliases(['system:version']);
        $this->addFormatOption();
    }

    /**
     * Execute command.
     *
     * @param InputInterface $input
     * @param OutputInterface $output
     * @return int
     */
    protected function executeCommand(InputInterface $input, OutputInterface $output): int
    {
        $moduleVersion = $this->getModuleVersion();
        $latestVersion = $this->getLatestVersion();

        if ($this->isJsonOutput()) {
            $this->writeJson([
                'module_version' => $this->knownVersion($moduleVersion),
                'latest_version' => $this->knownVersion($latestVersion),
                'update_available' => $this->isUpdateAvailable($moduleVersion, $latestVersion),
            ]);

            return Cli::RETURN_SUCCESS;
        }

        $this->io->title('MageForge Version Information');
        $this->io->section('Versions');
        $this->io->listing([
            "Module Version: $moduleVersion",
            "Latest Version: $latestVersion",
        ]);

        return Cli::RETURN_SUCCESS;
    }

    /**
     * Map the unknown placeholder to null
     *
     * @param string $version
     * @return string|null
     */
    private function knownVersion(string $version): ?string
    {
        return $version === self::UNKNOWN_VERSION ? null : $version;
    }

    /**
     * Check whether a newer release than the installed one exists
     *
     * @param string $moduleVersion
     * @param string $latestVersion
     * @return bool|null Null if either version is unknown
     */
    private function isUpdateAvailable(string $moduleVersion, string $latestVersion): ?bool
    {
        if ($moduleVersion === self::UNKNOWN_VERSION || $latestVersion === self::UNKNOWN_VERSION) {
            return null;
        }

        return version_compare(ltrim($latestVersion, 'v'), ltrim($moduleVersion, 'v'), '>');
    }

    /**
     * Get the current module version
     *
     * @return string
     */
    private function getModuleVersion(): string
    {
        try {
            $composerJson = $this->fileDriver->fileGetContents(__DIR__ . '/../../../../composer.json');
            $composerData = json_decode($composerJson, true);
            if (is_array($composerData) && isset($composerData['version']) && is_string($composerData['version'])) {
                return $composerData['version'];
            }
            return self::UNKNOWN_VERSION;
        } catch (\Exception $e) {
            return self::UNKNOWN_VERSION;
        }
    }

    /**
     * Get the latest version from GitHub
     *
     * @return string
     */
    private function getLatestVersion(): string
    {
        try {
            $client = $this->httpClient ?? new Client();
            $response = $client->get(self::API_URL, [
                'headers' => [
                    'User-Agent' => 'MageForge-Version-Check',
                ],
                'timeout' => 2,
                'connect_timeout' => 2,
            ]);

            if ($response->getStatusCode() === 200) {
                $data = json_decode($response->getBody()->getContents(), true);
                if (is_array($data) && isset($data['tag_name']) && is_string($data['tag_name'])) {
                    return $data['tag_name'];
                }
            }
        } catch (\Exception $e) {
            if ($this->io->isVerbose()) {
                $this->io->warning('Failed to fetch latest version: ' . $e->getMessage());
            }
        }

        return self::UNKNOWN_VERSION;
    }
}
