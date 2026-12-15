'use client';

import React, { useState } from 'react';
import { Mail, Users } from 'lucide-react';
import type { TeamConfig, TeamMember } from '@/features/docs/types';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function MemberCard({ member }: { member: TeamMember }) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(member.avatarUrl) && !imgFailed;

  return (
    <article className="flex flex-col rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 transition-colors hover:border-emerald-600/40">
      <div className="flex items-start gap-3.5">
        <div className="w-16 h-16 shrink-0 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
          {showImage ? (
            <img
              src={member.avatarUrl}
              alt={`${member.fullName} profile picture`}
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-center"
            />
          ) : (
            <div
              aria-label={`${member.fullName} fallback avatar`}
              className="w-full h-full flex items-center justify-center bg-emerald-950/5 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 font-semibold text-lg tracking-tight select-none"
            >
              {getInitials(member.fullName)}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
            {member.fullName}
          </h4>
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 mt-0.5 leading-snug">
            {member.role}
          </p>
          <a
            href={`mailto:${member.email}`}
            className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 truncate max-w-full"
          >
            <Mail className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{member.email}</span>
          </a>
        </div>
      </div>

      {member.bio && (
        <p className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {member.bio}
        </p>
      )}
    </article>
  );
}

export default function TeamGrid({ team }: { team: TeamConfig }) {
  const sortedMembers = [...team.members].sort((a, b) => a.order - b.order);

  return (
    <div className="space-y-4">
      {(team.teamName || team.tagline) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            {team.teamName && (
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {team.teamName}
              </h3>
            )}
          </div>
          {team.tagline && (
            <p className="text-xs text-slate-500 dark:text-slate-400">{team.tagline}</p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-4 gap-4">
        {sortedMembers.map((member) => (
          <MemberCard key={member.id} member={member} />
        ))}
      </div>
    </div>
  );
}
