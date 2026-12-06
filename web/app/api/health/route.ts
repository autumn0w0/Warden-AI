import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { fetchMlService } from '@/lib/mlClient';

export async function GET() {
  let databaseOk = false;
  let mlServiceOk = false;

  try {
    await prisma.$queryRaw`SELECT 1`;
    databaseOk = true;
  } catch (error) {
    console.warn('Database health check failed.', error);
  }

  try {
    const mlHealth = await fetchMlService<{ status?: string }>('/health', {}, 5000);
    mlServiceOk = mlHealth?.status === 'ok';
  } catch (error) {
    console.warn('ML service health check failed.', error);
  }

  const overallStatus = databaseOk && mlServiceOk ? 'ok' : 'degraded';

  return NextResponse.json({
    status: overallStatus,
    services: {
      database: { status: databaseOk ? 'ok' : 'unavailable' },
      mlService: { status: mlServiceOk ? 'ok' : 'unavailable' },
    },
  });
}
