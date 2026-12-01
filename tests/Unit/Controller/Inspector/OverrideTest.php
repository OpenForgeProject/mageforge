<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Controller\Inspector;

use InvalidArgumentException;
use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Framework\App\Request\Http as HttpRequest;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\App\State;
use Magento\Framework\Controller\Result\Json;
use Magento\Framework\Controller\Result\JsonFactory;
use OpenForgeProject\MageForge\Controller\Inspector\Override;
use OpenForgeProject\MageForge\Model\Config\Inspector as InspectorConfig;
use OpenForgeProject\MageForge\Model\TemplateOverrideResult;
use OpenForgeProject\MageForge\Service\DeveloperAccessChecker;
use OpenForgeProject\MageForge\Service\Inspector\OverrideTokenManager;
use OpenForgeProject\MageForge\Service\TemplateOverride\BrowserTemplateOverrider;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;
use RuntimeException;

class OverrideTest extends TestCase
{
    /**
     * @var HttpRequest&Stub
     */
    private Stub $request;

    /**
     * @var JsonFactory&Stub
     */
    private Stub $jsonFactory;

    /**
     * @var State&Stub
     */
    private Stub $state;

    /**
     * @var ScopeConfigInterface&Stub
     */
    private Stub $scopeConfig;

    /**
     * @var DeveloperAccessChecker&Stub
     */
    private Stub $developerAccessChecker;

    /**
     * @var OverrideTokenManager&Stub
     */
    private Stub $tokenManager;

    /**
     * @var BrowserTemplateOverrider&Stub
     */
    private Stub $templateOverrider;

    /**
     * @var array{statusCode: int|null, data: array<string, mixed>|null}
     */
    private array $capturedResponse;

    protected function setUp(): void
    {
        $this->request = $this->createStub(HttpRequest::class);
        $this->jsonFactory = $this->createStub(JsonFactory::class);
        $this->state = $this->createStub(State::class);
        $this->scopeConfig = $this->createStub(ScopeConfigInterface::class);
        $this->developerAccessChecker = $this->createStub(DeveloperAccessChecker::class);
        $this->tokenManager = $this->createStub(OverrideTokenManager::class);
        $this->templateOverrider = $this->createStub(BrowserTemplateOverrider::class);

        $this->capturedResponse = ['statusCode' => null, 'data' => null];
        $jsonResult = $this->createStub(Json::class);
        $jsonResult->method('setHttpResponseCode')
            ->willReturnCallback(function (int $code) use ($jsonResult): Json {
                $this->capturedResponse['statusCode'] = $code;
                return $jsonResult;
            });
        $jsonResult->method('setData')
            ->willReturnCallback(function (array $data) use ($jsonResult): Json {
                $this->capturedResponse['data'] = $data;
                return $jsonResult;
            });
        $this->jsonFactory->method('create')->willReturn($jsonResult);
    }

    private function createController(
        ?RequestInterface $request = null,
        ?State $state = null,
        ?ScopeConfigInterface $scopeConfig = null,
        ?DeveloperAccessChecker $developerAccessChecker = null,
        ?OverrideTokenManager $tokenManager = null,
        ?BrowserTemplateOverrider $templateOverrider = null,
    ): Override {
        return new Override(
            $request ?? $this->request,
            $this->jsonFactory,
            $state ?? $this->state,
            $scopeConfig ?? $this->scopeConfig,
            $developerAccessChecker ?? $this->developerAccessChecker,
            $tokenManager ?? $this->tokenManager,
            $templateOverrider ?? $this->templateOverrider,
        );
    }

    public function testCreateCsrfValidationExceptionWrapsForbiddenJsonResult(): void
    {
        $exception = $this->createController()->createCsrfValidationException($this->request);

        $this->assertNotNull($exception);
        $this->assertSame(403, $this->capturedResponse['statusCode']);
        $this->assertSame([
            'success' => false,
            'message' => 'Invalid or missing security token.',
        ], $this->capturedResponse['data']);
    }

    public function testValidateForCsrfReturnsTrueForAuthorizedHttpRequest(): void
    {
        $request = $this->createAuthorizedRequest();
        $tokenManager = $this->createMock(OverrideTokenManager::class);
        $tokenManager->expects($this->once())
            ->method('isValid')
            ->with('valid-token')
            ->willReturn(true);

        $controller = $this->createController(request: $request, tokenManager: $tokenManager);

        $this->assertTrue($controller->validateForCsrf($request));
    }

    public function testValidateForCsrfRejectsNonHttpRequest(): void
    {
        $nonHttp = $this->createStub(RequestInterface::class);

        $this->assertFalse($this->createController()->validateForCsrf($nonHttp));
    }

    public function testValidateForCsrfRejectsNonPostRequest(): void
    {
        $request = $this->createStub(HttpRequest::class);
        $request->method('isPost')->willReturn(false);
        $request->method('isXmlHttpRequest')->willReturn(true);
        $request->method('getHeader')->willReturn('valid-token');
        $this->tokenManager->method('isValid')->willReturn(true);

        $this->assertFalse($this->createController()->validateForCsrf($request));
    }

    public function testValidateForCsrfRejectsNonXhrRequest(): void
    {
        $request = $this->createStub(HttpRequest::class);
        $request->method('isPost')->willReturn(true);
        $request->method('isXmlHttpRequest')->willReturn(false);
        $request->method('getHeader')->willReturn('valid-token');
        $this->tokenManager->method('isValid')->willReturn(true);

        $this->assertFalse($this->createController()->validateForCsrf($request));
    }

    public function testValidateForCsrfRejectsMissingTokenHeader(): void
    {
        $request = $this->createStub(HttpRequest::class);
        $request->method('isPost')->willReturn(true);
        $request->method('isXmlHttpRequest')->willReturn(true);
        $request->method('getHeader')->willReturn(false);
        $this->tokenManager->method('isValid')->willReturn(true);

        $this->assertFalse($this->createController()->validateForCsrf($request));
    }

    public function testExecuteReturns403WhenNotInDeveloperMode(): void
    {
        $this->state->method('getMode')->willReturn(State::MODE_PRODUCTION);
        $this->scopeConfig->method('isSetFlag')->willReturn(true);
        $this->developerAccessChecker->method('isDevAllowed')->willReturn(true);

        $this->createController(request: $this->createAuthorizedRequest())->execute();

        $this->assertSame(403, $this->capturedResponse['statusCode']);
        $this->assertSame('MageForge Inspector is not available.', $this->capturedResponse['data']['message'] ?? null);
    }

    public function testExecuteReturns403WhenInspectorDisabledInConfig(): void
    {
        $this->state->method('getMode')->willReturn(State::MODE_DEVELOPER);
        $scopeConfig = $this->createMock(ScopeConfigInterface::class);
        $scopeConfig->expects($this->once())
            ->method('isSetFlag')
            ->with(InspectorConfig::XML_PATH_ENABLED, InspectorConfig::SCOPE_STORE)
            ->willReturn(false);
        $this->developerAccessChecker->method('isDevAllowed')->willReturn(true);

        $this->createController(request: $this->createAuthorizedRequest(), scopeConfig: $scopeConfig)->execute();

        $this->assertSame(403, $this->capturedResponse['statusCode']);
    }

    public function testExecuteReturns403WhenDeveloperIpNotAllowed(): void
    {
        $this->state->method('getMode')->willReturn(State::MODE_DEVELOPER);
        $this->scopeConfig->method('isSetFlag')->willReturn(true);
        $this->developerAccessChecker->method('isDevAllowed')->willReturn(false);

        $this->createController(request: $this->createAuthorizedRequest())->execute();

        $this->assertSame(403, $this->capturedResponse['statusCode']);
    }

    public function testExecuteReturns403WhenTokenIsInvalid(): void
    {
        $this->enableInspectorEnvironment();
        $request = $this->createAuthorizedRequest();
        $this->tokenManager->method('isValid')->willReturn(false);

        $this->createController(request: $request)->execute();

        $this->assertSame(403, $this->capturedResponse['statusCode']);
        $this->assertSame('Invalid or missing security token.', $this->capturedResponse['data']['message'] ?? null);
    }

    public function testExecuteOverridesTemplateFromJsonBodyAndReturns200(): void
    {
        $this->enableInspectorEnvironment();
        $this->tokenManager->method('isValid')->willReturn(true);

        $request = $this->createAuthorizedRequest(json_encode([
            'template' => 'vendor/magento/module-catalog/view/frontend/templates/product/view.phtml',
            'theme' => 'Vendor/theme',
        ], JSON_THROW_ON_ERROR));

        $overrider = $this->createMock(BrowserTemplateOverrider::class);
        $overrider->expects($this->once())
            ->method('override')
            ->with('vendor/magento/module-catalog/view/frontend/templates/product/view.phtml', 'Vendor/theme')
            ->willReturn(new TemplateOverrideResult(
                created: true,
                targetPath: 'app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml',
                sourcePath: 'vendor/magento/module-catalog/view/frontend/templates/product/view.phtml',
                themeCode: 'Vendor/theme',
                templateId: 'Magento_Catalog::product/view.phtml',
            ));

        $this->createController(request: $request, templateOverrider: $overrider)->execute();

        $this->assertSame(200, $this->capturedResponse['statusCode']);
        $this->assertSame([
            'success' => true,
            'created' => true,
            'targetPath' => 'app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml',
            'sourcePath' => 'vendor/magento/module-catalog/view/frontend/templates/product/view.phtml',
            'themeCode' => 'Vendor/theme',
            'templateId' => 'Magento_Catalog::product/view.phtml',
        ], $this->capturedResponse['data']);
    }

    public function testExecuteFallsBackToRequestParamsWhenBodyIsEmpty(): void
    {
        $this->enableInspectorEnvironment();
        $this->tokenManager->method('isValid')->willReturn(true);

        $request = $this->createAuthorizedRequest('');
        $request->method('getParam')->willReturnMap([
            ['template', null, 'Magento_Catalog::product/view.phtml'],
            ['theme', null, 'Vendor/theme'],
        ]);

        $overrider = $this->createMock(BrowserTemplateOverrider::class);
        $overrider->expects($this->once())
            ->method('override')
            ->with('Magento_Catalog::product/view.phtml', 'Vendor/theme')
            ->willReturn(new TemplateOverrideResult(
                created: false,
                targetPath: 'app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml',
                sourcePath: 'app/design/frontend/Vendor/theme/Magento_Catalog/templates/product/view.phtml',
                themeCode: 'Vendor/theme',
                templateId: 'Magento_Catalog::product/view.phtml',
            ));

        $this->createController(request: $request, templateOverrider: $overrider)->execute();

        $this->assertSame(200, $this->capturedResponse['statusCode']);
        $this->assertFalse($this->capturedResponse['data']['created'] ?? true);
    }

    public function testExecuteReturns400OnInvalidArgumentException(): void
    {
        $this->enableInspectorEnvironment();
        $this->tokenManager->method('isValid')->willReturn(true);
        $request = $this->createAuthorizedRequest('{"template":"","theme":"Vendor/theme"}');

        $this->templateOverrider->method('override')
            ->willThrowException(new InvalidArgumentException('Template path must not be empty.'));

        $this->createController(request: $request)->execute();

        $this->assertSame(400, $this->capturedResponse['statusCode']);
        $this->assertSame([
            'success' => false,
            'message' => 'Template path must not be empty.',
        ], $this->capturedResponse['data']);
    }

    public function testExecuteReturns500OnUnexpectedRuntimeFailure(): void
    {
        $this->enableInspectorEnvironment();
        $this->tokenManager->method('isValid')->willReturn(true);
        $request = $this->createAuthorizedRequest('{"template":"Magento_Catalog::a.phtml","theme":"Vendor/theme"}');

        $this->templateOverrider->method('override')
            ->willThrowException(new RuntimeException('Disk full.'));

        $this->createController(request: $request)->execute();

        $this->assertSame(500, $this->capturedResponse['statusCode']);
        $this->assertSame([
            'success' => false,
            'message' => 'Disk full.',
        ], $this->capturedResponse['data']);
    }

    private function enableInspectorEnvironment(): void
    {
        $this->state->method('getMode')->willReturn(State::MODE_DEVELOPER);
        $this->scopeConfig->method('isSetFlag')->willReturn(true);
        $this->developerAccessChecker->method('isDevAllowed')->willReturn(true);
    }

    /**
     * @return HttpRequest&Stub
     */
    private function createAuthorizedRequest(string $body = '{}'): Stub
    {
        $request = $this->createStub(HttpRequest::class);
        $request->method('isPost')->willReturn(true);
        $request->method('isXmlHttpRequest')->willReturn(true);
        $request->method('getHeader')->willReturn('  valid-token  ');
        $request->method('getContent')->willReturn($body);

        return $request;
    }
}
