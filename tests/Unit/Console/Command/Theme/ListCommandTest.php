<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Console\Command\Theme;

use Magento\Framework\Console\Cli;
use OpenForgeProject\MageForge\Console\Command\Theme\ListCommand;
use OpenForgeProject\MageForge\Model\ThemeList;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

class ListCommandTest extends TestCase
{
    /**
     * @var ThemeList&Stub
     */
    private $themeList;
    /**
     * @var ListCommand
     */
    private ListCommand $command;

    protected function setUp(): void
    {
        $this->themeList = $this->createStub(ThemeList::class);
        $this->command = new ListCommand($this->themeList);
    }

    public function testDisplaysInfoMessageWhenNoThemesExist(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([]);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $this->assertStringContainsString('No themes found.', $tester->getDisplay());
    }

    public function testDisplaysTableOfAvailableThemes(): void
    {
        $theme = new FakeThemeWithTitle('Vendor/theme', 'Vendor Theme');

        $this->themeList->method('getAllThemes')->willReturn(['frontend/Vendor/theme' => $theme]);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString('Available Themes:', $display);
        $this->assertStringContainsString('Vendor/theme', $display);
        $this->assertStringContainsString('Vendor Theme', $display);
        $this->assertStringContainsString('frontend/Vendor/theme', $display);
    }

    public function testJsonOutputListsThemes(): void
    {
        $theme = new FakeThemeWithTitle('Vendor/theme', 'Vendor Theme');
        $this->themeList->method('getAllThemes')->willReturn(['frontend/Vendor/theme' => $theme]);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['--format' => 'json'], ['capture_stderr_separately' => true]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $this->assertStringNotContainsString('Available Themes', $tester->getErrorOutput());
        /** @var array<int, array<string, mixed>> $json */
        $json = json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame('Vendor/theme', $json[0]['code']);
        $this->assertSame('Vendor Theme', $json[0]['title']);
        $this->assertSame('frontend/Vendor/theme', $json[0]['path']);
        $this->assertArrayHasKey('area', $json[0]);
    }

    public function testJsonOutputIsEmptyArrayWithoutThemes(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([]);

        $tester = new CommandTester($this->command);
        $tester->execute(['--json' => true]);

        $this->assertSame([], json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR));
    }

    public function testCommandNameAndAliases(): void
    {
        $this->assertSame('mageforge:theme:list', $this->command->getName());
        $this->assertSame(['frontend:list'], $this->command->getAliases());
    }
}
