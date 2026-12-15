'use client';

import React, { useMemo, useState } from 'react';
import { Code2, Copy, Check, Eye } from 'lucide-react';

interface ParsedNode {
  id: string;
  label: string;
  layer: number;
  lane: number;
}

interface ParsedEdge {
  from: string;
  to: string;
  label?: string;
}

interface ParsedGraph {
  direction: 'TD' | 'LR';
  nodes: ParsedNode[];
  edges: ParsedEdge[];
}

function cleanLabel(raw: string): string {
  return raw.replace(/^["'`]+|["'`]+$/g, '').trim();
}

function parseNodeToken(token: string): { id: string; label?: string } {
  const trimmed = token.trim();
  const bracketMatch = trimmed.match(/^([A-Za-z0-9_-]+)\s*[\[\(\{]+(.+?)[\]\)\}]+$/);
  if (bracketMatch) {
    return { id: bracketMatch[1], label: cleanLabel(bracketMatch[2]) };
  }
  const idMatch = trimmed.match(/^([A-Za-z0-9_-]+)/);
  return { id: idMatch ? idMatch[1] : trimmed };
}

export function parseMermaidFlowchart(source: string): ParsedGraph {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'));

  let direction: 'TD' | 'LR' = 'TD';
  const nodeMap = new Map<string, string>();
  const edges: ParsedEdge[] = [];

  for (const line of lines) {
    const headerMatch = line.match(/^(?:flowchart|graph)\s+(TD|TB|LR|RL)/i);
    if (headerMatch) {
      const dir = headerMatch[1].toUpperCase();
      direction = dir === 'LR' || dir === 'RL' ? 'LR' : 'TD';
      continue;
    }

    const edgeMatch = line.match(/^(.+?)\s*--+>\s*(?:\|([^|]+)\|\s*)?(.+)$/);
    if (edgeMatch) {
      const left = parseNodeToken(edgeMatch[1]);
      const right = parseNodeToken(edgeMatch[3]);
      if (left.label || !nodeMap.has(left.id)) {
        nodeMap.set(left.id, left.label || nodeMap.get(left.id) || left.id);
      }
      if (right.label || !nodeMap.has(right.id)) {
        nodeMap.set(right.id, right.label || nodeMap.get(right.id) || right.id);
      }
      edges.push({
        from: left.id,
        to: right.id,
        label: edgeMatch[2] ? cleanLabel(edgeMatch[2]) : undefined,
      });
      continue;
    }

    const standalone = parseNodeToken(line);
    if (standalone.id && standalone.label) {
      nodeMap.set(standalone.id, standalone.label);
    }
  }

  // Assign layers via longest-path topological BFS
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of nodeMap.keys()) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const layerMap = new Map<string, number>();
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) {
      layerMap.set(id, 0);
      queue.push(id);
    }
  }
  if (queue.length === 0 && nodeMap.size > 0) {
    const first = Array.from(nodeMap.keys())[0];
    layerMap.set(first, 0);
    queue.push(first);
  }

  let guard = 0;
  while (queue.length > 0 && guard < 200) {
    guard += 1;
    const curr = queue.shift()!;
    const currLayer = layerMap.get(curr) ?? 0;
    for (const next of adj.get(curr) ?? []) {
      const prevLayer = layerMap.get(next) ?? -1;
      if (currLayer + 1 > prevLayer && currLayer + 1 < 12) {
        layerMap.set(next, currLayer + 1);
        queue.push(next);
      }
    }
  }

  const laneCounters = new Map<number, number>();
  const nodes: ParsedNode[] = [];
  for (const [id, label] of nodeMap.entries()) {
    const layer = layerMap.get(id) ?? 0;
    const lane = laneCounters.get(layer) ?? 0;
    laneCounters.set(layer, lane + 1);
    nodes.push({ id, label, layer, lane });
  }

  return { direction, nodes, edges };
}

interface MermaidDiagramProps {
  code: string;
  title?: string;
}

export default function MermaidDiagram({ code, title }: MermaidDiagramProps) {
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  const graph = useMemo(() => parseMermaidFlowchart(code), [code]);

  const layout = useMemo(() => {
    const isLR = graph.direction === 'LR';
    const nodeW = isLR ? 176 : 196;
    const nodeH = 56;
    const gapX = isLR ? 64 : 28;
    const gapY = isLR ? 26 : 56;
    const pad = 28;

    const byLayer = new Map<number, ParsedNode[]>();
    for (const n of graph.nodes) {
      const arr = byLayer.get(n.layer) ?? [];
      arr.push(n);
      byLayer.set(n.layer, arr);
    }

    const maxLayer = Math.max(0, ...Array.from(byLayer.keys()));
    const maxLaneCount = Math.max(1, ...Array.from(byLayer.values()).map((a) => a.length));

    const positions = new Map<string, { x: number; y: number; w: number; h: number }>();

    const totalWidth = isLR
      ? pad * 2 + (maxLayer + 1) * nodeW + maxLayer * gapX
      : pad * 2 + maxLaneCount * nodeW + Math.max(0, maxLaneCount - 1) * gapX;
    const totalHeight = isLR
      ? pad * 2 + maxLaneCount * nodeH + Math.max(0, maxLaneCount - 1) * gapY
      : pad * 2 + (maxLayer + 1) * nodeH + maxLayer * gapY;

    for (const [layer, items] of byLayer.entries()) {
      const count = items.length;
      if (isLR) {
        const layerSpan = count * nodeH + (count - 1) * gapY;
        const startY = (totalHeight - layerSpan) / 2;
        items.forEach((n, idx) => {
          positions.set(n.id, {
            x: pad + layer * (nodeW + gapX),
            y: startY + idx * (nodeH + gapY),
            w: nodeW,
            h: nodeH,
          });
        });
      } else {
        const layerSpan = count * nodeW + (count - 1) * gapX;
        const startX = (totalWidth - layerSpan) / 2;
        items.forEach((n, idx) => {
          positions.set(n.id, {
            x: startX + idx * (nodeW + gapX),
            y: pad + layer * (nodeH + gapY),
            w: nodeW,
            h: nodeH,
          });
        });
      }
    }

    return { positions, width: Math.max(480, totalWidth), height: Math.max(200, totalHeight), isLR };
  }, [graph]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
        <div className="flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
          <span>{title || 'Mermaid Topology'}</span>
          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
            {graph.nodes.length} nodes · {graph.edges.length} edges
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSource((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {showSource ? <Eye className="w-3.5 h-3.5" /> : <Code2 className="w-3.5 h-3.5" />}
            {showSource ? 'Diagram' : 'Mermaid Source'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      {showSource ? (
        <pre className="p-4 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto leading-relaxed bg-slate-50/50 dark:bg-slate-950">
          {code}
        </pre>
      ) : (
        <div className="p-4 overflow-x-auto">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="w-full h-auto min-w-[520px] max-h-[520px]"
            role="img"
            aria-label={title || 'System diagram'}
          >
            <defs>
              <marker
                id="docs-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" className="fill-emerald-600 dark:fill-emerald-400" />
              </marker>
            </defs>

            {graph.edges.map((edge, idx) => {
              const fromPos = layout.positions.get(edge.from);
              const toPos = layout.positions.get(edge.to);
              if (!fromPos || !toPos) return null;

              const x1 = layout.isLR ? fromPos.x + fromPos.w : fromPos.x + fromPos.w / 2;
              const y1 = layout.isLR ? fromPos.y + fromPos.h / 2 : fromPos.y + fromPos.h;
              const x2 = layout.isLR ? toPos.x : toPos.x + toPos.w / 2;
              const y2 = layout.isLR ? toPos.y + toPos.h / 2 : toPos.y;

              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;
              const pathD = layout.isLR
                ? `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`
                : `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;

              return (
                <g key={`${edge.from}-${edge.to}-${idx}`}>
                  <path
                    d={pathD}
                    fill="none"
                    strokeWidth="1.5"
                    markerEnd="url(#docs-arrow)"
                    className="stroke-slate-400 dark:stroke-slate-600"
                  />
                  {edge.label && (
                    <g transform={`translate(${mx}, ${my})`}>
                      <rect
                        x={-Math.min(70, edge.label.length * 3.3 + 8)}
                        y={-9}
                        width={Math.min(140, edge.label.length * 6.6 + 16)}
                        height={18}
                        rx={4}
                        className="fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700"
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="fill-slate-600 dark:fill-slate-300 text-[10px] font-mono"
                      >
                        {edge.label.length > 22 ? `${edge.label.slice(0, 20)}…` : edge.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {graph.nodes.map((node) => {
              const pos = layout.positions.get(node.id);
              if (!pos) return null;
              const words = node.label.split(' ');
              let line1 = node.label;
              let line2 = '';
              if (node.label.length > 24 && words.length > 1) {
                const mid = Math.ceil(words.length / 2);
                line1 = words.slice(0, mid).join(' ');
                line2 = words.slice(mid).join(' ');
              }

              return (
                <g key={node.id} transform={`translate(${pos.x}, ${pos.y})`}>
                  <rect
                    width={pos.w}
                    height={pos.h}
                    rx={8}
                    className="fill-slate-50 dark:fill-slate-900 stroke-emerald-700/40 dark:stroke-emerald-500/40"
                    strokeWidth="1.25"
                  />
                  <rect
                    width={4}
                    height={pos.h - 16}
                    x={6}
                    y={8}
                    rx={2}
                    className="fill-emerald-700 dark:fill-emerald-400"
                  />
                  <text
                    x={pos.w / 2 + 4}
                    y={line2 ? pos.h / 2 - 7 : pos.h / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-slate-900 dark:fill-slate-100 text-[11.5px] font-medium"
                  >
                    {line1.length > 26 ? `${line1.slice(0, 24)}…` : line1}
                  </text>
                  {line2 && (
                    <text
                      x={pos.w / 2 + 4}
                      y={pos.h / 2 + 9}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="fill-slate-600 dark:fill-slate-400 text-[10.5px]"
                    >
                      {line2.length > 28 ? `${line2.slice(0, 26)}…` : line2}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
