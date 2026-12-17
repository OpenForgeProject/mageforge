<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Console\Command\Theme;

use Laravel\Prompts\Prompt;
use OpenForgeProject\MageForge\Console\Command\Theme\BuildCommand;
use OpenForgeProject\MageForge\Model\ThemeAncestor;
use OpenForgeProject\MageForge\Model\ThemeList;
use OpenForgeProject\MageForge\Model\ThemePath;
use OpenForgeProject\MageForge\Service\Hyva\HyvaVersionDetector;
use OpenForgeProject\MageForge\Service\ThemeBuilder\BuilderInterface;
use OpenForgeProject\MageForge\Service\ThemeBuilder\BuilderPool;
use OpenForgeProject\MageForge\Service\ThemeParentResolver;
use OpenForgeProject\MageForge\Service\ThemeSuggester;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Output\BufferedOutput;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Tester\CommandTester;

class BuildCommandTest extends TestCase
{
    /**
     * @var ThemePath&Stub
     */
    private $themePath;
    /**
     * @var ThemeList&Stub
     */
    private $themeList;
    /**
     * @var BuilderPool&Stub
     */
    private $builderPool;
    /**
     * @var ThemeSuggester&Stub
     */
    private $themeSuggester;
    /**
     * @var ThemeParentResolver&Stub
     */
    private $parentResolver;
    /**
     * @var HyvaVersionDetector&Stub
     */
    private $hyvaVersionDetector;
    /**
     * @var BuildCommand
     */
    private BuildCommand $command;

    protected function setUp(): void
    {
        // The non-verbose build path renders a Laravel Prompts spinner, which
        // writes ANSI animation frames directly to STDOUT past the CommandTester
        // and garbles the PHPUnit progress output. Send it to a buffer instead.
        Prompt::setOutput(new BufferedOutput());

        $this->themePath = $this->createStub(ThemePath::class);
        $this->themeList = $this->createStub(ThemeList::class);
        $this->builderPool = $this->createStub(BuilderPool::class);
        $this->themeSuggester = $this->createStub(ThemeSuggester::class);
        $this->parentResolver = $this->createStub(ThemeParentResolver::class);
        $this->hyvaVersionDetector = $this->createStub(HyvaVersionDetector::class);
        $this->command = $this->createCommand();
    }

    public function testCommandNameAndAlias(): void
    {
        $this->assertSame('mageforge:theme:build', $this->command->getName());
        $this->assertSame(['frontend:build'], $this->command->getAliases());
    }

    public function testBuildsThemeVerboseAndReportsSummary(): void
    {
        $themePath = $this->createMock(ThemePath::class);
        $themePath
            ->expects($this->atLeastOnce())
            ->method('getPath')
            ->with('Vendor/theme')
            ->willReturn('/path/to/theme');
        $builder = $this->createMock(BuilderInterface::class);
        $builder->method('getName')->willReturn('tailwind');
        $builder
            ->expects($this->once())
            ->method('build')
            ->with('Vendor/theme', '/path/to/theme')
            ->willReturn(true);
        $builderPool = $this->createMock(BuilderPool::class);
        $builderPool->expects($this->once())->method('getBuilder')->with('/path/to/theme')->willReturn($builder);
        $command = $this->createCommand(themePath: $themePath, builderPool: $builderPool);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute(
            ['themeCodes' => ['Vendor/theme']],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertSame(Command::SUCCESS, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString('Building 1 theme(s)', $display);
        $this->assertStringContainsString('Building theme Vendor/theme using tailwind builder', $display);
        $this->assertStringContainsString('Successfully built 1 theme(s)', $display);
        $this->assertStringContainsString('Summary:', $display);
        $this->assertStringContainsString('Vendor/theme', $display);
        $this->assertStringContainsString('Built successfully using tailwind builder', $display);
        $this->assertMatchesRegularExpression(
            '/Build process completed in \d{1,2}\.\d{2} seconds/',
            (string) preg_replace('/\s+/', ' ', $display),
            'Duration must be a small positive number of seconds',
        );
    }

    public function testWithParentsBuildsParentsBeforeChild(): void
    {
        $this->parentResolver->method('getBuildableParents')->willReturn(['Vendor/base', 'Vendor/video']);
        $this->themePath->method('getPath')->willReturnCallback(static fn(string $code): string => '/p/' . $code);
        $built = [];
        $builder = $this->createNamedBuilder('tailwind');
        $builder->method('build')->willReturnCallback(static function (string $code) use (&$built): bool {
            $built[] = $code;
            return true;
        });
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $tester->execute(
            ['themeCodes' => ['Vendor/child'], '--with-parents' => true],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertSame(['Vendor/base', 'Vendor/video', 'Vendor/child'], $built);
    }

    public function testNoParentsOptionSkipsParents(): void
    {
        $this->parentResolver->method('getBuildableParents')->willReturn(['Vendor/base']);
        $this->themePath->method('getPath')->willReturn('/p');
        $built = [];
        $builder = $this->createNamedBuilder('tailwind');
        $builder->method('build')->willReturnCallback(static function (string $code) use (&$built): bool {
            $built[] = $code;
            return true;
        });
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $tester->execute(
            ['themeCodes' => ['Vendor/child'], '--no-parents' => true],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertSame(['Vendor/child'], $built);
    }

    public function testBuildsThemeNonVerboseWithProgressLine(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $builder = $this->createNamedBuilder('hyva');
        $builder->method('build')->willReturn(true);
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/theme']]);

        $this->assertSame(Command::SUCCESS, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString('Building Vendor/theme (1 of 1) ... done', $display);
        $this->assertStringContainsString('Successfully built 1 theme(s)', $display);
    }

    public function testReportsFailureLineWhenBuildFails(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $builder = $this->createNamedBuilder('hyva');
        $builder->method('build')->willReturn(false);
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/theme']]);

        $this->assertSame(Command::FAILURE, $exitCode);
        $display = (string) preg_replace('/\s+/', ' ', $tester->getDisplay());
        $this->assertStringContainsString('Building Vendor/theme (1 of 1) ... failed', $display);
        $this->assertStringContainsString('no themes were built successfully', $display);
    }

    public function testReportsErrorWhenNoBuilderFound(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $this->builderPool->method('getBuilder')->willReturn(null);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(
            ['themeCodes' => ['Vendor/theme']],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertSame(Command::FAILURE, $exitCode);
        $display = (string) preg_replace('/\s+/', ' ', $tester->getDisplay());
        $this->assertStringContainsString('No suitable builder found for theme Vendor/theme.', $display);
        $this->assertStringContainsString('no themes were built successfully', $display);
    }

    public function testSkipsUnknownThemeWithoutSuggestions(): void
    {
        $this->themePath->method('getPath')->willReturn(null);
        $this->themeSuggester->method('findSimilarThemes')->willReturn([]);
        $builderPool = $this->createMock(BuilderPool::class);
        $builderPool->expects($this->never())->method('getBuilder');
        $command = $this->createCommand(builderPool: $builderPool);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute(
            ['themeCodes' => ['Vendor/unknown']],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertSame(Command::FAILURE, $exitCode);
        $normalized = (string) preg_replace('/\s+/', ' ', $tester->getDisplay());
        $this->assertStringContainsString(
            "Theme 'Vendor/unknown' is not installed and no similar themes were found.",
            $normalized,
        );
    }

    public function testNoArgumentsInNonInteractiveModeFailsAndListsThemes(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([
            new FakeThemeWithTitle('Vendor/theme', 'Vendor Theme'),
        ]);
        $builderPool = $this->createMock(BuilderPool::class);
        $builderPool->expects($this->never())->method('getBuilder');
        $command = $this->createCommand(builderPool: $builderPool);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Command::FAILURE, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString('Theme Code', $display);
        $this->assertStringContainsString('Title', $display);
        $this->assertStringContainsString('Vendor/theme', $display);
        $this->assertStringContainsString('Vendor Theme', $display);
        $this->assertStringContainsString('Usage: bin/magento mageforge:theme:build <theme-code>', $display);
        $this->assertStringContainsString('No themes specified. Pass one or more theme codes', $display);
        $this->assertStringNotContainsString('No themes selected.', $display);
        $this->assertStringNotContainsString('Interactive mode failed', $display);
    }

    public function testResolvesVendorWildcardToAllVendorThemes(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([
            new FakeThemeWithTitle('Vendor/one', 'One'),
            new FakeThemeWithTitle('Vendor/two', 'Two'),
            new FakeThemeWithTitle('Other/theme', 'Other'),
        ]);
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $builder = $this->createMock(BuilderInterface::class);
        $builder->method('getName')->willReturn('grunt');
        $builder->expects($this->exactly(2))->method('build')->willReturn(true);
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(
            ['themeCodes' => ['Vendor']],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertSame(Command::SUCCESS, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString("Resolved vendor 'Vendor' to 2 theme(s): Vendor/one, Vendor/two", $display);
        $this->assertStringContainsString('Successfully built 2 theme(s)', $display);
    }

    public function testWildcardWithoutMatchesWarnsAndExits(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([
            new FakeThemeWithTitle('Other/theme', 'Other'),
        ]);
        $builderPool = $this->createMock(BuilderPool::class);
        $builderPool->expects($this->never())->method('getBuilder');
        $command = $this->createCommand(builderPool: $builderPool);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/*']]);

        $this->assertSame(Command::SUCCESS, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString("No themes found for vendor/prefix 'Vendor/'", $display);
        $this->assertStringNotContainsString('Usage:', $display, 'Command must exit before listing themes');
    }

    private function createCommand(
        ?ThemePath $themePath = null,
        ?ThemeList $themeList = null,
        ?BuilderPool $builderPool = null,
        ?ThemeSuggester $themeSuggester = null,
        ?ThemeParentResolver $parentResolver = null,
        ?HyvaVersionDetector $hyvaVersionDetector = null,
    ): BuildCommand {
        return new BuildCommand(
            $themePath ?? $this->themePath,
            $themeList ?? $this->themeList,
            $builderPool ?? $this->builderPool,
            $themeSuggester ?? $this->themeSuggester,
            $parentResolver ?? $this->parentResolver,
            $hyvaVersionDetector ?? $this->hyvaVersionDetector,
        );
    }

    public function testJsonOutputReportsBuiltAndFailedThemes(): void
    {
        $this->themePath->method('getPath')->willReturnCallback(
            static fn(string $code): ?string => $code === 'Vendor/missing' ? null : '/p/' . $code,
        );
        $builder = $this->createNamedBuilder('tailwind');
        $builder->method('build')->willReturnCallback(static fn(string $code): bool => $code !== 'Vendor/broken');
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute([
            'themeCodes' => ['Vendor/ok', 'Vendor/broken', 'Vendor/missing'],
            '--format' => 'json',
        ]);

        $this->assertSame(Command::FAILURE, $exitCode);
        /** @var array<string, mixed> $json */
        $json = json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR);
        $this->assertFalse($json['success']);
        $this->assertGreaterThanOrEqual(0, $json['duration_seconds']);
        $this->assertLessThan(60, $json['duration_seconds']);
        $this->assertSame(
            [['theme' => 'Vendor/ok', 'builder' => 'tailwind', 'hyva_version' => null]],
            $json['built'],
        );
        $this->assertEqualsCanonicalizing(['Vendor/broken', 'Vendor/missing'], $json['failed']);
    }

    public function testJsonOutputIsEmptySuccessWhenWildcardMatchesNothing(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([]);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Missing/*'], '--format' => 'json']);

        $this->assertSame(Command::SUCCESS, $exitCode);
        $this->assertEquals(
            ['success' => true, 'duration_seconds' => 0.0, 'built' => [], 'failed' => []],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    public function testJsonOutputFailsWithoutThemeCodes(): void
    {
        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['--json' => true]);

        $this->assertSame(Command::FAILURE, $exitCode);
        $this->assertSame(
            ['error' => 'No themes specified. Pass one or more theme codes, e.g. Magento/luma.'],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    public function testJsonOutputReportsSuccessWhenAllThemesBuild(): void
    {
        $this->themePath->method('getPath')->willReturn('/p/theme');
        $builder = $this->createNamedBuilder('tailwind');
        $builder->method('build')->willReturn(true);
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/ok'], '--format' => 'json']);

        $this->assertSame(Command::SUCCESS, $exitCode);
        /** @var array<string, mixed> $json */
        $json = json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR);
        $this->assertTrue($json['success']);
        $this->assertSame([], $json['failed']);
    }

    public function testJsonOutputReportsFailureWhenOnlySomeRequestedThemesAreInvalid(): void
    {
        $this->themePath->method('getPath')->willReturnCallback(
            static fn(string $code): ?string => $code === 'Vendor/missing' ? null : '/p/' . $code,
        );
        $builder = $this->createNamedBuilder('tailwind');
        $builder->method('build')->willReturn(true);
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/ok', 'Vendor/missing'], '--format' => 'json']);

        $this->assertSame(Command::FAILURE, $exitCode);
        /** @var array<string, mixed> $json */
        $json = json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR);
        $this->assertFalse($json['success']);
        $this->assertSame(['Vendor/missing'], $json['failed']);
    }

    public function testJsonOutputReportsErrorWhenNoRequestedThemeIsValid(): void
    {
        $this->themePath->method('getPath')->willReturn(null);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/missing'], '--format' => 'json']);

        $this->assertSame(Command::FAILURE, $exitCode);
        $this->assertSame(
            ['error' => 'No valid themes found: Vendor/missing'],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    public function testDryRunReportsPlanWithoutBuilding(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $builder = $this->createMock(BuilderInterface::class);
        $builder->method('getName')->willReturn('tailwind');
        $builder->expects($this->never())->method('build');
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/theme'], '--dry-run' => true]);

        $this->assertSame(Command::SUCCESS, $exitCode);
        $display = (string) preg_replace('/\s+/', ' ', $tester->getDisplay());
        $this->assertStringContainsString('DRY RUN MODE: No themes will be built', $display);
        $this->assertStringContainsString('| Vendor/theme | tailwind | /path/to/theme |', $display);
        $this->assertStringContainsString('Dry run: 1 theme(s) would be built. Nothing was built.', $display);
        $this->assertStringNotContainsString('Successfully built', $display);
    }

    public function testDryRunWithParentsPlansParentsBeforeChild(): void
    {
        $this->parentResolver->method('getBuildableParents')->willReturn(['Vendor/base']);
        $this->themePath->method('getPath')->willReturnCallback(static fn(string $code): string => '/p/' . $code);
        $builder = $this->createMock(BuilderInterface::class);
        $builder->method('getName')->willReturn('tailwind');
        $builder->expects($this->never())->method('build');
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute([
            'themeCodes' => ['Vendor/child'],
            '--with-parents' => true,
            '--dry-run' => true,
            '--format' => 'json',
        ]);

        $this->assertSame(Command::SUCCESS, $exitCode);
        /** @var array{would_build: array<int, array{theme: string}>} $json */
        $json = json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame(['Vendor/base', 'Vendor/child'], array_column($json['would_build'], 'theme'));
    }

    public function testDryRunJsonOutputDescribesThePlan(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $builder = $this->createMock(BuilderInterface::class);
        $builder->method('getName')->willReturn('tailwind');
        $builder->expects($this->never())->method('build');
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/theme'], '--dry-run' => true, '--json' => true]);

        $this->assertSame(Command::SUCCESS, $exitCode);
        $this->assertSame(
            [
                'success' => true,
                'dry_run' => true,
                'would_build' => [['theme' => 'Vendor/theme', 'builder' => 'tailwind', 'path' => '/path/to/theme']],
                'failed' => [],
            ],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    public function testDryRunFailsWhenNoBuilderIsFound(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $this->builderPool->method('getBuilder')->willReturn(null);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/theme'], '--dry-run' => true, '--json' => true]);

        $this->assertSame(Command::FAILURE, $exitCode);
        $this->assertSame(
            ['success' => false, 'dry_run' => true, 'would_build' => [], 'failed' => ['Vendor/theme']],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    public function testDryRunJsonOutputIsEmptyPlanWhenWildcardMatchesNothing(): void
    {
        $this->themeList->method('getAllThemes')->willReturn([]);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Missing/*'], '--dry-run' => true, '--json' => true]);

        $this->assertSame(Command::SUCCESS, $exitCode);
        $this->assertSame(
            ['success' => true, 'dry_run' => true, 'would_build' => [], 'failed' => []],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    private function createNamedBuilder(string $name): BuilderInterface&Stub
    {
        $builder = $this->createStub(BuilderInterface::class);
        $builder->method('getName')->willReturn($name);

        return $builder;
    }

    public function testVerboseBuildFailureReportsExactError(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $builder = $this->createNamedBuilder('hyva');
        $builder->method('build')->willReturn(false);
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(
            ['themeCodes' => ['Vendor/theme']],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertSame(Command::FAILURE, $exitCode);
        $this->assertStringContainsString('Failed to build theme Vendor/theme.', $tester->getDisplay());
    }

    public function testReturnsFailureWhenOnlyOneOfSeveralThemesFails(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $builder = $this->createNamedBuilder('hyva');
        $builder->method('build')->willReturnOnConsecutiveCalls(true, false);
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $exitCode = $tester->execute(['themeCodes' => ['Vendor/good', 'Vendor/broken']]);

        $this->assertSame(Command::FAILURE, $exitCode);
        $display = (string) preg_replace('/\s+/', ' ', $tester->getDisplay());
        $this->assertStringContainsString('Building Vendor/good (1 of 2) ... done', $display);
        $this->assertStringContainsString('Building Vendor/broken (2 of 2) ... failed', $display);
    }

    public function testSummaryColorsBuilderNameInDecoratedOutput(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/theme');
        $builder = $this->createNamedBuilder('tailwind');
        $builder->method('build')->willReturn(true);
        $this->builderPool->method('getBuilder')->willReturn($builder);

        $tester = new CommandTester($this->command);
        $tester->execute(
            ['themeCodes' => ['Vendor/theme']],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE, 'decorated' => true],
        );

        $this->assertStringContainsString(
            "using \033[35mtailwind\033[39m builder",
            $tester->getDisplay(),
            'Builder name must be rendered in magenta in the summary',
        );
    }

    public function testSummaryShowsHyvaVersionOnlyForHyvaThemes(): void
    {
        $this->themePath->method('getPath')->willReturnMap([
            ['Magento/luma', '/path/to/luma'],
            ['Magento/blank', null],
            ['Vendor/hyva-shop', '/path/to/hyva-shop'],
        ]);
        $standardBuilder = $this->createNamedBuilder('MagentoStandard');
        $standardBuilder->method('build')->willReturn(true);
        $hyvaBuilder = $this->createNamedBuilder('HyvaThemes');
        $hyvaBuilder->method('build')->willReturn(true);
        $this->builderPool->method('getBuilder')->willReturnMap([
            ['/path/to/luma', $standardBuilder],
            ['/path/to/hyva-shop', $hyvaBuilder],
        ]);
        $this->parentResolver->method('getInheritanceChain')->willReturnMap([
            ['Magento/luma', [new ThemeAncestor('Magento/blank', 'vendor')]],
            ['Vendor/hyva-shop', []],
        ]);
        $hyvaVersionDetector = $this->createMock(HyvaVersionDetector::class);
        $hyvaVersionDetector->expects($this->once())->method('getVersion')->willReturn('1.5.5');
        $command = $this->createCommand(hyvaVersionDetector: $hyvaVersionDetector);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute(
            ['themeCodes' => ['Magento/luma', 'Vendor/hyva-shop']],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertSame(Command::SUCCESS, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString(
            'Magento/luma: Built successfully using MagentoStandard builder',
            $display,
        );
        $this->assertStringNotContainsString(
            'Magento/luma: Built successfully using MagentoStandard builder (Hyvä',
            $display,
        );
        $this->assertStringContainsString(
            'Vendor/hyva-shop: Built successfully using HyvaThemes builder (Hyvä 1.5.5)',
            $display,
        );
    }

    public function testSummaryShowsHyvaVersionForChildOfHyvaAncestor(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/child');
        $tailwindBuilder = $this->createNamedBuilder('TailwindCSS');
        $tailwindBuilder->method('build')->willReturn(true);
        $this->builderPool->method('getBuilder')->willReturn($tailwindBuilder);
        $this->parentResolver->method('getInheritanceChain')->willReturn([
            new ThemeAncestor('Vendor/base', null),
            new ThemeAncestor('Hyva/default', 'vendor'),
        ]);
        $this->hyvaVersionDetector->method('getVersion')->willReturn('1.4.2');

        $tester = new CommandTester($this->command);
        $tester->execute(
            ['themeCodes' => ['Vendor/child'], '--no-parents' => true],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertStringContainsString(
            'Vendor/child: Built successfully using TailwindCSS builder (Hyvä 1.4.2)',
            $tester->getDisplay(),
        );
    }

    public function testSummaryShowsHyvaVersionForChildOfCustomHyvaBuilderAncestor(): void
    {
        $this->themePath->method('getPath')->willReturnMap([
            ['Vendor/child', '/path/to/child'],
            ['Vendor/hyva-base', '/path/to/base'],
        ]);
        $tailwindBuilder = $this->createNamedBuilder('TailwindCSS');
        $tailwindBuilder->method('build')->willReturn(true);
        $hyvaBuilder = $this->createNamedBuilder('HyvaThemes');
        $this->builderPool->method('getBuilder')->willReturnMap([
            ['/path/to/child', $tailwindBuilder],
            ['/path/to/base', $hyvaBuilder],
        ]);
        $this->parentResolver->method('getInheritanceChain')->willReturn([
            new ThemeAncestor('Vendor/hyva-base', null),
        ]);
        $this->hyvaVersionDetector->method('getVersion')->willReturn('1.3.18');

        $tester = new CommandTester($this->command);
        $tester->execute(
            ['themeCodes' => ['Vendor/child'], '--no-parents' => true],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $this->assertStringContainsString(
            'Vendor/child: Built successfully using TailwindCSS builder (Hyvä 1.3.18)',
            $tester->getDisplay(),
        );
    }

    public function testSummaryOmitsHyvaVersionWhenUnknown(): void
    {
        $this->themePath->method('getPath')->willReturn('/path/to/hyva');
        $hyvaBuilder = $this->createNamedBuilder('HyvaThemes');
        $hyvaBuilder->method('build')->willReturn(true);
        $this->builderPool->method('getBuilder')->willReturn($hyvaBuilder);
        $this->hyvaVersionDetector->method('getVersion')->willReturn(null);

        $tester = new CommandTester($this->command);
        $tester->execute(
            ['themeCodes' => ['Vendor/hyva']],
            ['verbosity' => OutputInterface::VERBOSITY_VERBOSE],
        );

        $display = $tester->getDisplay();
        $this->assertStringContainsString(
            'Vendor/hyva: Built successfully using HyvaThemes builder',
            $display,
        );
        $this->assertStringNotContainsString('(Hyvä', $display);
    }
}
