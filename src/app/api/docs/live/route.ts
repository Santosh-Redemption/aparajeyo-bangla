import { NextResponse } from 'next/server';
import { connection } from 'next/server';
import { buildLiveSystemSnapshot } from '@/features/docs/server/liveSync';

export async function GET() {
  await connection();
  const live = buildLiveSystemSnapshot();
  return NextResponse.json({ live });
}
