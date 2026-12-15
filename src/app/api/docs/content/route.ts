import { NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/features/docs/server/auth';
import { saveDocsDraft } from '@/features/docs/server/store';
import { docsContentUpdateSchema } from '@/features/docs/types';

export async function PUT(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  try {
    const json = await request.json();
    const parsed = docsContentUpdateSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed.', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const store = await saveDocsDraft(parsed.data, session.username);
    return NextResponse.json({ draft: store.draft });
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }
}
