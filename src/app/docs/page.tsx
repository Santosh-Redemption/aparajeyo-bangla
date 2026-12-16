import type { Metadata } from 'next';
import DocsPortalClient from '@/components/docs/DocsPortalClient';

export const metadata: Metadata = {
  title: 'Aparajeyo Bangla — Live /docs & YC Pitch Deck',
  description:
    'Live technical documentation, YC-style pitch deck, system architecture, and real-time telemetry for Aparajeyo Bangla.',
  robots: { index: false, follow: false },
};

export default function DocsPage() {
  // The root is lang="bn"; this page is English, so keep its language and Latin-first font.
  return (
    <div lang="en" className="contents font-sans leading-normal">
      <DocsPortalClient />
    </div>
  );
}
