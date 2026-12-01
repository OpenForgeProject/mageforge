<?php

declare(strict_types=1);

namespace OpenForgeProject\MageForge\Test\Unit\Model\TemplateEngine\Decorator;

use Magento\Framework\Escaper;
use Magento\Framework\Filesystem\Driver\File;
use Magento\Framework\Math\Random;
use Magento\Framework\View\Element\AbstractBlock;
use Magento\Framework\View\Element\BlockInterface;
use Magento\Framework\View\TemplateEngineInterface;
use OpenForgeProject\MageForge\Model\TemplateEngine\Decorator\InspectorHints;
use OpenForgeProject\MageForge\Service\Inspector\Cache\BlockCacheCollector;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\Stub;
use PHPUnit\Framework\TestCase;

class InspectorHintsTest extends TestCase
{
    /**
     * @var TemplateEngineInterface&Stub
     */
    private $subject;
    /**
     * @var Random&Stub
     */
    private $random;
    /**
     * @var BlockCacheCollector&Stub
     */
    private $cacheCollector;
    /**
     * @var File&Stub
     */
    private $fileDriver;
    /**
     * @var Escaper&Stub
     */
    private $escaper;

    protected function setUp(): void
    {
        $this->subject = $this->createStub(TemplateEngineInterface::class);
        $this->random = $this->createStub(Random::class);
        $this->cacheCollector = $this->createStub(BlockCacheCollector::class);
        $this->fileDriver = $this->createStub(File::class);
        $this->escaper = $this->createStub(Escaper::class);

        // Fix the resolved Magento root so relative-path assertions are deterministic.
        $this->fileDriver->method('getParentDirectory')->willReturn('/var/www/html');

        $this->cacheCollector->method('getCacheInfo')->willReturn([
            'cacheable' => true,
            'lifetime' => null,
            'cacheKey' => '',
            'cacheTags' => [],
            'pageCacheable' => true,
        ]);
        $this->cacheCollector->method('formatMetricsForJson')->willReturn([
            'performance' => ['renderTime' => '0.00', 'timestamp' => 0],
            'cache' => ['cacheable' => true, 'lifetime' => null, 'key' => '', 'tags' => [], 'pageCacheable' => true],
        ]);
        $this->escaper->method('escapeHtml')->willReturnCallback(
            static fn (string $value): string => htmlspecialchars($value, ENT_QUOTES),
        );
    }

    /**
     * @param string[] $excludedClassPrefixes
     * @param string[] $excludedTemplatePaths
     */
    private function createInspectorHints(
        array $excludedClassPrefixes = [],
        array $excludedTemplatePaths = [],
    ): InspectorHints {
        return new InspectorHints(
            $this->subject,
            true,
            $this->random,
            $this->cacheCollector,
            $this->fileDriver,
            $this->escaper,
            $excludedClassPrefixes,
            $excludedTemplatePaths,
        );
    }

    private function createBlock(): BlockInterface&Stub
    {
        return $this->createStub(BlockInterface::class);
    }

    /**
     * Extracts and JSON-decodes the metadata embedded in the
     * data-mageforge-block attribute of rendered inspector output.
     *
     * @return array<array-key, mixed>
     */
    private function decodeBlockMetadata(string $result): array
    {
        // Guarding on the preg_match return value narrows $matches to the
        // matched shape for every PHPStan version: capture group 1 is then
        // known to exist, so no null-coalesce fallback is needed (which newer
        // PHPStan/bleedingEdge flags as redundant via nullCoalesce.offset).
        if (preg_match('/data-mageforge-block="([^"]*)"/', $result, $matches) !== 1) {
            $this->fail('render output should contain a data-mageforge-block attribute');
        }

        $metadata = json_decode(html_entity_decode($matches[1], ENT_QUOTES), true);
        $this->assertIsArray($metadata);

        return $metadata;
    }

    public function testRenderReturnsSubjectResultWhenShowBlockHintsDisabled(): void
    {
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn('<div>Hello</div>');

        $inspector = new InspectorHints(
            $this->subject,
            false,
            $this->random,
            $this->cacheCollector,
            $this->fileDriver,
            $this->escaper,
        );

        $result = $inspector->render($block, 'template.phtml');

        $this->assertSame('<div>Hello</div>', $result);
    }

    public function testRenderSkipsInjectionForExcludedBlockClass(): void
    {
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn('<div>Hello</div>');

        $inspector = $this->createInspectorHints([get_class($block)]);
        $result = $inspector->render($block, 'template.phtml');

        $this->assertSame('<div>Hello</div>', $result);
    }

    public function testRenderSkipsInjectionForExcludedTemplatePath(): void
    {
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn('<div>Hello</div>');

        $inspector = $this->createInspectorHints([], ['magewire']);
        $result = $inspector->render($block, '/path/to/magewire/component.phtml');

        $this->assertSame('<div>Hello</div>', $result);
    }

    public function testRenderSkipsInjectionForEmptyContent(): void
    {
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn('   ');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, 'template.phtml');

        $this->assertSame('   ', $result);
    }

    public function testRenderSkipsInjectionWhenContentDoesNotStartWithHtmlTag(): void
    {
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn('https://example.com/some-url');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, 'template.phtml');

        $this->assertSame('https://example.com/some-url', $result);
    }

    public function testRenderInjectsInspectorAttributesIntoRootElement(): void
    {
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn('<div class="foo">Hello</div>');
        $this->random->method('getRandomString')->willReturn('abcdef1234567890');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/template.phtml');

        $this->assertStringStartsWith('<div data-mageforge-id="mageforge-abcdef1234567890"', $result);
        $this->assertStringContainsString('data-mageforge-block=', $result);
        $this->assertStringContainsString('Hello</div>', $result);
    }

    public function testRenderEmbedsMetadataAsEscapedJson(): void
    {
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn('<div>Hello</div>');
        $this->random->method('getRandomString')->willReturn('xyz');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/some/template.phtml');

        $metadata = $this->decodeBlockMetadata($result);

        $this->assertSame('mageforge-xyz', $metadata['id']);
        $this->assertSame('some/template.phtml', $metadata['template']);
        $this->assertArrayHasKey('block', $metadata);
        $this->assertArrayHasKey('module', $metadata);
        $this->assertArrayHasKey('performance', $metadata);
        $this->assertArrayHasKey('cache', $metadata);
    }

    public function testRenderExtractsModuleNameFromRealBlockClassName(): void
    {
        $block = new FakeVendorModuleBlock2();
        $this->subject->method('render')->willReturn('<div>Hello</div>');
        $this->random->method('getRandomString')->willReturn('xyz');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/template.phtml');

        $metadata = $this->decodeBlockMetadata($result);

        $this->assertSame('OpenForgeProject_MageForge', $metadata['module']);
    }

    public function testRenderDetectsParentBlockAndAlias(): void
    {
        $parentBlock = $this->createStub(AbstractBlock::class);
        $parentBlock->method('getNameInLayout')->willReturn('parent.block');

        $block = $this->createStub(AbstractBlock::class);
        $block->method('getParentBlock')->willReturn($parentBlock);
        $block->method('getNameInLayout')->willReturn('child.block');

        $this->subject->method('render')->willReturn('<div>Hello</div>');
        $this->random->method('getRandomString')->willReturn('xyz');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/template.phtml');

        $metadata = $this->decodeBlockMetadata($result);

        $this->assertSame('parent.block', $metadata['parent']);
        $this->assertSame('child.block', $metadata['alias']);
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function nonInspectableRootTagProvider(): array
    {
        return [
            'inline script with CSP nonce' => [
                '<script nonce="c21xZHRtOXlibjFnNGtsZXppcWlzMzl6eDBjdWhpdG4=">window.Alpine.plugin(dialog);</script>',
            ],
            'uppercase script tag' => [
                '<SCRIPT type="module" src="/static/js/app.js"></SCRIPT>',
            ],
            'inline style with CSP nonce' => [
                '<style nonce="abc123">.checkout-modal { display: block; }</style>',
            ],
            'stylesheet link' => [
                '<link rel="stylesheet" href="/static/css/styles.css" />',
            ],
            'meta element' => [
                '<meta name="robots" content="noindex" />',
            ],
            'alpine template fragment' => [
                '<template x-if="isVisible"><div>Content</div></template>',
            ],
        ];
    }

    #[DataProvider('nonInspectableRootTagProvider')]
    public function testRenderSkipsNonInspectableAndCspGovernedRootElements(string $markup): void
    {
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn($markup);

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/script.phtml');

        $this->assertSame($markup, $result);
    }

    public function testRenderSkipsDuplicateInjectionWhenRootElementAlreadyAnnotated(): void
    {
        $alreadyAnnotated = '<div data-mageforge-id="mageforge-inner123" '
            . 'data-mageforge-block="{&quot;id&quot;:&quot;mageforge-inner123&quot;}" class="card">Hello</div>';
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn($alreadyAnnotated);
        $this->random->method('getRandomString')->willReturn('outer456');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/container.phtml');

        $this->assertSame($alreadyAnnotated, $result);
    }

    public function testRenderStillAnnotatesOuterElementWhenOnlyChildIsAnnotated(): void
    {
        $nestedMarkup = '<section class="outer">'
            . '<div data-mageforge-id="mageforge-child" data-mageforge-block="{}">Inner</div>'
            . '</section>';
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn($nestedMarkup);
        $this->random->method('getRandomString')->willReturn('parent999');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/outer.phtml');

        $this->assertStringStartsWith('<section data-mageforge-id="mageforge-parent999"', $result);
        $this->assertStringContainsString('data-mageforge-id="mageforge-child"', $result);
    }

    public function testRenderHandlesGreaterThanInsideQuotedRootAttribute(): void
    {
        $markup = '<div x-show="items.length > 0" class="wrapper">Visible</div>';
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn($markup);
        $this->random->method('getRandomString')->willReturn('quote123');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/alpine.phtml');

        $this->assertStringStartsWith('<div data-mageforge-id="mageforge-quote123"', $result);
        $this->assertStringContainsString('x-show="items.length > 0" class="wrapper">Visible</div>', $result);
    }

    public function testRenderAnnotatesRootElementWhenMageforgeAttributeOnlyAppearsInsideQuotedValue(): void
    {
        $markup = '<div x-data="{ html: \'<span data-mageforge-id=example>Hi</span>\' }">Hi</div>';
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn($markup);
        $this->random->method('getRandomString')->willReturn('quoted789');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/quoted-attr.phtml');

        $this->assertStringStartsWith('<div data-mageforge-id="mageforge-quoted789"', $result);
        $this->assertStringContainsString(
            'x-data="{ html: \'<span data-mageforge-id=example>Hi</span>\' }">Hi</div>',
            $result,
        );
    }

    public function testRenderSkipsCaseInsensitiveExistingInspectorAttributes(): void
    {
        $alreadyAnnotated = '<div class="card" DATA-MAGEFORGE-BLOCK="{}">Hello</div>';
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn($alreadyAnnotated);

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/container.phtml');

        $this->assertSame($alreadyAnnotated, $result);
    }

    public function testRenderAnnotatesRootElementWhenUnquotedUrlContainsMageforgeAttributeName(): void
    {
        $markup = '<a href=/data-mageforge-id class=card>Link</a>';
        $block = $this->createBlock();
        $this->subject->method('render')->willReturn($markup);
        $this->random->method('getRandomString')->willReturn('unquotedurl');

        $inspector = $this->createInspectorHints();
        $result = $inspector->render($block, '/var/www/html/link.phtml');

        $this->assertStringStartsWith('<a data-mageforge-id="mageforge-unquotedurl"', $result);
        $this->assertStringContainsString('href=/data-mageforge-id class=card>Link</a>', $result);
    }
}
