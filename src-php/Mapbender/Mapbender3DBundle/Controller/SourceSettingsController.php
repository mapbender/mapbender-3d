<?php

namespace Mapbender\Mapbender3DBundle\Controller;

use Doctrine\ORM\EntityManagerInterface;
use FOM\ManagerBundle\Configuration\Route as ManagerRoute;
use FOM\UserBundle\Security\Permission\ResourceDomainApplication;
use Mapbender\CoreBundle\Entity\ReusableSourceInstanceAssignment;
use Mapbender\CoreBundle\Entity\SourceInstance;
use Mapbender\ManagerBundle\Controller\ApplicationControllerBase;
use Mapbender\Mapbender3DBundle\Component\SourceSettings;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

class SourceSettingsController extends ApplicationControllerBase
{
    public function __construct(
        EntityManagerInterface $em,
        private readonly SourceSettings $sourceSettings,
    ) {
        parent::__construct($em);
    }

    #[ManagerRoute(
        '/3d/source/{assignmentType}/{assignmentId}/toggle',
        name: 'mapbender_3d_source_toggle',
        requirements: ['assignmentType' => 'instance|shared', 'assignmentId' => '\d+'],
        methods: ['POST'],
    )]
    public function toggle(Request $request, string $assignmentType, string $assignmentId): Response
    {
        $assignmentClass = $assignmentType === 'shared'
            ? ReusableSourceInstanceAssignment::class
            : SourceInstance::class;
        $assignment = $this->em->getRepository($assignmentClass)->find($assignmentId);
        if (!$assignment || !$assignment->getLayerset()) {
            throw $this->createNotFoundException('No such source assignment');
        }

        $application = $assignment->getLayerset()->getApplication();
        $this->denyAccessUnlessGranted(ResourceDomainApplication::ACTION_EDIT, $application);

        if (!$this->isCsrfTokenValid('layerset', $request->request->get('token'))) {
            throw new BadRequestHttpException();
        }

        $this->sourceSettings->setLayerIn3d($assignment, $request->request->getBoolean('enabled'));
        $application->setUpdated(new \DateTime('now'));
        $this->em->persist($application);
        $this->em->flush();

        return new Response('', Response::HTTP_NO_CONTENT);
    }
}
