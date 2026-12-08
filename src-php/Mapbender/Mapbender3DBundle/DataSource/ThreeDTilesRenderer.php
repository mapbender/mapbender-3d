<?php

namespace Mapbender\Mapbender3DBundle\DataSource;

use Mapbender\PrintBundle\Component\Export\Box;
use Mapbender\PrintBundle\Component\Export\ExportCanvas;
use Mapbender\PrintBundle\Component\Export\Resolution;
use Mapbender\PrintBundle\Component\LayerRenderer;

class ThreeDTilesRenderer extends LayerRenderer
{
    public function addLayer(ExportCanvas $canvas, array $layerDef, Box $extent, array $jobData): void
    {
        $image = $layerDef['image'] ?? null;
        if (!is_string($image) || !preg_match('/\Adata:image\/(?:jpeg|png);base64,/', $image, $matches)) {
            throw new \InvalidArgumentException('3D tiles print image must be a base64 JPEG or PNG data URI.');
        }

        $imageData = base64_decode(substr($image, strlen($matches[0])), true);
        if ($imageData === false || $imageData === '') {
            throw new \InvalidArgumentException('3D tiles print image contains invalid base64 data.');
        }

        $layerImage = @imagecreatefromstring($imageData);
        if ($layerImage === false) {
            throw new \InvalidArgumentException('3D tiles print image could not be decoded.');
        }

        try {
            if (!imagecopyresampled($canvas->resource, $layerImage,
                0, 0, 0, 0,
                $canvas->getWidth(), $canvas->getHeight(),
                imagesx($layerImage), imagesy($layerImage))) {
                throw new \RuntimeException('3D tiles print image could not be rendered.');
            }
        } finally {
            imagedestroy($layerImage);
        }
    }

    public function squashLayerDefinitions(array $layerDef, array $nextLayerDef, Resolution $resolution): array|false
    {
        return false;
    }
}
