import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { defaultUserSettings } from '@/lib/user-settings';
import { userSettingsMemory } from '@/lib/user-settings';
import { GET, PUT } from './route';

const mocks = vi.hoisted(() => ({
  settingsUpsert: vi.fn(),
}));

vi.mock('@/lib/demoWorkspace', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/demoWorkspace')>(),
  getDemoUser: async () => ({ id: 'user-a' }),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { userSettings: { upsert: mocks.settingsUpsert } },
}));

const userASettings = {
  userId: 'user-a',
  ...defaultUserSettings,
  maxRiskScore: 42,
  apiKey: 'must-not-be-returned',
};
function put(body: unknown) {
  return new NextRequest('http://localhost/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('/api/settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userSettingsMemory.delete('user-a');
  });

  it('initializes the shared demo user with defaults', async () => {
    mocks.settingsUpsert.mockResolvedValue({ userId: 'user-a', ...defaultUserSettings });

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.settingsUpsert).toHaveBeenCalledWith({
      where: { userId: 'user-a' },
      create: { userId: 'user-a', ...defaultUserSettings },
      update: {},
    });
    expect(body.data).toEqual(defaultUserSettings);
  });

  it('uses shared demo settings when PostgreSQL is unavailable', async () => {
    const sharedSettings = { ...defaultUserSettings, maxRiskScore: 31 };
    userSettingsMemory.set('user-a', sharedSettings);
    mocks.settingsUpsert.mockRejectedValue(new Error('database unavailable'));

    const response = await GET();

    expect((await response.json()).data.maxRiskScore).toBe(31);
    userSettingsMemory.delete('user-a');
  });

  it('updates shared demo settings and never returns stored secrets', async () => {
    const updated = { ...userASettings, ...defaultUserSettings, userId: 'user-a', maxRiskScore: 35 };
    mocks.settingsUpsert.mockResolvedValue(updated);

    const response = await PUT(put({ ...defaultUserSettings, maxRiskScore: 35 }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.settingsUpsert).toHaveBeenCalledWith({
      where: { userId: 'user-a' },
      create: { userId: 'user-a', ...defaultUserSettings, maxRiskScore: 35 },
      update: { ...defaultUserSettings, maxRiskScore: 35 },
    });
    expect(JSON.stringify(body)).not.toContain('must-not-be-returned');
    expect(body.data.maxRiskScore).toBe(35);
  });

  it('rejects client-supplied identity rather than allowing settings substitution', async () => {
    const response = await PUT(put({ ...defaultUserSettings, userId: 'user-b' }));

    expect(response.status).toBe(400);
    expect(mocks.settingsUpsert).not.toHaveBeenCalled();
  });

  it('returns an explicit error when a settings update cannot be persisted', async () => {
    mocks.settingsUpsert.mockRejectedValue(new Error('database unavailable'));

    const response = await PUT(put(defaultUserSettings));

    expect(response.status).toBe(503);
  });
});
