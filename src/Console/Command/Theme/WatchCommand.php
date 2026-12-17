<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Console\Command\Theme;

use Laravel\Prompts\SearchPrompt;
use OpenForgeProject\MageForge\Console\Command\AbstractCommand;
use OpenForgeProject\MageForge\Model\ThemeList;
use OpenForgeProject\MageForge\Model\ThemePath;
use OpenForgeProject\MageForge\Service\ThemeBuilder\BuilderPool;
use OpenForgeProject\MageForge\Service\ThemeParentResolver;
use OpenForgeProject\MageForge\Service\ThemeSuggester;
use Symfony\Component\Console\Input\InputArgument;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;

/**
 * Command for watching theme changes
 */
class WatchCommand extends AbstractCommand
{
    /**
     * @param BuilderPool $builderPool
     * @param ThemeList $themeList
     * @param ThemePath $themePath
     * @param ThemeSuggester $themeSuggester
     * @param ThemeParentResolver $parentResolver
     */
    public function __construct(
        private readonly BuilderPool $builderPool,
        private readonly ThemeList $themeList,
        private readonly ThemePath $themePath,
        private readonly ThemeSuggester $themeSuggester,
        private readonly ThemeParentResolver $parentResolver,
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
            ->setName($this->getCommandName('theme', 'watch'))
            ->setDescription('Watches theme files for changes and rebuilds them automatically')
            ->addArgument('themeCode', InputArgument::OPTIONAL, 'Theme to watch (format: Vendor/theme)')
            ->addOption('theme', 't', InputOption::VALUE_OPTIONAL, 'Theme to watch (format: Vendor/theme)')
            ->setAliases(['frontend:watch']);
        $this->addParentThemeOptions();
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
        $themeCode = $input->getArgument('themeCode');
        $isVerbose = $this->isVerbose($output);

        if (empty($themeCode)) {
            $themeCode = $input->getOption('theme');
        }

        if (empty($themeCode)) {
            if (!$input->isInteractive() || !$this->isInteractiveTerminal($output)) {
                $this->io->error('No theme specified. Pass the theme code as an argument or with --theme.');
                $this->io->writeln('Usage: bin/magento mageforge:theme:watch <theme-code>');
                return self::FAILURE;
            }

            $themes = $this->themeList->getAllThemes();
            $options = [];
            foreach ($themes as $theme) {
                $options[] = $theme->getCode();
            }

            $themeCodePrompt = new SearchPrompt(
                label: 'Select theme to watch',
                options: static fn(string $value) => empty($value)
                    ? $options
                    : array_values(array_filter($options, static fn($option) => stripos($option, $value) !== false)),
                placeholder: 'Type to search theme...',
                scroll: 10,
                hint: 'Type to search, arrow keys to navigate, Enter to confirm',
            );

            $themeCode = $themeCodePrompt->prompt();
            \Laravel\Prompts\Prompt::terminal()->restoreTty();
        }

        if (!is_string($themeCode)) {
            $this->io->error('No valid theme code provided.');
            return self::FAILURE;
        }

        $themePath = $this->themePath->getPath($themeCode);
        if ($themePath === null) {
            // Try to suggest similar themes
            $correctedTheme = $this->handleInvalidThemeWithSuggestions($themeCode, $this->themeSuggester, $output);

            // If no theme was selected, exit
            if ($correctedTheme === null) {
                return self::FAILURE;
            }

            // Use the corrected theme code
            $themeCode = $correctedTheme;
            $themePath = $this->themePath->getPath($themeCode);

            // Double-check the corrected theme exists
            if ($themePath === null) {
                $this->io->error("Theme $themeCode is not installed.");
                return self::FAILURE;
            }

            $this->io->info("Using theme: $themeCode");
        }

        $builder = $this->builderPool->getBuilder($themePath);
        if ($builder === null) {
            $this->io->error("No suitable builder found for theme $themeCode.");
            return self::FAILURE;
        }

        $parents = $this->parentResolver->getBuildableParents($themeCode);
        if ($this->confirmParentThemes($input, $output, $themeCode, $parents, [
            $themeCode => $this->parentResolver->getInheritanceChain($themeCode),
        ])) {
            foreach ($parents as $parent) {
                if (!$this->buildParent($parent, $output, $isVerbose)) {
                    return self::FAILURE;
                }
            }
        }

        return $builder->watch($themeCode, $themePath, $this->io, $output, $isVerbose) ? self::SUCCESS : self::FAILURE;
    }

    /**
     * Build a parent theme once before watching its child.
     *
     * @param string $parentCode
     * @param OutputInterface $output
     * @param bool $isVerbose
     * @return bool
     */
    private function buildParent(string $parentCode, OutputInterface $output, bool $isVerbose): bool
    {
        $parentPath = $this->themePath->getPath($parentCode);
        $parentBuilder = $parentPath === null ? null : $this->builderPool->getBuilder($parentPath);
        if ($parentPath === null || $parentBuilder === null) {
            $this->io->error("Cannot build parent theme $parentCode.");
            return false;
        }

        $this->io->section(sprintf(
            'Building parent theme %s using %s builder',
            $parentCode,
            $parentBuilder->getName(),
        ));
        if (!$parentBuilder->build($parentCode, $parentPath, $this->io, $output, $isVerbose)) {
            $this->io->error("Failed to build parent theme $parentCode.");
            return false;
        }

        return true;
    }
}
