import { NextRequest, NextResponse } from 'next/server';
import { applyRateLimit } from '@/lib/rateLimit';

export async function proxy(request: NextRequest) {
  const limited = await applyRateLimit(request);
  if (limited) {
    return limited;
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/api/:path*'],
};
