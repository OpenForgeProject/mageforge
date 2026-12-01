<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Console\Command\Hyva;

use Laravel\Prompts\ConfirmPrompt;
use Laravel\Prompts\SelectPrompt;
use Magento\Framework\Console\Cli;
use OpenForgeProject\MageForge\Console\Command\AbstractCommand;
use OpenForgeProject\MageForge\Service\Hyva\CompatibilityChecker;
use OpenForgeProject\MageForge\Service\Hyva\HyvaVersionDetector;
use OpenForgeProject\MageForge\Service\Hyva\Tailwind4Checker;
use OpenForgeProject\MageForge\Service\Hyva\Tailwind4Severity;
use Symfony\Component\Console\Helper\TableSeparator;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;

/**
 * Command to check Magento modules for Hyvä theme compatibility issues
 *
 * Scans modules for RequireJS, Knockout.js, jQuery, and UI Components usage
 * that would be incompatible with Hyvä themes.
 *
 * @phpstan-import-type CheckResults from \OpenForgeProject\MageForge\Service\Hyva\CompatibilityChecker
 * @phpstan-import-type CheckSummary from \OpenForgeProject\MageForge\Service\Hyva\CompatibilityChecker
 * @phpstan-import-type ModuleEntry from \OpenForgeProject\MageForge\Service\Hyva\CompatibilityChecker
 * @phpstan-import-type Tailwind4Results from \OpenForgeProject\MageForge\Service\Hyva\Tailwind4Checker
 */
class CompatibilityCheckCommand extends AbstractCommand
{
    private const OPTION_SHOW_ALL = 'show-all';
    private const OPTION_THIRD_PARTY_ONLY = 'third-party-only';
    private const OPTION_INCLUDE_CORE = 'include-core';
    private const OPTION_INCLUDE_VENDOR = 'include-vendor';
    private const OPTION_DETAILED = 'detailed';
    private const OPTION_TAILWIND4 = 'tailwind4';
    private const TAILWIND4_MIN_HYVA_VERSION = '1.4';

    private const DISPLAY_MODE_ISSUES = 'issues';
    private const DISPLAY_MODE_INCOMPATIBLE_ONLY = 'incompatible-only';
    private const DISPLAY_MODE_SHOW_ALL = 'show-all';

    private const SCOPE_THIRD_PARTY = 'third-party';
    private const SCOPE_ALL = 'all';

    /**
     * @param CompatibilityChecker $compatibilityChecker
     * @param Tailwind4Checker $tailwind4Checker
     * @param HyvaVersionDetector $hyvaVersionDetector
     */
    public function __construct(
        private readonly CompatibilityChecker $compatibilityChecker,
        private readonly Tailwind4Checker $tailwind4Checker,
        private readonly HyvaVersionDetector $hyvaVersionDetector,
    ) {
        parent::__construct();
    }

    /**
     * Configure command options.
     *
     * @return void
     */
    protected function configure(): void
    {
        $this
            ->setName($this->getCommandName('hyva', 'compatibility:check'))
            ->setDescription('Check modules for Hyvä theme compatibility issues')
            ->setAliases(['hyva:check'])
            ->addOption(
                self::OPTION_SHOW_ALL,
                'a',
                InputOption::VALUE_NONE,
                'Show all modules including compatible ones',
            )
            ->addOption(
                self::OPTION_THIRD_PARTY_ONLY,
                't',
                InputOption::VALUE_NONE,
                'Check only third-party modules (exclude Magento_* modules)',
            )
            ->addOption(
                self::OPTION_INCLUDE_CORE,
                null,
                InputOption::VALUE_NONE,
                'Include Magento core modules (default: third-party modules only)',
            )
            ->addOption(
                self::OPTION_INCLUDE_VENDOR,
                null,
                InputOption::VALUE_NONE,
                'Include modules installed in the vendor directory (default: excluded)',
            )
            ->addOption(
                self::OPTION_DETAILED,
                'd',
                InputOption::VALUE_NONE,
                'Show detailed file-level issues for incompatible modules',
            )
            ->addOption(
                self::OPTION_TAILWIND4,
                null,
                InputOption::VALUE_NONE,
                'Force the Tailwind CSS v4 readiness check (runs automatically if Hyvä is installed via Composer)',
            );
        $this->addFormatOption();
    }

    /**
     * Execute compatibility check command.
     *
     * @param InputInterface $input
     * @param OutputInterface $output
     * @return int
     */
    protected function executeCommand(InputInterface $input, OutputInterface $output): int
    {
        // Validate conflicting options early
        if ($input->getOption(self::OPTION_THIRD_PARTY_ONLY) && $input->getOption(self::OPTION_INCLUDE_CORE)) {
            $this->io->error('The options --third-party-only and --include-core cannot be used together.');

            return Cli::RETURN_FAILURE;
        }

        // Check if we're in interactive mode (no options provided)
        $hasOptions =
            (bool) $input->getOption(self::OPTION_SHOW_ALL)
            || (bool) $input->getOption(self::OPTION_THIRD_PARTY_ONLY)
            || (bool) $input->getOption(self::OPTION_INCLUDE_CORE)
            || (bool) $input->getOption(self::OPTION_INCLUDE_VENDOR)
            || (bool) $input->getOption(self::OPTION_DETAILED)
            || (bool) $input->getOption(self::OPTION_TAILWIND4);

        if (!$hasOptions && $this->isInteractiveTerminal($output)) {
            return $this->runInteractiveMode($input, $output);
        }

        return $this->runDirectMode($input, $output);
    }

    /**
     * Run interactive mode with Laravel Prompts
     *
     * @param InputInterface $input
     * @param OutputInterface $output
     * @return int
     */
    private function runInteractiveMode(InputInterface $input, OutputInterface $output): int
    {
        $this->io->title('Hyvä Theme Compatibility Check');

        if ($this->isVerbose($output)) {
            $this->io->info('Running in interactive mode');
        }

        // Set environment variables for Laravel Prompts
        $this->setPromptEnvironment();

        try {
            // Display mode selection
            $displayModePrompt = new SelectPrompt(
                label: 'What modules do you want to see?',
                options: [
                    self::DISPLAY_MODE_ISSUES => 'Modules with any issues (warnings or critical)',
                    self::DISPLAY_MODE_INCOMPATIBLE_ONLY => 'Only modules with critical issues',
                    self::DISPLAY_MODE_SHOW_ALL => 'All modules including compatible ones',
                ],
                default: self::DISPLAY_MODE_ISSUES,
            );

            $displayMode = $displayModePrompt->prompt();

            // Module scope selection
            $scopePrompt = new SelectPrompt(
                label: 'Which modules to scan?',
                options: [
                    self::SCOPE_THIRD_PARTY => 'Third-party modules only (exclude Magento_*)',
                    self::SCOPE_ALL => 'All modules including Magento core',
                ],
                default: self::SCOPE_THIRD_PARTY,
            );

            $scope = $scopePrompt->prompt();

            // Detailed view confirmation
            $detailedPrompt = new ConfirmPrompt(label: 'Show detailed file-level issues?', default: false);

            $detailed = (bool) $detailedPrompt->prompt();

            // Map selected options to flags
            $showAll = $displayMode === self::DISPLAY_MODE_SHOW_ALL;
            $incompatibleOnly = $displayMode === self::DISPLAY_MODE_INCOMPATIBLE_ONLY;
            $includeCore = $scope === self::SCOPE_ALL;
            $thirdPartyOnly = false; // Not needed in interactive mode
            $includeVendor = false; // Vendor modules excluded by default in interactive mode

            // Show selected configuration
            $this->io->newLine();
            $config = [];
            if ($showAll) {
                $config[] = 'Show all modules';
            } elseif ($incompatibleOnly) {
                $config[] = 'Show incompatible only';
            } else {
                $config[] = 'Show modules with issues';
            }
            $config[] = $includeCore ? 'Include Magento core' : 'Third-party modules only';
            if ($detailed) {
                $config[] = 'Detailed issues';
            }
            $this->io->comment('Configuration: ' . implode(', ', $config));
            $this->io->newLine();

            // Run scan with selected options
            return $this->runScan(
                $showAll,
                $thirdPartyOnly,
                $includeCore,
                $includeVendor,
                $detailed,
                $incompatibleOnly,
            );
        } catch (\Throwable $e) {
            $this->io->error('Interactive mode failed: ' . $e->getMessage());
            $this->io->info('Falling back to default scan (third-party modules only)...');
            $this->io->newLine();
            return $this->runDirectMode($input, $output);
        } finally {
            \Laravel\Prompts\Prompt::terminal()->restoreTty();
            $this->resetPromptEnvironment();
        }
    }

    /**
     * Run direct mode with command line options
     *
     * @param InputInterface $input
     * @param OutputInterface $output
     * @return int
     */
    private function runDirectMode(InputInterface $input, OutputInterface $output): int
    {
        $showAll = (bool) $input->getOption(self::OPTION_SHOW_ALL);
        $thirdPartyOnly = (bool) $input->getOption(self::OPTION_THIRD_PARTY_ONLY);
        $includeCore = (bool) $input->getOption(self::OPTION_INCLUDE_CORE);
        $includeVendor = (bool) $input->getOption(self::OPTION_INCLUDE_VENDOR);
        $detailed = (bool) $input->getOption(self::OPTION_DETAILED);
        $tailwind4 = (bool) $input->getOption(self::OPTION_TAILWIND4);

        $this->io->title('Hyvä Theme Compatibility Check');

        if ($this->isVerbose($output)) {
            $this->io->info(sprintf(
                'Direct mode: showAll=%s, thirdPartyOnly=%s, includeCore=%s, includeVendor=%s, detailed=%s, '
                . 'tailwind4=%s',
                $showAll ? 'true' : 'false',
                $thirdPartyOnly ? 'true' : 'false',
                $includeCore ? 'true' : 'false',
                $includeVendor ? 'true' : 'false',
                $detailed ? 'true' : 'false',
                $tailwind4 ? 'true' : 'false',
            ));
        }

        return $this->runScan($showAll, $thirdPartyOnly, $includeCore, $includeVendor, $detailed, false, $tailwind4);
    }

    /**
     * Run the actual compatibility scan
     *
     * @param bool $showAll
     * @param bool $thirdPartyOnly
     * @param bool $includeCore
     * @param bool $includeVendor
     * @param bool $detailed
     * @param bool $incompatibleOnly
     * @param bool $tailwind4
     * @return int
     */
    private function runScan(
        bool $showAll,
        bool $thirdPartyOnly,
        bool $includeCore,
        bool $includeVendor,
        bool $detailed,
        bool $incompatibleOnly,
        bool $tailwind4 = false,
    ): int {
        // Determine filter logic:
        // - thirdPartyOnly: Only scan non-Magento_* modules
        // - includeCore: Also scan Magento_* core modules
        // - includeVendor: Whether to include modules installed in vendor/
        $scanThirdPartyOnly = $thirdPartyOnly || !$includeCore;

        // Run the compatibility check
        $results = $this->compatibilityChecker->check($this->io, $showAll, $scanThirdPartyOnly, !$includeVendor);

        if ($this->isJsonOutput()) {
            return $this->outputJson($results, $showAll, $scanThirdPartyOnly, !$includeVendor, $tailwind4);
        }

        // Determine display mode:
        // showAll = show all modules including compatible ones
        // incompatibleOnly = show only modules with critical issues
        // default = show modules with any issues (critical or warnings)
        $displayShowAll = $showAll && !$incompatibleOnly;

        // Display results
        $this->displayResults($results, $displayShowAll);

        // Display detailed issues if requested
        if ($detailed && $results['hasIssues']) {
            $this->displayDetailedIssues($results);
        }

        // Display summary
        $this->displaySummary($results['summary']);

        // Display recommendations if there are issues
        if ($results['hasIssues']) {
            $this->displayRecommendations();
        }

        $hyvaVersion = $this->hyvaVersionDetector->getVersion();
        $tailwind4Errors = 0;
        if ($tailwind4 || $hyvaVersion !== null) {
            $tailwind4Errors = $this->runTailwind4Check($scanThirdPartyOnly, !$includeVendor, $hyvaVersion);
        }

        // Add spacing before exit
        $this->io->newLine();

        // Return appropriate exit code
        return $results['summary']['criticalIssues'] > 0 || $tailwind4Errors > 0
            ? Cli::RETURN_FAILURE
            : Cli::RETURN_SUCCESS;
    }

    /**
     * Write the scan results as JSON
     *
     * @param array $results
     * @phpstan-param CheckResults $results
     * @param bool $showAll
     * @param bool $thirdPartyOnly
     * @param bool $excludeVendor
     * @param bool $tailwind4
     * @return int
     */
    private function outputJson(
        array $results,
        bool $showAll,
        bool $thirdPartyOnly,
        bool $excludeVendor,
        bool $tailwind4,
    ): int {
        $modules = [];
        foreach ($results['modules'] as $moduleName => $data) {
            if (!$showAll && $data['compatible'] && !$data['hasWarnings']) {
                continue;
            }

            $modules[] = [
                'name' => $moduleName,
                'version' => $data['moduleInfo']['version'],
                'status' => match (true) {
                    !$data['compatible'] => 'incompatible',
                    $data['hasWarnings'] => 'warnings',
                    default => 'compatible',
                },
                'hyva_aware' => $data['moduleInfo']['isHyvaAware'],
                'files' => $this->compatibilityChecker->getDetailedIssues($data),
            ];
        }

        $hyvaVersion = $this->hyvaVersionDetector->getVersion();
        $tailwind4Results = null;
        $tailwind4Check = null;
        if ($tailwind4 || $hyvaVersion !== null) {
            $tailwind4Check = $this->tailwind4Checker->check($thirdPartyOnly, $excludeVendor);
            $tailwind4Results = $this->tailwind4ToArray($tailwind4Check, $hyvaVersion);
        }

        $this->writeJson([
            'summary' => $results['summary'],
            'modules' => $modules,
            'tailwind4' => $tailwind4Results,
        ]);

        $hasTailwind4Errors = $tailwind4Check !== null && $tailwind4Check['errors'] > 0;

        return $results['summary']['criticalIssues'] > 0 || $hasTailwind4Errors
            ? Cli::RETURN_FAILURE
            : Cli::RETURN_SUCCESS;
    }

    /**
     * Convert the Tailwind CSS v4 readiness results to a JSON-serialisable array
     *
     * @param array $results
     * @phpstan-param Tailwind4Results $results
     * @param string|null $hyvaVersion
     * @return array<string, mixed>
     */
    private function tailwind4ToArray(array $results, ?string $hyvaVersion): array
    {
        $findings = [];
        foreach ($results['sections'] as $name => $sectionFindings) {
            foreach ($sectionFindings as $finding) {
                $findings[] = [
                    'section' => $name,
                    'severity' => $finding->severity->value,
                    'message' => $finding->message,
                    'hint' => $finding->hint,
                    'location' => $finding->getLocation(),
                ];
            }
        }

        return [
            'hyva_version' => $hyvaVersion,
            'themes' => $results['themes'],
            'modules' => $results['modules'],
            'errors' => $results['errors'],
            'warnings' => $results['warnings'],
            'findings' => $findings,
        ];
    }

    /**
     * Run the Tailwind CSS v4 readiness check and display its results
     *
     * @param bool $thirdPartyOnly
     * @param bool $excludeVendor
     * @param string|null $hyvaVersion Installed Hyvä version, null if not detected
     * @return int Number of errors found
     */
    private function runTailwind4Check(bool $thirdPartyOnly, bool $excludeVendor, ?string $hyvaVersion): int
    {
        $this->io->section('Tailwind CSS v4 Readiness (Hyvä 1.4)');

        if ($hyvaVersion !== null) {
            $this->io->text(
                version_compare($hyvaVersion, self::TAILWIND4_MIN_HYVA_VERSION, '>=')
                    ? sprintf('Hyvä %s detected.', $hyvaVersion)
                    : sprintf(
                        'Hyvä %s detected. Checking readiness for the upgrade to Hyvä %s.',
                        $hyvaVersion,
                        self::TAILWIND4_MIN_HYVA_VERSION,
                    ),
            );
        }

        $results = $this->tailwind4Checker->check($thirdPartyOnly, $excludeVendor);
        $this->displayTailwind4Results($results);

        return $results['errors'];
    }

    /**
     * Display Tailwind CSS v4 readiness results
     *
     * @param array $results
     * @phpstan-param Tailwind4Results $results
     */
    private function displayTailwind4Results(array $results): void
    {
        $checked = sprintf(
            '%d theme(s) and %d module(s) with Tailwind sources',
            $results['themes'],
            $results['modules'],
        );

        if ($results['themes'] === 0 && $results['modules'] === 0) {
            $this->io->note(
                'No Hyvä themes or modules with Tailwind sources found. Vendor themes require --include-vendor.',
            );
            return;
        }

        $hints = [];
        foreach ($results['sections'] as $name => $findings) {
            $rows = [];
            foreach ($findings as $finding) {
                $isError = $finding->severity === Tailwind4Severity::Error;
                $rows[] = [
                    $isError ? '<fg=red>✗ error</>' : '<fg=yellow>⚠ warning</>',
                    $finding->message,
                    $finding->getLocation(),
                ];
                if ($finding->hint !== '') {
                    $hints[$finding->hint] = true;
                }
            }

            $this->io->text(sprintf('<fg=cyan>%s</>', $name));
            $this->io->table(['Severity', 'Finding', 'Location'], $rows);
        }

        if ($hints !== []) {
            $this->io->text('How to fix:');
            $this->io->listing(array_map('strval', array_keys($hints)));
        }

        if ($results['errors'] > 0) {
            $this->io->writeln(sprintf(
                '<fg=red>⚠</> Found <fg=red;options=bold>%d error(s)</> and %d warning(s) in %s.',
                $results['errors'],
                $results['warnings'],
                $checked,
            ));
        } elseif ($results['warnings'] > 0) {
            $this->io->writeln(sprintf(
                '<fg=yellow>ℹ</> Found <fg=yellow;options=bold>%d warning(s)</> in %s.',
                $results['warnings'],
                $checked,
            ));
        } else {
            $this->io->success(sprintf('Ready for Tailwind CSS v4: %s checked.', $checked));
        }
    }

    /**
     * Display compatibility check results
     *
     * @param array $results
     * @phpstan-param CheckResults $results
     * @param bool $showAll
     */
    private function displayResults(array $results, bool $showAll): void
    {
        $this->io->section('Compatibility Results');

        $tableData = $this->compatibilityChecker->formatResultsForDisplay($results, $showAll);

        if (empty($tableData)) {
            $this->io->success('All scanned modules are compatible with Hyvä!');
            return;
        }

        $this->io->table(['Module', 'Status', 'Issues'], $tableData);
    }

    /**
     * Display detailed file-level issues
     *
     * @param array $results
     * @phpstan-param CheckResults $results
     */
    private function displayDetailedIssues(array $results): void
    {
        $this->io->section('Detailed Issues');

        foreach ($results['modules'] as $moduleName => $moduleData) {
            // Only show modules with issues
            if ($moduleData['compatible'] && !$moduleData['hasWarnings']) {
                continue;
            }

            $this->io->text(sprintf('<fg=cyan>%s</>', $moduleName));

            $detailedIssues = $this->compatibilityChecker->getDetailedIssues($moduleData);

            foreach ($detailedIssues as $fileData) {
                $this->io->text(sprintf('  <fg=yellow>%s</>', $fileData['file']));

                foreach ($fileData['issues'] as $issue) {
                    $color = $issue['severity'] === 'critical' ? 'red' : 'yellow';
                    $symbol = $issue['severity'] === 'critical' ? '✗' : '⚠';

                    $this->io->text(sprintf(
                        '    <fg=%s>%s</> Line %d: %s',
                        $color,
                        $symbol,
                        $issue['line'],
                        $issue['description'],
                    ));
                }
            }

            $this->io->newLine();
        }
    }

    /**
     * Display summary statistics
     *
     * @param array $summary
     * @phpstan-param CheckSummary $summary
     */
    private function displaySummary(array $summary): void
    {
        $this->io->section('Summary');

        $summaryData = [
            ['Total Modules Scanned', $summary['total']],
            new TableSeparator(),
            ['Compatible', sprintf('<fg=green>%d</>', $summary['compatible'])],
            ['Incompatible', sprintf('<fg=red>%d</>', $summary['incompatible'])],
            ['Hyvä-Aware Modules', sprintf('<fg=cyan>%d</>', $summary['hyvaAware'])],
            new TableSeparator(),
            ['Critical Issues', sprintf('<fg=red>%d</>', $summary['criticalIssues'])],
            ['Warnings', sprintf('<fg=yellow>%d</>', $summary['warningIssues'])],
        ];

        $this->io->table([], $summaryData);

        // Final message
        if ($summary['criticalIssues'] > 0) {
            $this->io->newLine();
            $this->io->writeln(sprintf(
                '<fg=red>⚠</> Found <fg=red;options=bold>%d critical compatibility issue(s)</> in %d scanned modules.',
                $summary['criticalIssues'],
                $summary['total'],
            ));
            $this->io->writeln('These modules require modifications to work with Hyvä themes.');
        } elseif ($summary['warningIssues'] > 0) {
            $this->io->newLine();
            $this->io->writeln(sprintf(
                '<fg=yellow>ℹ</> Found <fg=yellow;options=bold>%d warning(s)</> in %d scanned modules.',
                $summary['warningIssues'],
                $summary['total'],
            ));
            $this->io->writeln('Review these modules for potential compatibility issues.');
        } else {
            $this->io->success('All scanned modules are Hyvä compatible!');
        }
    }

    /**
     * Display helpful recommendations
     */
    private function displayRecommendations(): void
    {
        $this->io->section('Recommendations');

        $recommendations = [
            '• Check if Hyvä compatibility packages exist for incompatible modules',
            '• Review <fg=cyan>https://hyva.io/compatibility</> for known solutions',
            '• Consider refactoring RequireJS/Knockout code to Alpine.js',
            '• Contact module vendors for Hyvä-compatible versions',
        ];

        foreach ($recommendations as $recommendation) {
            $this->io->text($recommendation);
        }
    }
}
