import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getDemoUser } from '@/lib/demoWorkspace';
import {
  defaultUserSettings,
  userSettingsMemory,
  type UserSettingsValues,
} from '@/lib/user-settings';

const settingsSchema = z.object({
  maxRiskScore: z.number().int().min(0).max(100),
  disparateImpactThreshold: z.number().min(0.5).max(1),
  autoBlockDeployment: z.boolean(),
  requireAuditorSignoff: z.boolean(),
  emailAlerts: z.boolean(),
  artifactRetentionDays: z.number().int().min(1).max(3650),
}).strict();

function settingsValues(settings: UserSettingsValues): UserSettingsValues {
  return {
    maxRiskScore: settings.maxRiskScore,
    disparateImpactThreshold: settings.disparateImpactThreshold,
    autoBlockDeployment: settings.autoBlockDeployment,
    requireAuditorSignoff: settings.requireAuditorSignoff,
    emailAlerts: settings.emailAlerts,
    artifactRetentionDays: settings.artifactRetentionDays,
  };
}

export async function GET() {
  const user = await getDemoUser();

  try {
    const settings = await prisma.userSettings.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...defaultUserSettings },
      update: {},
    });
    const data = settingsValues(settings);
    userSettingsMemory.set(user.id, data);
    return NextResponse.json({ data });
  } catch (error) {
    console.warn('Unable to load user settings from PostgreSQL; checking this user’s local settings.', error);
    return NextResponse.json({
      data: settingsValues(userSettingsMemory.get(user.id) ?? defaultUserSettings),
    });
  }
}

export async function PUT(request: NextRequest) {
  const user = await getDemoUser();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: { message: 'Invalid settings payload.' } }, { status: 400 });
  }
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { message: 'Invalid settings.', details: parsed.error.flatten().fieldErrors } },
      { status: 400 },
    );
  }

  try {
    const settings = await prisma.userSettings.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...parsed.data },
      update: parsed.data,
    });
    const data = settingsValues(settings);
    userSettingsMemory.set(user.id, data);
    return NextResponse.json({ data });
  } catch (error) {
    console.error('Unable to save user settings.', error);
    return NextResponse.json(
      { error: { message: 'Unable to save settings. Please try again.' } },
      { status: 503 },
    );
  }
}
