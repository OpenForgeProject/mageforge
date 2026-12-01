<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Controller\Inspector;

use InvalidArgumentException;
use Magento\Framework\App\Action\HttpPostActionInterface;
use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Framework\App\CsrfAwareActionInterface;
use Magento\Framework\App\Request\Http as HttpRequest;
use Magento\Framework\App\Request\InvalidRequestException;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\App\State;
use Magento\Framework\Controller\Result\Json;
use Magento\Framework\Controller\Result\JsonFactory;
use OpenForgeProject\MageForge\Model\Config\Inspector as InspectorConfig;
use OpenForgeProject\MageForge\Service\DeveloperAccessChecker;
use OpenForgeProject\MageForge\Service\Inspector\OverrideTokenManager;
use OpenForgeProject\MageForge\Service\TemplateOverride\BrowserTemplateOverrider;
use Throwable;

/**
 * Developer-only AJAX endpoint for 1-click template overrides from the frontend Inspector
 */
class Override implements HttpPostActionInterface, CsrfAwareActionInterface
{
    public const SIGNATURE_HEADER = 'X-MageForge-Token';

    /**
     * @param RequestInterface $request
     * @param JsonFactory $jsonFactory
     * @param State $state
     * @param ScopeConfigInterface $scopeConfig
     * @param DeveloperAccessChecker $developerAccessChecker
     * @param OverrideTokenManager $tokenManager
     * @param BrowserTemplateOverrider $templateOverrider
     */
    public function __construct(
        private readonly RequestInterface $request,
        private readonly JsonFactory $jsonFactory,
        private readonly State $state,
        private readonly ScopeConfigInterface $scopeConfig,
        private readonly DeveloperAccessChecker $developerAccessChecker,
        private readonly OverrideTokenManager $tokenManager,
        private readonly BrowserTemplateOverrider $templateOverrider,
    ) {
    }

    /**
     * Create a JSON 403 error response when CSRF/token validation fails
     *
     * @param RequestInterface $request
     * @return InvalidRequestException|null
     * @SuppressWarnings("PHPMD.UnusedFormalParameter")
     */
    public function createCsrfValidationException(RequestInterface $request): ?InvalidRequestException
    {
        return new InvalidRequestException($this->createJsonResponse(403, [
            'success' => false,
            'message' => 'Invalid or missing security token.',
        ]));
    }

    /**
     * Require POST, XHR header, and a valid installation HMAC token
     *
     * @param RequestInterface $request
     * @return bool|null
     */
    public function validateForCsrf(RequestInterface $request): ?bool
    {
        return $this->isAuthorizedRequest($request);
    }

    /**
     * Execute the 1-click template override action
     *
     * @return Json
     */
    public function execute(): Json
    {
        if (!$this->isInspectorAvailable()) {
            return $this->createJsonResponse(403, [
                'success' => false,
                'message' => 'MageForge Inspector is not available.',
            ]);
        }

        if (!$this->isAuthorizedRequest($this->request)) {
            return $this->createJsonResponse(403, [
                'success' => false,
                'message' => 'Invalid or missing security token.',
            ]);
        }

        [$template, $theme] = $this->extractPayload();

        try {
            $result = $this->templateOverrider->override($template, $theme);

            return $this->createJsonResponse(200, [
                'success' => true,
                'created' => $result->created,
                'targetPath' => $result->targetPath,
                'sourcePath' => $result->sourcePath,
                'themeCode' => $result->themeCode,
                'templateId' => $result->templateId,
            ]);
        } catch (InvalidArgumentException $e) {
            return $this->createJsonResponse(400, [
                'success' => false,
                'message' => $e->getMessage(),
            ]);
        } catch (Throwable $e) {
            return $this->createJsonResponse(500, [
                'success' => false,
                'message' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Check developer mode, Inspector config flag, and allowed IP
     *
     * @return bool
     */
    private function isInspectorAvailable(): bool
    {
        if ($this->state->getMode() !== State::MODE_DEVELOPER) {
            return false;
        }

        if (!$this->scopeConfig->isSetFlag(InspectorConfig::XML_PATH_ENABLED, InspectorConfig::SCOPE_STORE)) {
            return false;
        }

        return $this->developerAccessChecker->isDevAllowed();
    }

    /**
     * Verify HTTP method, AJAX header, and HMAC token header
     *
     * @param RequestInterface $request
     * @return bool
     */
    private function isAuthorizedRequest(RequestInterface $request): bool
    {
        if (!$request instanceof HttpRequest || !$request->isPost() || !$request->isXmlHttpRequest()) {
            return false;
        }

        $token = $request->getHeader(self::SIGNATURE_HEADER);
        if (!is_string($token)) {
            return false;
        }

        return $this->tokenManager->isValid(trim($token));
    }

    /**
     * Extract template and theme fields from JSON body or request params
     *
     * @return array{0: string, 1: string}
     */
    private function extractPayload(): array
    {
        if ($this->request instanceof HttpRequest) {
            $rawContent = $this->request->getContent();
            if ($rawContent !== '') {
                $decoded = json_decode($rawContent, true);
                if (is_array($decoded)) {
                    $template = isset($decoded['template']) && is_string($decoded['template'])
                        ? $decoded['template']
                        : '';
                    $theme = isset($decoded['theme']) && is_string($decoded['theme']) ? $decoded['theme'] : '';

                    return [$template, $theme];
                }
            }
        }

        $templateParam = $this->request->getParam('template');
        $themeParam = $this->request->getParam('theme');

        return [
            is_string($templateParam) ? $templateParam : '',
            is_string($themeParam) ? $themeParam : '',
        ];
    }

    /**
     * Build a JSON result with status code and payload
     *
     * @param int $statusCode
     * @param array $payload
     * @phpstan-param array<string, bool|string> $payload
     * @return Json
     */
    private function createJsonResponse(int $statusCode, array $payload): Json
    {
        $result = $this->jsonFactory->create();
        $result->setHttpResponseCode($statusCode);
        $result->setData($payload);

        return $result;
    }
}
