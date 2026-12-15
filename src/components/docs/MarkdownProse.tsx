'use client';

import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[0.85em] text-emerald-800 dark:text-emerald-300 border border-slate-200/80 dark:border-slate-700/80"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900 dark:text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export default function MarkdownProse({ content }: { content: string }) {
  const blocks = content.split(/\n{2,}/);

  return (
    <div className="space-y-4 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
      {blocks.map((block, bIdx) => {
        const trimmed = block.trim();
        if (!trimmed) return null;

        // Table detection
        const lines = trimmed.split('\n').map((l) => l.trim());
        if (lines.length >= 2 && lines[0].startsWith('|') && lines[1].includes('---')) {
          const headers = lines[0]
            .split('|')
            .map((c) => c.trim())
            .filter(Boolean);
          const rows = lines.slice(2).map((row) =>
            row
              .split('|')
              .map((c) => c.trim())
              .filter(Boolean)
          );
          return (
            <div
              key={bIdx}
              className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    {headers.map((h, i) => (
                      <th
                        key={i}
                        className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100"
                      >
                        {renderInline(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/30">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-4 py-2.5 align-top">
                          {renderInline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        // Heading
        if (trimmed.startsWith('### ')) {
          return (
            <h3
              key={bIdx}
              className="text-base font-semibold text-slate-900 dark:text-slate-100 pt-2"
            >
              {renderInline(trimmed.slice(4))}
            </h3>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h2
              key={bIdx}
              className="text-lg font-semibold text-slate-900 dark:text-slate-100 pt-3"
            >
              {renderInline(trimmed.slice(3))}
            </h2>
          );
        }

        // Unordered list
        if (lines.every((l) => l.startsWith('- ') || l.startsWith('* '))) {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-5 list-disc marker:text-emerald-600">
              {lines.map((l, i) => (
                <li key={i}>{renderInline(l.slice(2))}</li>
              ))}
            </ul>
          );
        }

        // Ordered list
        if (lines.every((l) => /^\d+\.\s+/.test(l))) {
          return (
            <ol key={bIdx} className="space-y-1.5 pl-5 list-decimal marker:text-emerald-600 marker:font-mono">
              {lines.map((l, i) => (
                <li key={i}>{renderInline(l.replace(/^\d+\.\s+/, ''))}</li>
              ))}
            </ol>
          );
        }

        return (
          <p key={bIdx} className="whitespace-pre-line">
            {renderInline(trimmed)}
          </p>
        );
      })}
    </div>
  );
}
