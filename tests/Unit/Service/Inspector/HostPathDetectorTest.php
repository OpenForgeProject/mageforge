<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Service\Inspector;

use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\Exception\FileSystemException;
use Magento\Framework\Filesystem\Driver\File;
use Magento\Framework\Phrase;
use OpenForgeProject\MageForge\Service\Inspector\HostPathDetector;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;

class HostPathDetectorTest extends TestCase
{
    /**
     * @var DirectoryList&Stub
     */
    private Stub $directoryList;

    /**
     * @var File&Stub
     */
    private Stub $fileDriver;

    protected function setUp(): void
    {
        $this->directoryList = $this->createStub(DirectoryList::class);
        $this->fileDriver = $this->createStub(File::class);
    }

    private function createDetector(
        ?DirectoryList $directoryList = null,
        ?File $fileDriver = null,
    ): HostPathDetector {
        return new HostPathDetector(
            $directoryList ?? $this->directoryList,
            $fileDriver ?? $this->fileDriver,
        );
    }

    public function testDetectsHostRootAndExternalBindMountsFromDdevComposeYaml(): void
    {
        $this->directoryList->method('getRoot')->willReturn('/var/www/html/magento');

        $yaml = <<<'YAML'
            services:
              web:
                labels:
                  com.ddev.approot: /Users/melle/projects/Github/mageforge
                volumes:
                  - type: bind
                    source: /Users/melle/projects/Github/mageforge
                    target: /var/www/html
                    consistency: cached
                  - type: bind
                    source: /Users/melle/projects/Github/mageforge/.ddev
                    target: /mnt/ddev_config
                  - type: bind
                    source: /Users/melle/projects/Github/mageforge
                    target: /var/www/html/magento/mageforge-source
                    read_only: true
                  - type: volume
                    target: /var/www/html/magento/mageforge-source/magento
            YAML;

        $fileDriver = $this->createMock(File::class);
        $fileDriver->expects($this->once())
            ->method('isExists')
            ->with(HostPathDetector::DEFAULT_DDEV_COMPOSE_PATH)
            ->willReturn(true);
        $fileDriver->method('isReadable')->willReturn(true);
        $fileDriver->method('fileGetContents')->willReturn($yaml);

        $result = $this->createDetector(fileDriver: $fileDriver)->detect();

        $this->assertSame('/Users/melle/projects/Github/mageforge/magento', $result['hostRoot']);
        $this->assertSame(
            '/var/www/html/magento/mageforge-source=/Users/melle/projects/Github/mageforge',
            $result['externalMappings'],
        );
    }

    public function testDetectsMutagenHostRootWithSubdirectoryAndIgnoresShadowAndOtherServiceVolumes(): void
    {
        $this->directoryList->method('getRoot')->willReturn('/var/www/html/magento');

        $yaml = <<<'YAML'
            services:
              web:
                labels:
                  com.ddev.approot: "/Users/dev/mutagen-shop"
                volumes:
                  - type: volume
                    target: /var/www/html/magento/mageforge-source/magento
                  - type: volume
                    source: project_mutagen
                    target: /var/www/html
                working_dir: /var/www/html/magento
              worker:
                volumes:
                  - type: bind
                    source: /Users/dev/unrelated-worker
                    target: /var/www/html
            networks:
              default: {}
            YAML;

        $this->fileDriver->method('isExists')->willReturn(true);
        $this->fileDriver->method('isReadable')->willReturn(true);
        $this->fileDriver->method('fileGetContents')->willReturn($yaml);

        $result = $this->createDetector()->detect();

        $this->assertSame('/Users/dev/mutagen-shop/magento', $result['hostRoot']);
        $this->assertSame('', $result['externalMappings']);
    }

    public function testExplicitEnvironmentHostRootOverridesDetectedMount(): void
    {
        $this->directoryList->method('getRoot')->willReturn('/var/www/html/magento');
        $this->fileDriver->method('isExists')->willReturn(false);

        $result = $this->createDetector()->detect(
            ddevComposePath: '/missing.yaml',
            envHostRoot: 'C:\\Users\\dev\\shop\\magento\\',
        );

        $this->assertSame('C:/Users/dev/shop/magento', $result['hostRoot']);
        $this->assertSame('', $result['externalMappings']);
    }

    public function testReturnsEmptyStringsWhenComposeFileIsMissingOrThrows(): void
    {
        $this->directoryList->method('getRoot')->willReturn('/var/www/html');

        $fileDriver = $this->createStub(File::class);
        $fileDriver->method('isExists')->willReturn(true);
        $fileDriver->method('isReadable')->willReturn(true);
        $fileDriver->method('fileGetContents')
            ->willThrowException(new FileSystemException(new Phrase('Unreadable')));

        $result = $this->createDetector(fileDriver: $fileDriver)->detect(
            ddevComposePath: '/mnt/ddev_config/.ddev-docker-compose-full.yaml',
            envHostRoot: '',
        );

        $this->assertSame(['hostRoot' => '', 'externalMappings' => ''], $result);
    }
}
