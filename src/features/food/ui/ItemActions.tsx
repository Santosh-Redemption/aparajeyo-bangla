"use client";
// The buttons of a post or a reply. They show only what the API would accept from this reader.
import { useState } from "react";
import { COMMUNITY_REPORT_REASONS } from "../contract/enums";
import type { CommunityPost, CommunityReply, CommunityReportReason, CommunityVoteResponse } from "../types";
import type { CommunityAccess } from "./access";
import { FailureText } from "./failure";
import { formatCount, STRINGS } from "./i18n";
import { FIELD, MUTED, pill, QUIET, SECONDARY } from "./styles";
import { useAction } from "./useAction";
import { useIsBefore } from "./useIsBefore";

interface ItemActionsProps {
  access: CommunityAccess;
  kind: "post" | "reply";
  item: CommunityPost | CommunityReply;
  onVoted: (vote: CommunityVoteResponse) => void;
  onEdit: () => void;
  onDeleted: () => void;
  /** Marks an own question or request as resolved, or reopens it. */
  onResolve?: (isResolved: boolean) => Promise<void>;
}

export function ItemActions({ access, kind, item, onVoted, onEdit, onDeleted, onResolve }: ItemActionsProps) {
  const { client, canWrite, isAuthor, language } = access;
  const t = STRINGS[language];
  const { isBusy, failure, run } = useAction(access);
  const [panel, setPanel] = useState<"none" | "report" | "reported" | "delete">("none");

  const isEditable = useIsBefore(item.editable_until);

  if (item.state === "deleted") return null;
  // Deleting always works, also while nobody can write.
  const canDelete = item.is_mine && isAuthor;
  const canChange = canWrite && item.is_mine && item.state !== "removed";
  const canJudge = canWrite && !item.is_mine && item.state === "published";
  const votes = formatCount(item.vote_count, language);

  const vote = () => run(async () => onVoted(await client.setVote(kind, item.id, !item.has_voted)));
  const report = (reason: CommunityReportReason) => run(async () => {
    await client.report(kind, item.id, { reason });
    setPanel("reported");
  });

  const erase = () => run(async () => {
    await (kind === "post" ? client.deletePost(item.id) : client.deleteReply(item.id));
    onDeleted();
  });
  const isResolved = "is_resolved" in item && item.is_resolved;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        {canJudge ? (
          <button
            type="button" aria-pressed={item.has_voted} aria-label={t.upvote(votes)} disabled={isBusy} className={pill(item.has_voted)} onClick={vote}
          >
            <span aria-hidden="true">▲</span><span className="tabular-nums">{votes}</span>
          </button>
        ) : <span className={`${MUTED} pr-2 tabular-nums`}>{t.votes(votes)}</span>}
        {canJudge && panel === "none" && <button type="button" className={QUIET} onClick={() => setPanel("report")}>{t.report}</button>}
        {canChange && isEditable && <button type="button" className={QUIET} onClick={onEdit}>{t.edit}</button>}
        {canChange && onResolve && (
          <button type="button" disabled={isBusy} className={QUIET} onClick={() => run(() => onResolve(!isResolved))}>
            {isResolved ? t.reopen : t.resolve}
          </button>
        )}
        {canDelete && panel !== "delete" && <button type="button" className={QUIET} onClick={() => setPanel("delete")}>{t.delete}</button>}
      </div>
      {panel === "report" && <ReportForm access={access} isBusy={isBusy} onSend={report} onCancel={() => setPanel("none")} />}
      {panel === "reported" && <p role="status" className={MUTED}>{t.reported}</p>}
      {panel === "delete" && (
        <div role="group" aria-label={t.delete} className="space-y-2 rounded-xl border border-rose-500/30 bg-rose-500/8 p-3">
          <p className="text-sm text-[var(--hud-text)]">{t.deleteWarning}</p>
          <p className={MUTED}>{t.deleteControlNotice}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={isBusy} className={`${SECONDARY} text-rose-600 dark:text-rose-400`} onClick={erase}>{t.deleteForGood}</button>
            <button type="button" className={QUIET} onClick={() => setPanel("none")}>{t.cancel}</button>
          </div>
        </div>
      )}
      <FailureText failure={failure} language={language} />
    </div>
  );
}

interface ReportFormProps {
  access: CommunityAccess;
  isBusy: boolean;
  onSend: (reason: CommunityReportReason) => void;
  onCancel: () => void;
}

function ReportForm({ access: { language }, isBusy, onSend, onCancel }: ReportFormProps) {
  const t = STRINGS[language];
  const [reason, setReason] = useState<CommunityReportReason>("spam");
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-[var(--hud-text)]" aria-hidden="true">{t.reportWhy}</p>
      <select
        aria-label={t.reportWhy} value={reason} className={`${FIELD} cursor-pointer`}
        onChange={(event) => setReason(event.target.value as CommunityReportReason)}
      >
        {COMMUNITY_REPORT_REASONS.map((each) => <option key={each} value={each}>{t.reasons[each]}</option>)}
      </select>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={isBusy} className={SECONDARY} onClick={() => onSend(reason)}>{t.sendReport}</button>
        <button type="button" className={QUIET} onClick={onCancel}>{t.cancel}</button>
      </div>
    </div>
  );
}
