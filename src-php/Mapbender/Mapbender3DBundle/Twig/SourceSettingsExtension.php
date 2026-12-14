<?php

namespace Mapbender\Mapbender3DBundle\Twig;

use Mapbender\Mapbender3DBundle\Component\SourceSettings;
use Twig\Extension\AbstractExtension;
use Twig\TwigFunction;

class SourceSettingsExtension extends AbstractExtension
{
    public function __construct(private readonly SourceSettings $sourceSettings)
    {
    }

    public function getFunctions(): array
    {
        return [
            new TwigFunction('mb_3d_is_layer_in_3d', [$this->sourceSettings, 'isLayerIn3d']),
        ];
    }
}
