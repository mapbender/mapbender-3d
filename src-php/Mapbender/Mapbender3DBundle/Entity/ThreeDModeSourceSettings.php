<?php

namespace Mapbender\Mapbender3DBundle\Entity;


use Doctrine\ORM\Mapping as ORM;
use Mapbender\CoreBundle\Entity\ReusableSourceInstanceAssignment;
use Mapbender\CoreBundle\Entity\SourceInstance;

#[ORM\Entity]
#[ORM\Table(name: 'mb_3d_source_settings')]
class ThreeDModeSourceSettings
{

    #[ORM\Id]
    #[ORM\Column(type: 'integer')]
    #[ORM\GeneratedValue(strategy: 'AUTO')]
    protected $id;

    #[ORM\ManyToOne(targetEntity: ReusableSourceInstanceAssignment::class, cascade: ['refresh'])]
    #[ORM\JoinColumn(name: 'shared_instance', referencedColumnName: 'id', nullable: true, onDelete: 'CASCADE')]
    protected $sharedInstance;

    #[ORM\ManyToOne(targetEntity: SourceInstance::class, cascade: ['refresh'])]
    #[ORM\JoinColumn(name: 'instance', referencedColumnName: 'id', nullable: true, onDelete: 'CASCADE')]
    protected $instance;

    #[ORM\Column(name: 'enabled_3d', type: 'boolean', nullable: true)]
    protected ?bool $enabledIn3d = true;

    public function setAssignment(ReusableSourceInstanceAssignment $assignment): void
    {
        $this->sharedInstance = $assignment;
        $this->instance = null;
    }

    public function setInstance(SourceInstance $instance): void
    {
        $this->instance = $instance;
        $this->sharedInstance = null;
    }

    public function getEnabledIn3d(): ?bool
    {
        return $this->enabledIn3d;
    }

    public function setEnabledIn3d(bool $enabledIn3d): void
    {
        $this->enabledIn3d = $enabledIn3d;
    }
}
