<?php

namespace Mapbender\Mapbender3DBundle\DependencyInjection\Compiler;

use Symfony\Component\DependencyInjection\Compiler\CompilerPassInterface;
use Symfony\Component\DependencyInjection\ContainerBuilder;

class RegisterManagerTemplateOverridePass implements CompilerPassInterface
{
    private const MANAGER_BUNDLE = 'MapbenderManagerBundle';
    private const THREE_D_BUNDLE = 'Mapbender3DBundle';
    private const MANAGER_NAMESPACE = 'MapbenderManager';
    private const MANAGER_BASE_NAMESPACE = 'MapbenderManagerBase';

    public function process(ContainerBuilder $container): void
    {
        if (!$container->hasDefinition('twig.loader.native_filesystem')) {
            return;
        }

        $bundleMetadata = $container->getParameter('kernel.bundles_metadata');
        $managerViews = $bundleMetadata[self::MANAGER_BUNDLE]['path'] . '/Resources/views';
        $overrideViews = $bundleMetadata[self::THREE_D_BUNDLE]['path'] . '/Resources/views/MapbenderManagerBundle';
        $twigLoader = $container->getDefinition('twig.loader.native_filesystem');

        $twigLoader->addMethodCall('addPath', [$managerViews, self::MANAGER_BASE_NAMESPACE]);
        $twigLoader->addMethodCall('prependPath', [$overrideViews, self::MANAGER_NAMESPACE]);
    }
}
