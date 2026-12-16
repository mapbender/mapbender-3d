<?php

namespace Mapbender\Mapbender3DBundle\Component;

use Mapbender\Component\Event\ElementConfigurationFormEvent;
use Mapbender\Mapbender3DBundle\Element\ThreeDView;
use Symfony\Component\Form\Extension\Core\Type\CheckboxType;

class ElementConfigurationFormListener
{
    public function onElementConfigurationForm(ElementConfigurationFormEvent $event): void
    {
        if (is_a($event->getElement()->getClass(), ThreeDView::class, true)) {
            return;
        }

        $configuration = $event->getForm()->get('configuration');
        if (!$configuration->has('anchor')) {
            return;
        }

        $configuration->add('foregroundIn3d', CheckboxType::class, [
            'required' => false,
            'label' => 'mapbender.3d.element.admin.foreground_in_3d',
            'attr' => ['data-inline-only' => true],
        ]);
    }
}
