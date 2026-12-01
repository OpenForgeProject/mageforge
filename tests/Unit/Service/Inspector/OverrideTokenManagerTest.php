<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Service\Inspector;

use Magento\Framework\Encryption\EncryptorInterface;
use OpenForgeProject\MageForge\Service\Inspector\OverrideTokenManager;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;

class OverrideTokenManagerTest extends TestCase
{
    /**
     * @var EncryptorInterface&Stub
     */
    private Stub $encryptor;

    /**
     * @var OverrideTokenManager
     */
    private OverrideTokenManager $manager;

    protected function setUp(): void
    {
        $this->encryptor = $this->createStub(EncryptorInterface::class);
        $this->manager = $this->createManager();
    }

    private function createManager(?EncryptorInterface $encryptor = null): OverrideTokenManager
    {
        return new OverrideTokenManager($encryptor ?? $this->encryptor);
    }

    public function testGenerateHashesFixedPayloadViaEncryptor(): void
    {
        $encryptor = $this->createMock(EncryptorInterface::class);
        $encryptor->expects($this->once())
            ->method('hash')
            ->with('mageforge:inspector:template-override:v1')
            ->willReturn('signed-hmac-token');

        $this->assertSame('signed-hmac-token', $this->createManager(encryptor: $encryptor)->generate());
    }

    public function testIsValidReturnsTrueForMatchingToken(): void
    {
        $this->encryptor->method('hash')->willReturn('abc123signature');

        $this->assertTrue($this->manager->isValid('abc123signature'));
    }

    public function testIsValidReturnsFalseForEmptyToken(): void
    {
        $encryptor = $this->createMock(EncryptorInterface::class);
        $encryptor->expects($this->never())->method('hash');

        $this->assertFalse($this->createManager(encryptor: $encryptor)->isValid(''));
    }

    public function testIsValidReturnsFalseWhenEncryptorReturnsEmptyString(): void
    {
        $this->encryptor->method('hash')->willReturn('');

        $this->assertFalse($this->manager->isValid('any-token'));
    }

    public function testIsValidReturnsFalseForMismatchedToken(): void
    {
        $this->encryptor->method('hash')->willReturn('expected-signature');

        $this->assertFalse($this->manager->isValid('forged-signature'));
    }
}
