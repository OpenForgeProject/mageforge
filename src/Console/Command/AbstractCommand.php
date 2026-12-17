<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Console\Command;

use Laravel\Prompts\ConfirmPrompt;
use Laravel\Prompts\SelectPrompt;
use Magento\Framework\Console\Cli;
use OpenForgeProject\MageForge\Model\ThemeAncestor;
use OpenForgeProject\MageForge\Model\ThemeList;
use OpenForgeProject\MageForge\Service\ThemeSuggester;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\ConsoleOutputInterface;
use Symfony\Component\Console\Output\NullOutput;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;

/**
 * Abstract base class for MageForge commands
 *
 * Provides common functionality and standardized structure for all commands
 */
abstract class AbstractCommand extends Command
{
    /**
     * Default command group prefix
     */
    protected const COMMAND_PREFIX = 'mageforge';

    protected const FORMAT_TABLE = 'table';
    protected const FORMAT_JSON = 'json';

    /**
     * @var SymfonyStyle
     */
    protected SymfonyStyle $io;

    /**
     * @var bool Whether the current run produces JSON on stdout
     */
    private bool $jsonOutput = false;

    /**
     * @var bool Whether a JSON document was already written during the current run
     */
    private bool $jsonWritten = false;

    /**
     * @var bool Whether the input allows interaction (false with --no-interaction)
     */
    private bool $inputInteractive = true;

    /**
     * @var OutputInterface Real standard output, kept separate from $io which logs to stderr in JSON mode
     */
    private OutputInterface $stdout;

    /**
     * @var array<string, string|null>
     */
    private array $originalEnv = [];

    /**
     * @var array<string, string|null>
     */
    private array $secureEnvStorage = [];

    /**
     * @var array<string, string|null>|null
     */
    private ?array $cachedEnv = null;

    /**
     * Get the command name with proper group structure
     *
     * @param string $group The command group (e.g. 'theme', 'system')
     * @param string $command The specific command (e.g. 'build', 'watch')
     * @return string The properly formatted command name
     */
    protected function getCommandName(string $group, string $command): string
    {
        return sprintf('%s:%s:%s', static::COMMAND_PREFIX, $group, $command);
    }

    /**
     * Execute the command
     *
     * @param InputInterface $input
     * @param OutputInterface $output
     * @return int
     */
    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $this->stdout = $output;
        $this->jsonWritten = false;
        $this->inputInteractive = $input->isInteractive();

        $format = $this->resolveFormat($input);
        if ($format === null) {
            $this->io = new SymfonyStyle($input, $output);
            $this->io->error(sprintf(
                "Invalid format '%s'. Use '%s' or '%s'.",
                $this->getFormatOptionValue($input),
                self::FORMAT_TABLE,
                self::FORMAT_JSON,
            ));
            return Cli::RETURN_FAILURE;
        }

        $this->jsonOutput = $format === self::FORMAT_JSON;
        if ($this->jsonOutput) {
            // Keep stdout reserved for the JSON document; progress and messages go to stderr
            $output = $output instanceof ConsoleOutputInterface ? $output->getErrorOutput() : new NullOutput();
        }

        $this->io = new SymfonyStyle($input, $output);

        // Without a usable terminal (--no-interaction, JSON mode, pipes, CI) no question can be answered.
        // Questions that are not guarded by isInteractiveTerminal() must fall back to their defaults, not block.
        $isInteractiveTerminal = $this->isInteractiveTerminal($output);
        if (!$isInteractiveTerminal) {
            $input->setInteractive(false);
        }
        // Laravel Prompts keeps this flag in process-wide state, so it is set on every run
        \Laravel\Prompts\Prompt::interactive($isInteractiveTerminal);

        try {
            $result = $this->executeCommand($input, $output);
        } catch (\Exception $e) {
            $this->io->error($e->getMessage());
            $this->writeJsonError($e->getMessage());
            return Cli::RETURN_FAILURE;
        }

        if ($result !== Cli::RETURN_SUCCESS) {
            $this->writeJsonError('The command failed. See stderr for details.');
        }

        return $result;
    }

    /**
     * Add the --format and --json options for machine-readable output
     *
     * @return void
     */
    protected function addFormatOption(): void
    {
        $this->addOption(
            'format',
            null,
            InputOption::VALUE_REQUIRED,
            sprintf('Output format: %s or %s', self::FORMAT_TABLE, self::FORMAT_JSON),
            self::FORMAT_TABLE,
        )->addOption('json', null, InputOption::VALUE_NONE, 'Shortcut for --format=json');
    }

    /**
     * Check whether the current run outputs JSON
     *
     * @return bool
     */
    protected function isJsonOutput(): bool
    {
        return $this->jsonOutput;
    }

    /**
     * Write a JSON document to stdout
     *
     * @param mixed $data
     * @return void
     */
    protected function writeJson(mixed $data): void
    {
        $this->stdout->writeln(
            json_encode(
                $data,
                JSON_PRETTY_PRINT
                | JSON_UNESCAPED_SLASHES
                | JSON_UNESCAPED_UNICODE
                | JSON_THROW_ON_ERROR
                | JSON_INVALID_UTF8_SUBSTITUTE,
            ),
            OutputInterface::OUTPUT_RAW,
        );
        $this->jsonWritten = true;
    }

    /**
     * Round a duration for JSON output
     *
     * @param float $seconds
     * @return float
     */
    protected function roundSeconds(float $seconds): float
    {
        return round($seconds, 2);
    }

    /**
     * Fail a run that lacks required input and cannot ask for it
     *
     * @param string $message What is missing, naming the argument or option to pass
     * @return int
     */
    protected function failMissingInput(string $message): int
    {
        $this->io->error($message);
        $this->writeJsonError($message);

        return Cli::RETURN_FAILURE;
    }

    /**
     * Write a JSON error document to stdout when running in JSON mode
     *
     * @param string $message
     * @return void
     */
    protected function writeJsonError(string $message): void
    {
        if ($this->jsonOutput && !$this->jsonWritten) {
            $this->writeJson(['error' => $message]);
        }
    }

    /**
     * Resolve the requested output format
     *
     * @param InputInterface $input
     * @return string|null The format, or null if it is invalid
     */
    private function resolveFormat(InputInterface $input): ?string
    {
        $definition = $this->getDefinition();
        if (!$definition->hasOption('format')) {
            return self::FORMAT_TABLE;
        }

        $format = $this->getFormatOptionValue($input);
        if (!in_array($format, [self::FORMAT_TABLE, self::FORMAT_JSON], true)) {
            return null;
        }

        return $definition->hasOption('json') && $input->getOption('json') ? self::FORMAT_JSON : $format;
    }

    /**
     * Get the raw value of the --format option
     *
     * @param InputInterface $input
     * @return string
     */
    private function getFormatOptionValue(InputInterface $input): string
    {
        $format = $input->getOption('format');

        return is_string($format) ? $format : self::FORMAT_TABLE;
    }

    /**
     * Execute the command logic
     *
     * Each child class must implement this with their specific command logic
     *
     * @param InputInterface $input
     * @param OutputInterface $output
     * @return int
     */
    abstract protected function executeCommand(InputInterface $input, OutputInterface $output): int;

    /**
     * Get if the output is in verbose mode
     *
     * @param OutputInterface $output
     * @return bool
     */
    protected function isVerbose(OutputInterface $output): bool
    {
        return $output->getVerbosity() >= OutputInterface::VERBOSITY_VERBOSE;
    }

    /**
     * Get if the output is in very verbose mode
     *
     * @param OutputInterface $output
     * @return bool
     */
    protected function isVeryVerbose(OutputInterface $output): bool
    {
        return $output->getVerbosity() >= OutputInterface::VERBOSITY_VERY_VERBOSE;
    }

    /**
     * Get if the output is in debug mode
     *
     * @param OutputInterface $output
     * @return bool
     */
    protected function isDebug(OutputInterface $output): bool
    {
        return $output->getVerbosity() >= OutputInterface::VERBOSITY_DEBUG;
    }

    /**
     * Handle invalid theme with interactive suggestions
     *
     * When a theme code is invalid, this method finds similar themes using Levenshtein distance
     * and offers an interactive selection via Laravel Prompts (if terminal is interactive).
     * In non-interactive environments, suggestions are displayed as text.
     *
     * @param string $invalidTheme The invalid theme code entered by user
     * @param ThemeSuggester $themeSuggester Service to find similar themes
     * @param OutputInterface $output Output interface for terminal detection
     * @return string|null The selected theme code, or null if cancelled/no selection
     */
    protected function handleInvalidThemeWithSuggestions(
        string $invalidTheme,
        ThemeSuggester $themeSuggester,
        OutputInterface $output,
    ): ?string {
        if (strlen($invalidTheme) > 255) {
            $this->io->error("Theme name '$invalidTheme' is too long (max. 255 characters).");
            return null;
        }

        $suggestions = $themeSuggester->findSimilarThemes($invalidTheme);

        // No suggestions found
        if (empty($suggestions)) {
            $this->io->error("Theme '$invalidTheme' is not installed and no similar themes were found.");
            return null;
        }

        // Check if terminal is interactive
        if (!$this->isInteractiveTerminal($output)) {
            // Non-interactive fallback: display suggestions as text
            $this->io->error("Theme '$invalidTheme' is not installed.");
            $this->io->writeln("\nDid you mean one of these?");
            foreach ($suggestions as $suggestion) {
                $this->io->writeln("  - $suggestion");
            }
            return null;
        }

        // Interactive mode: show prompt with suggestions
        $this->io->error("Theme '$invalidTheme' is not installed.");
        $this->io->newLine();

        // Prepare options with "None of these" option
        $options = array_merge($suggestions, ['None of these']);

        // Set environment for Docker/DDEV compatibility
        $this->setPromptEnvironment();

        $prompt = new SelectPrompt(
            label: 'Did you mean one of these themes?',
            options: $options,
            scroll: 10,
            hint: 'Arrow keys to navigate, Enter to confirm',
        );

        try {
            $selection = $prompt->prompt();
            \Laravel\Prompts\Prompt::terminal()->restoreTty();
            $this->resetPromptEnvironment();

            // Check if user selected "None of these"
            if ($selection === 'None of these') {
                return null;
            }

            return is_string($selection) ? $selection : null;
        } catch (\Exception $e) {
            $this->resetPromptEnvironment();
            $this->io->error('Selection failed: ' . $e->getMessage());
            return null;
        }
    }

    /**
     * Register the --with-parents / --no-parents options
     *
     * @return void
     */
    protected function addParentThemeOptions(): void
    {
        $this->addOption(
            'with-parents',
            null,
            InputOption::VALUE_NONE,
            'Also build all parent themes first',
        )->addOption('no-parents', null, InputOption::VALUE_NONE, 'Never build parent themes (skips the prompt)');
    }

    /**
     * Decide whether the given parent themes should be built as well.
     *
     * Explicit options win; otherwise the user is asked in interactive terminals
     * and parents are skipped in non-interactive environments.
     *
     * @param InputInterface $input
     * @param OutputInterface $output
     * @param string $label
     * @param array<string> $parents
     * @param array<array<ThemeAncestor>> $chains
     * @return bool
     */
    protected function confirmParentThemes(
        InputInterface $input,
        OutputInterface $output,
        string $label,
        array $parents,
        array $chains = [],
    ): bool {
        if ($parents === [] || $input->getOption('no-parents')) {
            return false;
        }

        if ($input->getOption('with-parents')) {
            return true;
        }

        if (!$input->isInteractive() || !$this->isInteractiveTerminal($output)) {
            return false;
        }

        foreach ($chains as $themeCode => $chain) {
            $this->renderInheritanceTree((string) $themeCode, $chain);
        }

        $this->setPromptEnvironment();
        try {
            $confirmed = (new ConfirmPrompt(
                label: sprintf('Build parent theme(s) of %s first? (%s)', $label, implode(' → ', $parents)),
                default: true,
            ))->prompt();
            \Laravel\Prompts\Prompt::terminal()->restoreTty();
        } catch (\Exception) {
            $confirmed = false;
        } finally {
            $this->resetPromptEnvironment();
        }

        return $confirmed === true;
    }

    /**
     * Render a theme and its ancestors as an indented tree, child on top.
     *
     * @param string $themeCode
     * @param array<ThemeAncestor> $chain
     * @return void
     */
    protected function renderInheritanceTree(string $themeCode, array $chain): void
    {
        $this->io->newLine();
        $this->io->writeln(sprintf('  <fg=cyan;options=bold>%s</> <fg=gray>(selected)</>', $themeCode));

        foreach (array_values($chain) as $level => $ancestor) {
            $indent = str_repeat('   ', $level);
            $status = $ancestor->skipReason === null
                ? '<fg=green>will be built</>'
                : sprintf('<fg=gray>skipped: %s</>', $ancestor->skipReason);
            $this->io->writeln(sprintf(
                '  %s└─ <fg=yellow>%s</> <fg=gray>(parent)</> · %s',
                $indent,
                $ancestor->code,
                $status,
            ));
        }

        $this->io->newLine();
    }

    /**
     * Check if terminal is interactive (supports Laravel Prompts)
     *
     * @param OutputInterface $output
     * @return bool
     */
    protected function isInteractiveTerminal(OutputInterface $output): bool
    {
        // Prompts would corrupt the JSON document and cannot be answered by agents
        if ($this->jsonOutput) {
            return false;
        }

        // --no-interaction (-n) disables every prompt
        if (!$this->inputInteractive) {
            return false;
        }

        // Check if output supports ANSI
        if (!$output->isDecorated()) {
            return false;
        }

        // Check if STDIN is available (undefined outside the CLI SAPI)
        if (!defined('STDIN')) {
            return false;
        }

        // Check for CI environments
        $nonInteractiveEnvs = [
            'CI',
            'GITHUB_ACTIONS',
            'GITLAB_CI',
            'JENKINS_URL',
            'TEAMCITY_VERSION',
        ];

        foreach ($nonInteractiveEnvs as $env) {
            if ($this->getEnvVar($env) || $this->getServerVar($env)) {
                return false;
            }
        }

        return $this->isRealTtyAvailable();
    }

    /**
     * Check if a real, usable TTY is attached to the current process.
     *
     * Extracted into its own method (rather than inlined in isInteractiveTerminal()) so it
     * can be overridden in tests, since its result otherwise depends on the invoking shell.
     *
     * @return bool
     */
    protected function isRealTtyAvailable(): bool
    {
        // phpcs:ignore Magento2.Security.InsecureFunction.Found -- shell_exec required for TTY detection
        $sttyOutput = shell_exec('stty -g 2>/dev/null');
        return !empty($sttyOutput);
    }

    /**
     * Set environment variables for Laravel Prompts in Docker/DDEV
     *
     * @return void
     */
    protected function setPromptEnvironment(): void
    {
        // Store original values for restoration
        $this->originalEnv = [
            'COLUMNS' => $this->getEnvVar('COLUMNS'),
            'LINES' => $this->getEnvVar('LINES'),
            'TERM' => $this->getEnvVar('TERM'),
        ];

        // Set terminal dimensions for proper rendering
        $this->setEnvVar('COLUMNS', '100');
        $this->setEnvVar('LINES', '40');
        $this->setEnvVar('TERM', 'xterm-256color');
    }

    /**
     * Reset environment variables to original state
     *
     * @return void
     */
    protected function resetPromptEnvironment(): void
    {
        foreach ($this->originalEnv as $key => $value) {
            if ($value === null) {
                $this->removeSecureEnvironmentValue($key);
            } else {
                $this->setEnvVar($key, $value);
            }
        }
    }

    /**
     * Safely get environment variable with sanitization
     *
     * @param string $name
     * @return string|null
     */
    private function getEnvVar(string $name): ?string
    {
        $value = $this->getSecureEnvironmentValue($name);

        if ($value === null || $value === '') {
            return null;
        }

        return $this->sanitizeEnvironmentValue($name, $value);
    }

    /**
     * Securely retrieve environment variable without direct superglobal access
     *
     * @param string $name
     * @return string|null
     */
    private function getSecureEnvironmentValue(string $name): ?string
    {
        if (!preg_match('/^[A-Z_][A-Z0-9_]*$/', $name)) {
            return null;
        }

        $envVars = $this->getCachedEnvironmentVariables();
        return $envVars[$name] ?? null;
    }

    /**
     * Cache and filter environment variables safely
     *
     * @return array<string, string|null>
     */
    private function getCachedEnvironmentVariables(): array
    {
        if ($this->cachedEnv === null) {
            $this->cachedEnv = [];
            $allowedVars = [
                'COLUMNS',
                'LINES',
                'TERM',
                'CI',
                'GITHUB_ACTIONS',
                'GITLAB_CI',
                'JENKINS_URL',
                'TEAMCITY_VERSION',
            ];

            foreach ($allowedVars as $var) {
                if (isset($this->secureEnvStorage[$var])) {
                    $this->cachedEnv[$var] = $this->secureEnvStorage[$var];
                } else {
                    $globalEnv = filter_input_array(INPUT_ENV) ?: [];
                    if (array_key_exists($var, $globalEnv)) {
                        $this->cachedEnv[$var] = (string) $globalEnv[$var];
                    }
                }
            }
        }

        return $this->cachedEnv;
    }

    /**
     * Sanitize environment value based on variable type
     *
     * @param string $name
     * @param string $value
     * @return string|null
     */
    private function sanitizeEnvironmentValue(string $name, string $value): ?string
    {
        return match ($name) {
            'COLUMNS', 'LINES' => $this->sanitizeNumericValue($value),
            'TERM' => $this->sanitizeTermValue($value),
            'CI', 'GITHUB_ACTIONS', 'GITLAB_CI' => $this->sanitizeBooleanValue($value),
            'JENKINS_URL', 'TEAMCITY_VERSION' => $this->sanitizeAlphanumericValue($value),
            default => $this->sanitizeAlphanumericValue($value),
        };
    }

    /**
     * Sanitize numeric values (COLUMNS, LINES)
     *
     * @param string $value
     * @return string|null
     */
    private function sanitizeNumericValue(string $value): ?string
    {
        $filtered = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 9999]]);
        return $filtered !== false ? (string) $filtered : null;
    }

    /**
     * Sanitize terminal type values
     *
     * @param string $value
     * @return string|null
     */
    private function sanitizeTermValue(string $value): ?string
    {
        $sanitized = preg_replace('/[^a-zA-Z0-9\-]/', '', $value);
        if ($sanitized === null) {
            return null;
        }
        return strlen($sanitized) > 0 && strlen($sanitized) <= 50 ? $sanitized : null;
    }

    /**
     * Sanitize boolean-like values
     *
     * @param string $value
     * @return string|null
     */
    private function sanitizeBooleanValue(string $value): ?string
    {
        $cleaned = strtolower(trim($value));
        return in_array($cleaned, ['1', 'true', 'yes', 'on'], true) ? $cleaned : null;
    }

    /**
     * Sanitize alphanumeric values
     *
     * @param string $value
     * @return string|null
     */
    private function sanitizeAlphanumericValue(string $value): ?string
    {
        $sanitized = preg_replace('/[^\w\-.]/', '', $value);
        if ($sanitized === null) {
            return null;
        }
        return strlen($sanitized) > 0 && strlen($sanitized) <= 255 ? $sanitized : null;
    }

    /**
     * Safely get server variable with sanitization
     *
     * @param string $name
     * @return string|null
     */
    private function getServerVar(string $name): ?string
    {
        if (!preg_match('/^[A-Z_][A-Z0-9_]*$/', $name)) {
            return null;
        }

        $serverVars = filter_input_array(INPUT_SERVER) ?: [];
        $value = $serverVars[$name] ?? null;

        if (!is_string($value) || $value === '') {
            return null;
        }

        return $this->sanitizeAlphanumericValue($value);
    }

    /**
     * Safely set environment variable with validation
     *
     * @param string $name
     * @param string $value
     * @return void
     */
    private function setEnvVar(string $name, string $value): void
    {
        if (!preg_match('/^[A-Z_][A-Z0-9_]*$/', $name)) {
            return;
        }

        $sanitizedValue = $this->sanitizeEnvironmentValue($name, $value);

        if ($sanitizedValue !== null) {
            $this->setSecureEnvironmentValue($name, $sanitizedValue);
        }
    }

    /**
     * Securely store environment variable without direct superglobal access
     *
     * @param string $name
     * @param string $value
     * @return void
     */
    private function setSecureEnvironmentValue(string $name, string $value): void
    {
        $this->secureEnvStorage[$name] = $value;
    }

    /**
     * Clear the environment variable cache
     */
    private function clearEnvironmentCache(): void
    {
        $this->secureEnvStorage = [];
        $this->cachedEnv = null;
    }

    /**
     * Securely remove environment variable from cache
     *
     * @param string $name
     * @return void
     */
    private function removeSecureEnvironmentValue(string $name): void
    {
        unset($this->secureEnvStorage[$name]);
        $this->clearEnvironmentCache();
    }

    /**
     * Resolve vendor theme codes (e.g., Vendor to all underlying vendor themes)
     *
     * @param array<string> $themeCodes
     * @param ThemeList $themeList
     * @return array<string>
     */
    protected function resolveVendorThemes(array $themeCodes, ThemeList $themeList): array
    {
        $resolved = [];
        $availableThemes = null;

        foreach ($themeCodes as $code) {
            // Check if it's explicitly a wildcard OR just a vendor name without a slash
            $isExplicitWildcard = \str_ends_with($code, '/*');
            $isVendorOnly = !\str_contains($code, '/');

            if ($isExplicitWildcard || $isVendorOnly) {
                // Lazy-load themes only when needed
                if ($availableThemes === null) {
                    $availableThemes = array_map(static fn($theme) => $theme->getCode(), $themeList->getAllThemes());
                }

                if ($isExplicitWildcard) {
                    $prefix = substr($code, 0, -1); // Keeps the trailing slash, e.g. "Vendor/"
                } else {
                    $prefix = $code . '/'; // e.g. "Vendor" -> "Vendor/"
                }

                $matched = array_filter($availableThemes, static fn(string $availableCode) => \str_starts_with(
                    $availableCode,
                    $prefix,
                ));

                if (empty($matched)) {
                    $this->io->warning(sprintf("No themes found for vendor/prefix '%s'", $prefix));

                    // If they typed just a word and it wasn't a vendor,
                    // we still add it so standard Magento validation kicks in later.
                    if ($isVendorOnly) {
                        $resolved[] = $code;
                    }
                } else {
                    $this->io->note(sprintf(
                        "Resolved vendor '%s' to %d theme(s): %s",
                        $code,
                        count($matched),
                        implode(', ', $matched),
                    ));

                    foreach ($matched as $match) {
                        $resolved[] = $match;
                    }
                }
            } else {
                $resolved[] = $code;
            }
        }

        // Return a fresh list without duplicates
        return array_values(array_unique($resolved));
    }
}
