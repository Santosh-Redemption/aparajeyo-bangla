import type { Metadata } from 'next';
import DocsPortalClient from '@/components/docs/DocsPortalClient';

export const metadata: Metadata = {
  title: 'Aparajeyo Bangla — Live /docs & YC Pitch Deck',
  description:
    'Live technical documentation, YC-style pitch deck, system architecture, and real-time telemetry for Aparajeyo Bangla.',
};

export default function DocsPage() {
  return <DocsPortalClient />;
}
