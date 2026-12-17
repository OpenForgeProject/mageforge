<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Console\Command\Theme;

use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\Console\Cli;
use Magento\Framework\Filesystem\Driver\File;
use Magento\Framework\Shell;
use OpenForgeProject\MageForge\Console\Command\Theme\InfoCommand;
use OpenForgeProject\MageForge\Model\ThemeList;
use OpenForgeProject\MageForge\Model\ThemePath;
use OpenForgeProject\MageForge\Service\ThemeBuilder\BuilderPool;
use OpenForgeProject\MageForge\Service\ThemeInfoCollector;
use OpenForgeProject\MageForge\Service\ThemeSuggester;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

class InfoCommandTest extends TestCase
{
    /**
     * @var ThemeList&Stub
     */
    private $themeList;
    /**
     * @var InfoCommand
     */
    private InfoCommand $command;

    protected function setUp(): void
    {
        $this->themeList = $this->createStub(ThemeList::class);
        $this->command = new InfoCommand(
            $this->themeList,
            $this->createStub(ThemePath::class),
            $this->createStub(BuilderPool::class),
            $this->createStub(ThemeSuggester::class),
            $this->createStub(Shell::class),
            $this->createStub(File::class),
            $this->createStub(ThemeInfoCollector::class),
            $this->createStub(DirectoryList::class),
        );
    }

    public function testFailsAndListsThemesWithoutThemeCodeInNonInteractiveMode(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([new FakeThemeWithTitle('Vendor/theme', 'Vendor Theme')]);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Cli::RETURN_FAILURE, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString('No theme specified. Available themes:', $display);
        $this->assertStringContainsString('Vendor/theme', $display);
        $this->assertStringContainsString('No theme specified. Pass a theme code, e.g. Magento/luma.', $display);
    }

    public function testJsonOutputFailsWithoutThemeCode(): void
    {
        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['--json' => true]);

        $this->assertSame(Cli::RETURN_FAILURE, $exitCode);
        $this->assertSame(
            ['error' => 'No theme specified. Pass a theme code, e.g. Magento/luma.'],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }
}
