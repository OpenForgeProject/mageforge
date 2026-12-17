<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Console\Command\Theme;

use Laravel\Prompts\MultiSearchPrompt;
use Laravel\Prompts\Spinner;
use OpenForgeProject\MageForge\Console\Command\AbstractCommand;
use OpenForgeProject\MageForge\Model\ThemeList;
use OpenForgeProject\MageForge\Model\ThemePath;
use OpenForgeProject\MageForge\Service\Hyva\HyvaVersionDetector;
use OpenForgeProject\MageForge\Service\ThemeBuilder\BuilderInterface;
use OpenForgeProject\MageForge\Service\ThemeBuilder\BuilderPool;
use OpenForgeProject\MageForge\Service\ThemeParentResolver;
use OpenForgeProject\MageForge\Service\ThemeSuggester;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Helper\Table;
use Symfony\Component\Console\Input\InputArgument;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;

/**
 * Command for building Magento themes
 *
 * @phpstan-type BuildSuccessEntry array{theme: string, builder: string, hyvaVersion: ?string}
 * @phpstan-type BuildPlanEntry array{theme: string, builder: string, path: string}
 */
class BuildCommand extends AbstractCommand
{
    private const HYVA_BUILDER_NAME = 'HyvaThemes';
    private const HYVA_THEME_PREFIX = 'Hyva/';

    /**
     * @param ThemePath $themePath
     * @param ThemeList $themeList
     * @param BuilderPool $builderPool
     * @param ThemeSuggester $themeSuggester
     * @param ThemeParentResolver $parentResolver
     * @param HyvaVersionDetector $hyvaVersionDetector
     */
    public function __construct(
        private readonly ThemePath $themePath,
        private readonly ThemeList $themeList,
        private readonly BuilderPool $builderPool,
        private readonly ThemeSuggester $themeSuggester,
        private readonly ThemeParentResolver $parentResolver,
        private readonly HyvaVersionDetector $hyvaVersionDetector,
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
            ->setName($this->getCommandName('theme', 'build'))
            ->setDescription('Builds a Magento theme')
            ->addArgument(
                'themeCodes',
                InputArgument::IS_ARRAY,
                'Theme codes to build (format: Vendor/theme, Vendor, ...)',
            )
            ->addOption(
                'dry-run',
                null,
                InputOption::VALUE_NONE,
                'Show which themes would be built and with which builder, without building anything',
            )
            ->setAliases(['frontend:build']);
        $this->addParentThemeOptions();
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
        /** @var array<string> $themeCodes */
        $themeCodes = $input->getArgument('themeCodes');
        $dryRun = (bool) $input->getOption('dry-run');

        if ($dryRun) {
            $this->io->note('DRY RUN MODE: No themes will be built');
        }

        // Allow wildcards using the AbstractCommand helper
        if (!empty($themeCodes)) {
            $themeCodes = $this->resolveVendorThemes($themeCodes, $this->themeList);

            // If wildcards matched nothing and no other explicit themes remain
            if (empty($themeCodes)) {
                if ($this->isJsonOutput()) {
                    $this->writeJson(
                        $dryRun
                            ? $this->buildDryRunResult([], [])
                            : ['success' => true, 'duration_seconds' => 0.0, 'built' => [], 'failed' => []],
                    );
                }

                return Command::SUCCESS;
            }
        }

        $isVerbose = $this->isVerbose($output);

        if (empty($themeCodes)) {
            $themes = $this->themeList->getAllThemes();
            $options = array_values(array_map(static fn($theme) => $theme->getCode(), $themes));

            if (!$this->isInteractiveTerminal($output)) {
                $this->displayAvailableThemes($this->io);
                return $this->failMissingInput('No themes specified. Pass one or more theme codes, e.g. Magento/luma.');
            }

            // Set environment variables for Laravel Prompts
            $this->setPromptEnvironment();

            $themeCodesPrompt = new MultiSearchPrompt(
                label: 'Select themes to build',
                options: static fn(string $value) => empty($value)
                    ? $options
                    : array_values(array_filter($options, static fn($option) => stripos($option, $value) !== false)),
                placeholder: 'Type to search theme...',
                hint: 'Type to search, arrow keys to navigate, Space to toggle, Enter to confirm',
                required: false,
            );

            try {
                $themeCodes = $themeCodesPrompt->prompt();
                \Laravel\Prompts\Prompt::terminal()->restoreTty();
                /** @var array<string> $themeCodes */

                // Reset environment
                $this->resetPromptEnvironment();

                // If no themes selected, show available themes
                if (empty($themeCodes)) {
                    $this->io->info('No themes selected.');
                    return Command::SUCCESS;
                }
            } catch (\Exception $e) {
                // Reset environment on exception
                $this->resetPromptEnvironment();
                // Fallback if prompt fails
                $this->io->error('Interactive mode failed: ' . $e->getMessage());
                $this->displayAvailableThemes($this->io);
                $this->io->newLine();
                return Command::SUCCESS;
            }
        }

        // Correct theme names first so parents are resolved for the final theme codes
        $validatedCodes = [];
        $invalidCodes = [];
        foreach ($themeCodes as $themeCode) {
            $validated = $this->validateAndCorrectTheme($themeCode, $this->io, $output);
            if ($validated === null) {
                $invalidCodes[] = $themeCode;
                continue;
            }
            $validatedCodes[] = $validated;
        }

        if ($validatedCodes === []) {
            $this->writeJsonError(sprintf('No valid themes found: %s', implode(', ', $invalidCodes)));
            return Command::FAILURE;
        }

        $validatedCodes = $this->expandWithParents($input, $output, $validatedCodes);

        if ($dryRun) {
            return $this->planBuildThemes($validatedCodes, $invalidCodes);
        }

        $result = $this->processBuildThemes($validatedCodes, $this->io, $output, $isVerbose, $invalidCodes);

        return $invalidCodes !== [] ? Command::FAILURE : $result;
    }

    /**
     * Report which themes would be built and with which builder, without running any builder.
     *
     * @param array<string> $themeCodes
     * @param array<string> $failedCodes Theme codes that were already rejected as invalid
     * @return int
     */
    private function planBuildThemes(array $themeCodes, array $failedCodes): int
    {
        $plan = [];
        foreach ($themeCodes as $themeCode) {
            $themePath = $this->themePath->getPath($themeCode);
            $builder = $themePath === null ? null : $this->builderPool->getBuilder($themePath);

            if ($themePath === null || $builder === null) {
                $this->io->error("No suitable builder found for theme $themeCode.");
                $failedCodes[] = $themeCode;
                continue;
            }

            $plan[] = ['theme' => $themeCode, 'builder' => $builder->getName(), 'path' => $themePath];
        }

        if ($this->isJsonOutput()) {
            $this->writeJson($this->buildDryRunResult($plan, $failedCodes));
        } else {
            $this->displayBuildPlan($plan);
        }

        return $failedCodes === [] ? Command::SUCCESS : Command::FAILURE;
    }

    /**
     * Build the JSON document of a dry run.
     *
     * @param array $plan
     * @phpstan-param array<int, BuildPlanEntry> $plan
     * @param array<string> $failedCodes
     * @return array<string, mixed>
     */
    private function buildDryRunResult(array $plan, array $failedCodes): array
    {
        return [
            'success' => $failedCodes === [],
            'dry_run' => true,
            'would_build' => $plan,
            'failed' => $failedCodes,
        ];
    }

    /**
     * Display the themes a dry run would build.
     *
     * @param array $plan
     * @phpstan-param array<int, BuildPlanEntry> $plan
     * @return void
     */
    private function displayBuildPlan(array $plan): void
    {
        if ($plan === []) {
            return;
        }

        $table = new Table($this->io);
        $table->setHeaders(['Theme', 'Builder', 'Path']);
        foreach ($plan as $entry) {
            $table->addRow([$entry['theme'], $entry['builder'], $entry['path']]);
        }
        $table->render();

        $this->io->success(sprintf('Dry run: %d theme(s) would be built. Nothing was built.', count($plan)));
    }

    /**
     * Prepend the parent themes of the selected themes, topmost ancestor first, without duplicates.
     *
     * @param InputInterface $input
     * @param OutputInterface $output
     * @param array<string> $themeCodes
     * @return array<string>
     */
    private function expandWithParents(InputInterface $input, OutputInterface $output, array $themeCodes): array
    {
        $parentsByTheme = [];
        $chains = [];
        $missing = [];
        foreach ($themeCodes as $themeCode) {
            $parents = $this->parentResolver->getBuildableParents($themeCode);
            $parentsByTheme[$themeCode] = $parents;
            if ($parents !== []) {
                $chains[$themeCode] = $this->parentResolver->getInheritanceChain($themeCode);
            }
            foreach ($parents as $parent) {
                if (!in_array($parent, $themeCodes, true)) {
                    $missing[$parent] = true;
                }
            }
        }

        $includeMissing = $this->confirmParentThemes(
            $input,
            $output,
            count($themeCodes) === 1 ? $themeCodes[array_key_first($themeCodes)] : 'Selected themes',
            array_keys($missing),
            $chains,
        );

        $result = [];
        foreach ($themeCodes as $themeCode) {
            foreach ($parentsByTheme[$themeCode] as $parent) {
                if (in_array($parent, $themeCodes, true) || $includeMissing) {
                    $result[$parent] = true;
                }
            }
            $result[$themeCode] = true;
        }

        return array_map('strval', array_keys($result));
    }

    /**
     * Display available themes
     *
     * @param SymfonyStyle $io
     * @return void
     */
    private function displayAvailableThemes(SymfonyStyle $io): void
    {
        $table = new Table($io);
        $table->setHeaders(['Theme Code', 'Title']);

        foreach ($this->themeList->getAllThemes() as $theme) {
            $table->addRow([$theme->getCode(), $theme->getThemeTitle()]);
        }

        $table->render();
        $io->info('Usage: bin/magento mageforge:theme:build <theme-code> [<theme-code>...]');
    }

    /**
     * Process theme building
     *
     * @param array<string> $themeCodes
     * @param SymfonyStyle $io
     * @param OutputInterface $output
     * @param bool $isVerbose
     * @param array<string> $failedCodes Theme codes that were already rejected as invalid
     * @return int
     */
    private function processBuildThemes(
        array $themeCodes,
        SymfonyStyle $io,
        OutputInterface $output,
        bool $isVerbose,
        array $failedCodes = [],
    ): int {
        $startTime = microtime(true);
        $successList = [];
        $failedCount = 0;
        $totalThemes = count($themeCodes);

        if ($isVerbose || $this->isJsonOutput()) {
            $io->title(sprintf('Building %d theme(s)', $totalThemes));

            foreach ($themeCodes as $themeCode) {
                if (!$this->processTheme($themeCode, $io, $output, $isVerbose, $successList)) {
                    $failedCount++;
                    $failedCodes[] = $themeCode;
                }
            }
        } else {
            // Use the existing spinner with a customized message
            foreach ($themeCodes as $index => $themeCode) {
                $currentTheme = (int) $index + 1;

                // Validate theme and handle suggestions BEFORE showing spinner
                $validatedTheme = $this->validateAndCorrectTheme($themeCode, $io, $output);

                if ($validatedTheme === null) {
                    // Theme validation failed or user cancelled - skip this theme
                    $failedCount++;
                    $failedCodes[] = $themeCode;
                    continue;
                }

                // Show which theme is currently being built (with validated/corrected name)
                $themeNameCyan = sprintf('<fg=cyan>%s</>', $validatedTheme);
                $spinner = new Spinner(sprintf(
                    'Building %s (%d of %d) ...',
                    $themeNameCyan,
                    $currentTheme,
                    $totalThemes,
                ));
                $success = false;

                $spinner->spin(function () use ($validatedTheme, $io, $output, $isVerbose, &$successList, &$success) {
                    $success = $this->buildValidatedTheme($validatedTheme, $io, $output, $isVerbose, $successList);
                    return true;
                });

                if ($success) {
                    // Show that the theme was successfully built
                    $io->writeln(sprintf(
                        '   Building %s (%d of %d) ... <fg=green>done</>',
                        $themeNameCyan,
                        $currentTheme,
                        $totalThemes,
                    ));
                } else {
                    $failedCount++;
                    $failedCodes[] = $validatedTheme;
                    // Show that an error occurred while building the theme
                    $io->writeln(sprintf(
                        '   Building %s (%d of %d) ... <fg=red>failed</>',
                        $themeNameCyan,
                        $currentTheme,
                        $totalThemes,
                    ));
                }
            }
        }

        $duration = microtime(true) - $startTime;
        if ($this->isJsonOutput()) {
            $this->writeJson([
                'success' => $failedCodes === [],
                'duration_seconds' => $this->roundSeconds($duration),
                'built' => array_map(static fn(array $entry): array => [
                    'theme' => $entry['theme'],
                    'builder' => $entry['builder'],
                    'hyva_version' => $entry['hyvaVersion'],
                ], $successList),
                'failed' => $failedCodes,
            ]);
        } else {
            $this->displayBuildSummary($io, $successList, $duration);
        }

        return $failedCount > 0 ? Command::FAILURE : Command::SUCCESS;
    }

    /**
     * Validate theme and correct if invalid (with suggestions)
     *
     * @param string $themeCode
     * @param SymfonyStyle $io
     * @param OutputInterface $output
     * @return string|null Validated/corrected theme code or null if invalid/cancelled
     */
    private function validateAndCorrectTheme(string $themeCode, SymfonyStyle $io, OutputInterface $output): ?string
    {
        // Get theme path
        $themePath = $this->themePath->getPath($themeCode);
        if ($themePath === null) {
            // Try to suggest similar themes
            $correctedTheme = $this->handleInvalidThemeWithSuggestions($themeCode, $this->themeSuggester, $output);

            // If no theme was selected, return null
            if ($correctedTheme === null) {
                return null;
            }

            // Double-check the corrected theme exists
            $themePath = $this->themePath->getPath($correctedTheme);
            if ($themePath === null) {
                $io->error("Theme $correctedTheme is not installed.");
                return null;
            }

            $io->info("Using theme: $correctedTheme");
            return $correctedTheme;
        }

        return $themeCode;
    }

    /**
     * Build a validated theme (theme existence already confirmed)
     *
     * @param string $themeCode
     * @param SymfonyStyle $io
     * @param OutputInterface $output
     * @param bool $isVerbose
     * @param array $successList
     * @phpstan-param array<int, BuildSuccessEntry> $successList
     * @return bool
     */
    private function buildValidatedTheme(
        string $themeCode,
        SymfonyStyle $io,
        OutputInterface $output,
        bool $isVerbose,
        array &$successList,
    ): bool {
        $themePath = $this->themePath->getPath($themeCode);

        if ($themePath === null) {
            $io->error("Could not find path for theme $themeCode.");
            return false;
        }

        // Find appropriate builder
        $builder = $this->builderPool->getBuilder($themePath);
        if ($builder === null) {
            $io->error("No suitable builder found for theme $themeCode.");
            return false;
        }

        if ($isVerbose) {
            $io->section(sprintf('Building theme %s using %s builder', $themeCode, $builder->getName()));
        }

        // Build the theme
        if (!$builder->build($themeCode, $themePath, $io, $output, $isVerbose)) {
            $io->error("Failed to build theme $themeCode.");
            return false;
        }

        $hyvaVersion = $this->isHyvaTheme($themeCode, $builder) ? $this->hyvaVersionDetector->getVersion() : null;
        $successList[] = [
            'theme' => $themeCode,
            'builder' => $builder->getName(),
            'hyvaVersion' => $hyvaVersion,
        ];
        return true;
    }

    /**
     * Check whether a built theme is a Hyvä theme, directly or through its parent chain.
     *
     * A child theme extending a custom Hyvä base uses the TailwindCSS builder, so its ancestors are checked too.
     *
     * @param string $themeCode
     * @param BuilderInterface $builder
     * @return bool
     */
    private function isHyvaTheme(string $themeCode, BuilderInterface $builder): bool
    {
        if ($builder->getName() === self::HYVA_BUILDER_NAME || str_starts_with($themeCode, self::HYVA_THEME_PREFIX)) {
            return true;
        }

        foreach ($this->parentResolver->getInheritanceChain($themeCode) as $ancestor) {
            if (str_starts_with($ancestor->code, self::HYVA_THEME_PREFIX)) {
                return true;
            }

            $ancestorPath = $this->themePath->getPath($ancestor->code);
            $ancestorBuilder = $ancestorPath === null ? null : $this->builderPool->getBuilder($ancestorPath);
            if ($ancestorBuilder?->getName() === self::HYVA_BUILDER_NAME) {
                return true;
            }
        }

        return false;
    }

    /**
     * Process a single theme
     *
     * @param string $themeCode
     * @param SymfonyStyle $io
     * @param OutputInterface $output
     * @param bool $isVerbose
     * @param array $successList
     * @phpstan-param array<int, BuildSuccessEntry> $successList
     * @return bool
     */
    private function processTheme(
        string $themeCode,
        SymfonyStyle $io,
        OutputInterface $output,
        bool $isVerbose,
        array &$successList,
    ): bool {
        // Validate and correct theme
        $validatedTheme = $this->validateAndCorrectTheme($themeCode, $io, $output);

        if ($validatedTheme === null) {
            return false;
        }

        // Build the validated theme
        return $this->buildValidatedTheme($validatedTheme, $io, $output, $isVerbose, $successList);
    }

    /**
     * Display build summary
     *
     * @param SymfonyStyle $io
     * @param array $successList
     * @phpstan-param array<int, BuildSuccessEntry> $successList
     * @param float $duration
     */
    private function displayBuildSummary(SymfonyStyle $io, array $successList, float $duration): void
    {
        $io->newLine();

        $successCount = count($successList);

        if ($successCount > 0) {
            $io->success(sprintf(
                '🚀 Successfully built %d theme(s). Build process completed in %.2f seconds.',
                $successCount,
                $duration,
            ));
            $io->writeln('Summary:');
            $io->newLine();
        } else {
            $io->warning(sprintf(
                'Build process completed in %.2f seconds, but no themes were built successfully.',
                $duration,
            ));
            return;
        }

        foreach ($successList as $entry) {
            $versionSuffix = $entry['hyvaVersion'] !== null
                ? sprintf(' <fg=gray>(Hyvä %s)</>', $entry['hyvaVersion'])
                : '';
            $io->writeln(sprintf(
                '✅ <fg=cyan>%s</>: Built successfully using <fg=magenta>%s</> builder%s',
                $entry['theme'],
                $entry['builder'],
                $versionSuffix,
            ));
        }

        $io->newLine();
    }
}
