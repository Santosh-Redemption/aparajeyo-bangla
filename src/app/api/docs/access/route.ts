import { NextResponse } from 'next/server';
import {
  evaluateDocsAccess,
  getDefaultJuneWindow,
} from '@/features/docs/accessControl';
import { getAdminSessionFromRequest } from '@/features/docs/server/auth';
import { updateDocsAccess } from '@/features/docs/server/store';
import { docsAccessUpdateSchema } from '@/features/docs/types';

export async function PATCH(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  try {
    const json = await request.json();
    if (json && json.resetDefaultJune === true) {
      const june = getDefaultJuneWindow(2026);
      const store = await updateDocsAccess(
        {
          enabled: true,
          visibilityMode: 'scheduled',
          scheduleStart: june.scheduleStart,
          scheduleEnd: june.scheduleEnd,
          durationHours: null,
        },
        session.username
      );
      return NextResponse.json({
        access: store.access,
        evaluation: evaluateDocsAccess(store.access, new Date()),
      });
    }

    const parsed = docsAccessUpdateSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed.', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const store = await updateDocsAccess(parsed.data, session.username);
    return NextResponse.json({
      access: store.access,
      evaluation: evaluateDocsAccess(store.access, new Date()),
    });
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }
}
