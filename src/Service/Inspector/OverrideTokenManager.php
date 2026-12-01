<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Service\Inspector;

use Magento\Framework\Encryption\EncryptorInterface;
use Magento\Framework\Encryption\Helper\Security;
use SensitiveParameter;

/**
 * Generates and verifies HMAC tokens for Inspector frontend actions
 */
class OverrideTokenManager
{
    private const PAYLOAD_PURPOSE = 'mageforge:inspector:template-override:v1';

    /**
     * @param EncryptorInterface $encryptor
     */
    public function __construct(
        private readonly EncryptorInterface $encryptor,
    ) {
    }

    /**
     * Generate the installation-bound HMAC token for override requests
     *
     * @return string
     */
    public function generate(): string
    {
        return $this->encryptor->hash(self::PAYLOAD_PURPOSE);
    }

    /**
     * Verify a provided token in constant time
     *
     * @param string $token
     * @return bool
     */
    public function isValid(#[SensitiveParameter] string $token): bool
    {
        if ($token === '') {
            return false;
        }

        $expected = $this->generate();
        if ($expected === '') {
            return false;
        }

        return Security::compareStrings($expected, $token);
    }
}
