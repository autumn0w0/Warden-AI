import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';

const DEMO_USER_EMAIL = 'demo@wardenai.local';
const DEMO_USER_ID = 'demo-user';

export async function getDemoUser() {
  try {
    const user = await prisma.user.upsert({
      where: { email: DEMO_USER_EMAIL },
      create: { email: DEMO_USER_EMAIL, name: 'Warden AI Demo' },
      update: {},
      select: { id: true },
    });

    return { id: user.id };
  } catch (error) {
    console.warn('PostgreSQL unavailable; using the in-memory demo identity.', error);
    return { id: DEMO_USER_ID };
  }
}

export function getDemoAuditActor(user: { id: string }): string {
  return user.id === DEMO_USER_ID ? DEMO_USER_EMAIL : user.id;
}

export function notFoundResponse(resource: string) {
  return NextResponse.json(
    { error: { message: `${resource} not found` } },
    { status: 404 },
  );
}

export function demoSystemWhere(
  _demoUserId: string,
  id?: string,
): Prisma.AiSystemWhereInput {
  return id ? { id } : {};
}

export function demoAssessmentWhere(
  _demoUserId: string,
  id?: string,
  systemId?: string,
): Prisma.AssessmentWhereInput {
  return {
    ...(id ? { id } : {}),
    ...(systemId ? { aiSystemId: systemId } : {}),
  };
}

export function demoArtifactWhere(
  _demoUserId: string,
  id?: string,
  assessmentId?: string,
): Prisma.ArtifactWhereInput {
  return {
    ...(id ? { id } : {}),
    ...(assessmentId ? { assessmentId } : {}),
  };
}

export function isMemorySystemInDemoWorkspace(_demoUserId: string, systemId: string) {
  return dbStore.systems.has(systemId);
}

export function isMemoryAssessmentInDemoWorkspace(_demoUserId: string, assessmentId: string) {
  const assessment = dbStore.assessments.get(assessmentId);
  return assessment ? dbStore.systems.has(assessment.systemId) : false;
}

export function isMemoryArtifactInDemoWorkspace(
  demoUserId: string,
  artifactId: string,
  assessmentId?: string,
) {
  const artifact =
    dbStore.artifacts.get(artifactId) ??
    Array.from(dbStore.assessments.values())
      .flatMap((assessment) => assessment.artifacts ?? [])
      .find((item) => item.id === artifactId);

  return artifact &&
    (!assessmentId || artifact.assessmentId === assessmentId) &&
    isMemoryAssessmentInDemoWorkspace(demoUserId, artifact.assessmentId);
}

export async function demoSystemAccess(demoUserId: string, systemId: string) {
  try {
    const system = await prisma.aiSystem.findFirst({
      where: demoSystemWhere(demoUserId, systemId),
      select: { id: true },
    });
    return system ? null : notFoundResponse('System');
  } catch (error) {
    console.warn('PostgreSQL unavailable; checking the in-memory demo workspace.', error);
    return isMemorySystemInDemoWorkspace(demoUserId, systemId)
      ? null
      : notFoundResponse('System');
  }
}

export async function demoAssessmentAccess(demoUserId: string, assessmentId: string) {
  try {
    const assessment = await prisma.assessment.findFirst({
      where: demoAssessmentWhere(demoUserId, assessmentId),
      select: { id: true },
    });
    return assessment ? null : notFoundResponse('Assessment');
  } catch (error) {
    console.warn('PostgreSQL unavailable; checking the in-memory demo workspace.', error);
    return isMemoryAssessmentInDemoWorkspace(demoUserId, assessmentId)
      ? null
      : notFoundResponse('Assessment');
  }
}

export async function demoArtifactAccess(demoUserId: string, artifactId: string) {
  try {
    const artifact = await prisma.artifact.findFirst({
      where: demoArtifactWhere(demoUserId, artifactId),
      select: { id: true },
    });
    return artifact ? null : notFoundResponse('Artifact');
  } catch (error) {
    console.warn('PostgreSQL unavailable; checking the in-memory demo workspace.', error);
    return isMemoryArtifactInDemoWorkspace(demoUserId, artifactId)
      ? null
      : notFoundResponse('Artifact');
  }
}
