import type { ReactNode } from "react";
import {
  Badge,
  CodeBlock,
  CodeBlockBody,
  CodeBlockHeader,
  CodeBlockPre,
  CodeBlockTitle,
  MarkdownBlockquote,
  MarkdownHeading,
  MarkdownInlineCode,
  MarkdownLink,
  MarkdownList,
  MarkdownListItem,
  MarkdownOrderedList,
  MarkdownParagraph,
  MarkdownRule,
} from "@botiverse/raft-ui";
import type { AgentProfile } from "@shared/models";

function renderInline(
  text: string,
  agents: AgentProfile[],
  onClickAgent?: (agentId: string) => void,
): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRe =
    /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|(?:^|(?<=\s))@[a-zA-Z0-9_-]+)/g;
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      parts.push(text.slice(lastIndex, idx));
    }
    const tok = match[0];
    if (tok.startsWith("`") && tok.endsWith("`")) {
      parts.push(
        <MarkdownInlineCode key={`ic_${String(key++)}`}>
          {tok.slice(1, -1)}
        </MarkdownInlineCode>,
      );
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      parts.push(<strong key={`b_${String(key++)}`}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      if (linkMatch) {
        parts.push(
          <MarkdownLink
            key={`ln_${String(key++)}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer"
          >
            {linkMatch[1]}
          </MarkdownLink>,
        );
      } else {
        parts.push(tok);
      }
    } else if (tok.startsWith("@")) {
      const handle = tok.slice(1).toLowerCase();
      if (handle === "me") {
        parts.push(
          <Badge key={`m_${String(key++)}`} variant="you" appearance="soft">
            @me
          </Badge>,
        );
      } else {
        const ag = agents.find((a) => a.handle.toLowerCase() === handle);
        if (ag) {
          parts.push(
            <Badge
              key={`m_${String(key++)}`}
              variant="information"
              appearance="soft"
              className="cursor-pointer"
              onClick={() => onClickAgent?.(ag.id)}
            >
              @{ag.handle}
            </Badge>,
          );
        } else {
          parts.push(tok);
        }
      }
    }
    lastIndex = idx + tok.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function MarkdownView({
  content,
  agents,
  onClickAgent,
}: {
  content: string;
  agents: AgentProfile[];
  onClickAgent?: (agentId: string) => void;
}) {
  const lines = content.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    // Fenced code block
    if (line.trimStart().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").trimStart().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i++;
      }
      i++; // skip closing fence
      blocks.push(
        <CodeBlock key={`cb_${String(blockKey++)}`} className="my-2">
          {lang ? (
            <CodeBlockHeader>
              <CodeBlockTitle>{lang}</CodeBlockTitle>
            </CodeBlockHeader>
          ) : null}
          <CodeBlockBody>
            <CodeBlockPre>{codeLines.join("\n")}</CodeBlockPre>
          </CodeBlockBody>
        </CodeBlock>,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      blocks.push(<MarkdownRule key={`hr_${String(blockKey++)}`} />);
      i++;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const lvl = Math.min(4, headingMatch[1]!.length) as 1 | 2 | 3 | 4;
      blocks.push(
        <MarkdownHeading key={`h_${String(blockKey++)}`} level={lvl}>
          {renderInline(headingMatch[2]!, agents, onClickAgent)}
        </MarkdownHeading>,
      );
      i++;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trimStart().startsWith("> ")) {
        quoteLines.push((lines[i] ?? "").trimStart().slice(2));
        i++;
      }
      blocks.push(
        <MarkdownBlockquote key={`bq_${String(blockKey++)}`}>
          {renderInline(quoteLines.join(" "), agents, onClickAgent)}
        </MarkdownBlockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <MarkdownList key={`ul_${String(blockKey++)}`}>
          {items.map((it, idx) => (
            <MarkdownListItem key={`uli_${String(idx)}`}>
              {renderInline(it, agents, onClickAgent)}
            </MarkdownListItem>
          ))}
        </MarkdownList>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <MarkdownOrderedList key={`ol_${String(blockKey++)}`}>
          {items.map((it, idx) => (
            <MarkdownListItem key={`oli_${String(idx)}`}>
              {renderInline(it, agents, onClickAgent)}
            </MarkdownListItem>
          ))}
        </MarkdownOrderedList>,
      );
      continue;
    }

    // Blank line
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Normal paragraph
    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() !== "" &&
      !(lines[i] ?? "").trimStart().startsWith("```") &&
      !/^(#{1,4}\s+|>\s+|\s*[-*]\s+|\s*\d+\.\s+)/.test(lines[i] ?? "")
    ) {
      paraLines.push(lines[i] ?? "");
      i++;
    }
    blocks.push(
      <MarkdownParagraph key={`p_${String(blockKey++)}`}>
        {renderInline(paraLines.join("\n"), agents, onClickAgent)}
      </MarkdownParagraph>,
    );
  }

  return <div className="space-y-1.5 select-text">{blocks}</div>;
}
