<?php

namespace Mapbender\Mapbender3DBundle\Component;

use Doctrine\ORM\EntityManagerInterface;
use Mapbender\Component\Event\SourceInstanceConfigEvent;
use Mapbender\CoreBundle\Entity\ReusableSourceInstanceAssignment;
use Mapbender\CoreBundle\Entity\SourceInstance;
use Mapbender\Mapbender3DBundle\Entity\ThreeDModeSourceSettings;
use Mapbender\Mapbender3DBundle\Entity\ThreeDTilesSource;
use Symfony\Contracts\Service\ResetInterface;

class SourceSettings implements ResetInterface
{
    /** @var array<string, ThreeDModeSourceSettings> */
    private array $settings = [];

    /** @var array<int, true> */
    private array $loadedApplications = [];

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly bool $defaultEnabled,
    ) {
    }

    public function isLayerIn3d(SourceInstance|ReusableSourceInstanceAssignment $assignment): bool
    {
        $defaultEnabled = $this->defaultEnabled || $assignment->getInstance()->getSource() instanceof ThreeDTilesSource;
        if ($assignment->getLayerset()?->getApplication()?->isYamlBased()) {
            $enabled = $assignment->getInstance()->getYamlConfiguration()['enabledIn3d'] ?? $defaultEnabled;
            if (!is_bool($enabled)) {
                throw new \InvalidArgumentException('YAML source option "enabledIn3d" must be a boolean');
            }
            return $enabled;
        }

        return $this->findSettings($assignment)?->getEnabledIn3d()
            ?? $defaultEnabled;
    }

    public function onSourceInstanceConfig(SourceInstanceConfigEvent $event): void
    {
        $configuration = $event->getConfiguration();
        $configuration['enabledIn3d'] = $this->isLayerIn3d($event->getAssignment());
        $event->setConfiguration($configuration);
    }

    public function setLayerIn3d(SourceInstance|ReusableSourceInstanceAssignment $assignment, bool $enabled): void
    {
        $settings = $this->findSettings($assignment) ?? new ThreeDModeSourceSettings();
        if ($assignment instanceof ReusableSourceInstanceAssignment) {
            $settings->setAssignment($assignment);
        } else {
            $settings->setInstance($assignment);
        }
        $settings->setEnabledIn3d($enabled);
        $this->em->persist($settings);
        $this->settings[$this->getAssignmentKey($assignment)] = $settings;
    }

    public function reset(): void
    {
        $this->settings = [];
        $this->loadedApplications = [];
    }

    private function findSettings(SourceInstance|ReusableSourceInstanceAssignment $assignment): ?ThreeDModeSourceSettings
    {
        $application = $assignment->getLayerset()?->getApplication();
        if ($application?->isYamlBased()) {
            return null;
        }
        if (!$application || $application->getId() === null) {
            throw new \LogicException('Source assignment must belong to a persisted application');
        }

        $applicationId = $application->getId();
        if (!isset($this->loadedApplications[$applicationId])) {
            // cache the whole application since both in Manager and ConfigController all assignments are retrieved at once,
            // so this is more efficient than loading one by one
            $rows = $this->em->getRepository(ThreeDModeSourceSettings::class)
                ->createQueryBuilder('settings')
                ->addSelect('IDENTITY(settings.instance) AS instanceId')
                ->addSelect('IDENTITY(settings.sharedInstance) AS assignmentId')
                ->leftJoin('settings.instance', 'sourceInstance')
                ->leftJoin('sourceInstance.layerset', 'instanceLayerset')
                ->leftJoin('settings.sharedInstance', 'sharedAssignment')
                ->leftJoin('sharedAssignment.layerset', 'assignmentLayerset')
                ->where('instanceLayerset.application = :application OR assignmentLayerset.application = :application')
                ->setParameter('application', $application)
                ->getQuery()
                ->getResult();

            foreach ($rows as $row) {
                $key = $row['assignmentId'] !== null
                    ? 'shared:' . $row['assignmentId']
                    : 'instance:' . $row['instanceId'];
                $this->settings[$key] = $row[0];
            }
            $this->loadedApplications[$applicationId] = true;
        }

        return $this->settings[$this->getAssignmentKey($assignment)] ?? null;
    }

    private function getAssignmentKey(SourceInstance|ReusableSourceInstanceAssignment $assignment): string
    {
        return ($assignment instanceof ReusableSourceInstanceAssignment ? 'shared:' : 'instance:') . $assignment->getId();
    }
}
