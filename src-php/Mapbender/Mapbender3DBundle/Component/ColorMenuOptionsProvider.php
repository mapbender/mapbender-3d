<?php

namespace Mapbender\Mapbender3DBundle\Component;

use Mapbender\Component\LayerTreeMenuItemProvider;

class ColorMenuOptionsProvider implements LayerTreeMenuItemProvider
{
    public function getMenuItems(): array
    {
        return [
            'mapbender.3d.layertree.menu.color' => 'color',
        ];
    }

    public function getTwigTemplate(): string
    {
        return '@Mapbender3D/Element/layertree-menu-color.html.twig';
    }

    public function getJavascriptAsset(): ?string
    {
        return '@Mapbender3DBundle/Resources/public/js/layertree-menu-color.js';
    }

    public function getCssAssets(): array
    {
        return [
            '@MapbenderCoreBundle/Resources/public/sass/modules/_colorpicker.scss',
        ];
    }
}
