import type { DocsContentPayload, DocsLiveSnapshot } from '@/features/docs/types';

export function buildDocsMarkdownExport(
  content: DocsContentPayload,
  live: DocsLiveSnapshot | null
): string {
  const lines: string[] = [];
  lines.push(`# ${content.title}`);
  lines.push(`> ${content.subtitle}`);
  lines.push('');
  lines.push(`- **Version:** ${content.version}`);
  lines.push(`- **Last Updated:** ${content.updatedAt} (by ${content.updatedBy})`);
  if (live) {
    lines.push(
      `- **Live System Coverage:** ${live.districtsCovered} districts · ${live.divisionsCovered} divisions · ${live.activePriorityIssues} active priority issues`
    );
  }
  lines.push('');
  lines.push('---');
  lines.push('');

  const orderedSections = [...content.sections]
    .filter((s) => s.visible)
    .sort((a, b) => a.order - b.order);

  for (const sec of orderedSections) {
    lines.push(`## ${sec.code}. ${sec.title}`);
    if (sec.subtitle) {
      lines.push(`_${sec.subtitle}_`);
      lines.push('');
    }
    if (sec.content) {
      lines.push(sec.content);
      lines.push('');
    }
    if (sec.mermaidCode) {
      lines.push('```mermaid');
      lines.push(sec.mermaidCode);
      lines.push('```');
      lines.push('');
    }

    if (sec.kind === 'pitch_deck') {
      const slides = [...content.pitchSlides].sort((a, b) => a.order - b.order);
      for (const slide of slides) {
        lines.push(`### ${slide.title}`);
        lines.push(`**${slide.headline}**`);
        lines.push('');
        lines.push(slide.body);
        if (slide.metrics?.length) {
          lines.push('');
          lines.push(
            slide.metrics.map((m) => `- **${m.label}:** ${m.value}`).join('\n')
          );
        }
        lines.push('');
      }
    }

    if (sec.kind === 'team') {
      lines.push(`### ${content.team.teamName}`);
      lines.push(content.team.tagline);
      lines.push('');
      lines.push('| Full Name | Role | Email |');
      lines.push('| --- | --- | --- |');
      for (const m of [...content.team.members].sort((a, b) => a.order - b.order)) {
        lines.push(`| ${m.fullName} | ${m.role} | ${m.email} |`);
      }
      lines.push('');
    }

    if (sec.kind === 'feature_matrix' && live) {
      lines.push('| Feature | Status | Endpoint |');
      lines.push('| --- | --- | --- |');
      for (const f of live.features) {
        lines.push(`| ${f.name} | \`${f.status.toUpperCase()}\` | ${f.endpoint || '—'} |`);
      }
      lines.push('');
    }

    if (sec.kind === 'changelog') {
      for (const ch of content.changelog) {
        lines.push(`### ${ch.version} — ${ch.title} (${ch.date})`);
        for (const h of ch.highlights) {
          lines.push(`- ${h}`);
        }
        lines.push('');
      }
    }

    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}
