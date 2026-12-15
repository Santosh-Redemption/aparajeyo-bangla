import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDurationWindow,
  createDefaultAccessConfig,
  evaluateDocsAccess,
} from '@/features/docs/accessControl';
import { createDefaultDocsContent } from '@/features/docs/defaultData';
import {
  createSessionToken,
  verifyAdminCredentials,
  verifySessionToken,
} from '@/features/docs/server/auth';
import { buildLiveSystemSnapshot } from '@/features/docs/server/liveSync';
import { parseMermaidFlowchart } from '@/components/docs/MermaidDiagram';
import { buildDocsMarkdownExport } from '@/components/docs/exportMarkdown';

describe('docs access control & scheduling', () => {
  it('defaults to June 10 00:00 -> June 14 23:59 (+06:00) and evaluates window accurately', () => {
    const config = createDefaultAccessConfig(2026);

    const before = evaluateDocsAccess(config, new Date('2026-06-09T23:59:59+06:00'));
    assert.equal(before.allowed, false);
    assert.equal(before.reason, 'before_schedule');

    const inside = evaluateDocsAccess(config, new Date('2026-06-12T12:00:00+06:00'));
    assert.equal(inside.allowed, true);
    assert.equal(inside.reason, 'within_schedule');
    assert.equal(inside.isScheduledWindow, true);

    const after = evaluateDocsAccess(config, new Date('2026-06-15T00:00:01+06:00'));
    assert.equal(after.allowed, false);
    assert.equal(after.reason, 'after_schedule');
  });

  it('supports instant force_on, force_off, and master enabled toggle', () => {
    const base = createDefaultAccessConfig(2026);
    const outsideDate = new Date('2026-12-15T10:00:00+06:00');

    const forcedOn = evaluateDocsAccess({ ...base, visibilityMode: 'force_on' }, outsideDate);
    assert.equal(forcedOn.allowed, true);
    assert.equal(forcedOn.reason, 'force_on');

    const insideDate = new Date('2026-06-12T10:00:00+06:00');
    const forcedOff = evaluateDocsAccess({ ...base, visibilityMode: 'force_off' }, insideDate);
    assert.equal(forcedOff.allowed, false);
    assert.equal(forcedOff.reason, 'force_off');

    const disabled = evaluateDocsAccess({ ...base, enabled: false }, insideDate);
    assert.equal(disabled.allowed, false);
    assert.equal(disabled.reason, 'disabled');
  });

  it('computes duration-based publishing windows', () => {
    const start = new Date('2026-12-15T10:00:00.000Z');
    const win = computeDurationWindow(48, start);
    assert.equal(win.scheduleStart, '2026-12-15T10:00:00.000Z');
    assert.equal(win.scheduleEnd, '2026-12-17T10:00:00.000Z');
  });
});

describe('docs RBAC & signed session tokens', () => {
  it('verifies admin and super_admin credentials and rejects invalid ones', () => {
    const superAdmin = verifyAdminCredentials('aparajeyo-super-admin', 'Lead');
    assert.deepEqual(superAdmin, { username: 'Lead', role: 'super_admin' });

    const admin = verifyAdminCredentials('aparajeyo-admin', 'Editor');
    assert.deepEqual(admin, { username: 'Editor', role: 'admin' });

    assert.equal(verifyAdminCredentials('wrong-passcode'), null);
  });

  it('signs and verifies session tokens and rejects tampered tokens', () => {
    const { token, session } = createSessionToken('Meheraj', 'super_admin');
    assert.equal(session.role, 'super_admin');

    const verified = verifySessionToken(token);
    assert.equal(verified?.username, 'Meheraj');
    assert.equal(verified?.role, 'super_admin');

    assert.equal(verifySessionToken(`${token}tampered`), null);
    assert.equal(verifySessionToken('invalid.token'), null);
  });
});

describe('docs content, live sync, mermaid parser, and markdown export', () => {
  it('builds live system snapshot from repository state', () => {
    const live = buildLiveSystemSnapshot();
    assert.equal(live.districtsCovered, 64);
    assert.equal(live.divisionsCovered, 8);
    assert.ok(live.features.length >= 6);
    assert.ok(live.apis.length >= 4);
  });

  it('parses Mermaid flowchart syntax into nodes and edges', () => {
    const parsed = parseMermaidFlowchart(`
      flowchart LR
      A[Input] -->|"Parse"| B[Process]
      B --> C[Output]
    `);
    assert.equal(parsed.direction, 'LR');
    assert.deepEqual(
      parsed.nodes.map((n) => n.id),
      ['A', 'B', 'C']
    );
    assert.equal(parsed.edges.length, 2);
    assert.equal(parsed.edges[0].label, 'Parse');
  });

  it('exports complete Markdown including pitch deck, team, and mermaid blocks', () => {
    const content = createDefaultDocsContent();
    const live = buildLiveSystemSnapshot();
    const md = buildDocsMarkdownExport(content, live);
    assert.ok(md.includes('# Aparajeyo Bangla — Live System & Pitch Deck'));
    assert.ok(md.includes('```mermaid'));
    assert.ok(md.includes('Team Aparajeyo Bangla'));
    assert.ok(md.includes('01 · Problem'));
  });
});
