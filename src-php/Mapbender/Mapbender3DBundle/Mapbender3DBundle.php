<?php

namespace Mapbender\Mapbender3DBundle;

use Mapbender\Mapbender3DBundle\DependencyInjection\Compiler\RegisterManagerTemplateOverridePass;
use Symfony\Component\Config\FileLocator;
use Symfony\Component\DependencyInjection\ContainerBuilder;
use Symfony\Component\DependencyInjection\Loader\XmlFileLoader;
use Symfony\Component\HttpKernel\Bundle\Bundle;

class Mapbender3DBundle extends Bundle
{
    public function build(ContainerBuilder $container): void
    {
        $configLocator = new FileLocator(__DIR__ . '/Resources/config');
        $loader = new XmlFileLoader($container, $configLocator);
        $loader->load('elements.xml');
        $loader->load('services.xml');

        $container->addCompilerPass(new RegisterManagerTemplateOverridePass());
    }
}
