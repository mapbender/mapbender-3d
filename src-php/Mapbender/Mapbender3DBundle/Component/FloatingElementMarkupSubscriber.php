<?php

namespace Mapbender\Mapbender3DBundle\Component;

use Mapbender\Component\Event\FloatingElementMarkupEvent;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

class FloatingElementMarkupSubscriber implements EventSubscriberInterface
{
    public static function getSubscribedEvents(): array
    {
        return [
            FloatingElementMarkupEvent::EVTNAME_BEFORE_RENDER => 'onFloatingElementMarkup',
        ];
    }

    public function onFloatingElementMarkup(FloatingElementMarkupEvent $event): void
    {
        if (!($event->getElement()->getConfiguration()['foregroundIn3d'] ?? false)) {
            return;
        }

        $attributes = $event->getAttributes();
        $attributes['class'] = trim(($attributes['class'] ?? '') . ' foreground-in-3d');
        $event->setAttributes($attributes);
    }
}
