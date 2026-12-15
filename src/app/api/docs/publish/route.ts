import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminSessionFromRequest } from '@/features/docs/server/auth';
import {
  publishDocsDraft,
  restoreDocsVersion,
} from '@/features/docs/server/store';

const publishSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('publish'),
    note: z.string().max(300).default('Published documentation update'),
    version: z.string().max(40).optional(),
  }),
  z.object({
    action: z.literal('restore'),
    versionId: z.string().min(1),
  }),
]);

export async function POST(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  try {
    const json = await request.json();
    const parsed = publishSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed.', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    if (parsed.data.action === 'publish') {
      const store = await publishDocsDraft(
        parsed.data.note,
        parsed.data.version,
        session.username
      );
      return NextResponse.json({
        published: store.published,
        draft: store.draft,
        versions: store.versions,
      });
    }

    const restored = await restoreDocsVersion(parsed.data.versionId, session.username);
    if (!restored) {
      return NextResponse.json({ error: 'Version not found.' }, { status: 404 });
    }
    return NextResponse.json({
      draft: restored.draft,
      versions: restored.versions,
    });
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }
}
