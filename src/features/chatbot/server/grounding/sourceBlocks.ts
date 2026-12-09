// Renders retrieved content for the Composer as delimited <source id=n type=…> blocks of
// compact JSON (ADR-0009). Only `content` is rendered: Deep Links and other Source fields never
// reach the LLM (ADR-0004). "<" is escaped so content can't close or forge a block.
import type { Source } from "../../contract/schemas";

export interface RetrievedSource {
  source: Source;
  /** What the Composer may read about this Source. Never a URL. */
  content: Record<string, unknown>;
}

/** Numbers Sources 1..n in list order: the order they are cited and shown in. */
export function numbered(retrieved: readonly RetrievedSource[]): RetrievedSource[] {
  return retrieved.map((r, i) => ({ ...r, source: { ...r.source, n: i + 1 } }));
}

const isPinnedAlert = ({ source }: RetrievedSource) => source.type === "alert" && source.pinned;

/** Pinned Alerts (ADR-0004) go last, inside one <pinned_alerts> block the Composer must always mention. */
export function renderSourceBlocks(retrieved: readonly RetrievedSource[]): string {
  const render = ({ source, content }: RetrievedSource) => {
    const json = JSON.stringify(content).replace(/</g, "\\u003c");
    return `<source id=${source.n} type=${source.type}>${json}</source>`;
  };
  const blocks = retrieved.filter((r) => !isPinnedAlert(r)).map(render);
  const pinned = retrieved.filter(isPinnedAlert).map(render);
  if (pinned.length > 0) blocks.push(`<pinned_alerts>\n${pinned.join("\n")}\n</pinned_alerts>`);
  return blocks.join("\n");
}
