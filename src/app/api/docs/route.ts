import { NextResponse } from 'next/server';
import { evaluateDocsAccess } from '@/features/docs/accessControl';
import { getAdminSessionFromRequest } from '@/features/docs/server/auth';
import { buildLiveSystemSnapshot } from '@/features/docs/server/liveSync';
import { getDocsStore } from '@/features/docs/server/store';

export async function GET(request: Request) {
  const session = getAdminSessionFromRequest(request);
  const store = await getDocsStore();
  const evaluation = evaluateDocsAccess(store.access, new Date());

  if (!evaluation.allowed && !session) {
    return NextResponse.json(
      {
        allowed: false,
        isAdminPreview: false,
        session: null,
        evaluation,
        restrictedTitle: store.access.restrictedTitle,
        restrictedMessage: store.access.restrictedMessage,
      },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  const wantDraft = Boolean(session && url.searchParams.get('mode') === 'draft');
  const live = buildLiveSystemSnapshot();

  return NextResponse.json({
    allowed: evaluation.allowed,
    isAdminPreview: !evaluation.allowed && Boolean(session),
    session,
    evaluation,
    access: session ? store.access : undefined,
    content: wantDraft ? store.draft : store.published,
    draft: session ? store.draft : undefined,
    versions: session ? store.versions : undefined,
    live,
  });
}
