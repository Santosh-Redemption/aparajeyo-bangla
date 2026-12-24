import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createSessionToken,
  DOCS_SESSION_COOKIE,
  getAdminSessionFromRequest,
  isDocsAuthConfigured,
  verifyAdminCredentials,
} from '@/features/docs/server/auth';

const loginSchema = z.object({
  passcode: z.string().min(1),
  username: z.string().max(80).optional(),
});

export async function GET(request: Request) {
  const session = getAdminSessionFromRequest(request);
  return NextResponse.json({ session });
}

export async function POST(request: Request) {
  if (!isDocsAuthConfigured()) {
    return NextResponse.json({ error: 'Admin sign-in is unavailable.' }, { status: 503 });
  }
  try {
    const json = await request.json();
    const parsed = loginSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Passcode is required.' }, { status: 400 });
    }

    const verified = verifyAdminCredentials(parsed.data.passcode, parsed.data.username);
    if (!verified) {
      return NextResponse.json({ error: 'Invalid admin credentials.' }, { status: 401 });
    }

    const { token, session } = createSessionToken(verified.username, verified.role);
    const res = NextResponse.json({ session });
    res.cookies.set(DOCS_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 12 * 60 * 60,
    });
    return res;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(DOCS_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}
