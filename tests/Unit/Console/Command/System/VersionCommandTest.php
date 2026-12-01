<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Console\Command\System;

use GuzzleHttp\Client;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Psr7\Response;
use Magento\Framework\Console\Cli;
use Magento\Framework\Filesystem\Driver\File;
use OpenForgeProject\MageForge\Console\Command\System\VersionCommand;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

class VersionCommandTest extends TestCase
{
    /**
     * @var File&Stub
     */
    private $fileDriver;

    protected function setUp(): void
    {
        $this->fileDriver = $this->createStub(File::class);
    }

    public function testCommandNameAndAlias(): void
    {
        $command = $this->createCommand([]);

        $this->assertSame('mageforge:system:version', $command->getName());
        $this->assertSame(['system:version'], $command->getAliases());
    }

    public function testDisplaysModuleAndLatestVersion(): void
    {
        $this->fileDriver->method('fileGetContents')->willReturn('{"version": "1.2.3"}');
        $command = $this->createCommand([new Response(200, [], '{"tag_name": "v9.9.9"}')]);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $display = $tester->getDisplay();
        $this->assertStringContainsString('MageForge Version Information', $display);
        $this->assertStringContainsString('Module Version: 1.2.3', $display);
        $this->assertStringContainsString('Latest Version: v9.9.9', $display);
    }

    public function testDisplaysUnknownWhenComposerJsonHasNoVersion(): void
    {
        $this->fileDriver->method('fileGetContents')->willReturn('{"name": "openforgeproject/mageforge"}');
        $command = $this->createCommand([new Response(200, [], '{"tag_name": "v9.9.9"}')]);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $this->assertStringContainsString('Module Version: Unknown', $tester->getDisplay());
    }

    public function testDisplaysUnknownWhenComposerJsonCannotBeRead(): void
    {
        $this->fileDriver->method('fileGetContents')->willThrowException(new \RuntimeException('read error'));
        $command = $this->createCommand([new Response(200, [], '{"tag_name": "v9.9.9"}')]);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $this->assertStringContainsString('Module Version: Unknown', $tester->getDisplay());
    }

    public function testDisplaysUnknownLatestVersionWhenApiFails(): void
    {
        $this->fileDriver->method('fileGetContents')->willReturn('{"version": "1.2.3"}');
        $command = $this->createCommand([new Response(500, [], 'Server Error')]);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $this->assertStringContainsString('Latest Version: Unknown', $tester->getDisplay());
    }

    public function testDisplaysUnknownLatestVersionForInvalidApiResponse(): void
    {
        $this->fileDriver->method('fileGetContents')->willReturn('{"version": "1.2.3"}');
        $command = $this->createCommand([new Response(200, [], 'not json')]);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute([]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $this->assertStringContainsString('Latest Version: Unknown', $tester->getDisplay());
    }

    public function testJsonOutputReportsVersionsAndAvailableUpdate(): void
    {
        $this->fileDriver->method('fileGetContents')->willReturn('{"version": "1.2.3"}');
        $command = $this->createCommand([new Response(200, [], '{"tag_name": "v1.3.0"}')]);

        $tester = new CommandTester($command);
        $exitCode = $tester->execute(['--format' => 'json'], ['capture_stderr_separately' => true]);

        $this->assertSame(Cli::RETURN_SUCCESS, $exitCode);
        $this->assertStringNotContainsString('Version Information', $tester->getErrorOutput());
        $this->assertSame(
            ['module_version' => '1.2.3', 'latest_version' => 'v1.3.0', 'update_available' => true],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    public function testJsonOutputIgnoresVPrefixWhenComparingVersions(): void
    {
        $this->fileDriver->method('fileGetContents')->willReturn('{"version": "v1.3.0"}');
        $command = $this->createCommand([new Response(200, [], '{"tag_name": "v1.3.0"}')]);

        $tester = new CommandTester($command);
        $tester->execute(['--json' => true]);

        /** @var array<string, mixed> $json */
        $json = json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR);
        $this->assertFalse($json['update_available']);
    }

    public function testJsonOutputUsesNullForUnknownVersions(): void
    {
        $this->fileDriver->method('fileGetContents')->willReturn('{"version": "1.2.3"}');
        $command = $this->createCommand([new Response(500, [], 'Server Error')]);

        $tester = new CommandTester($command);
        $tester->execute(['--json' => true]);

        $this->assertSame(
            ['module_version' => '1.2.3', 'latest_version' => null, 'update_available' => null],
            json_decode($tester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    /**
     * Build the command with a Guzzle client that replays canned responses
     * instead of calling the GitHub API.
     *
     * @param array<int, Response> $responses
     */
    private function createCommand(array $responses): VersionCommand
    {
        $httpClient = new Client(['handler' => HandlerStack::create(new MockHandler($responses))]);

        return new VersionCommand($this->fileDriver, $httpClient);
    }
}
