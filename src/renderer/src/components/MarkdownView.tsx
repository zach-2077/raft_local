import { Fragment, type ReactNode } from "react";
import {
  Badge,
  CodeBlock,
  CodeBlockBody,
  CodeBlockHeader,
  CodeBlockPre,
  CodeBlockTitle,
  MarkdownBlockquote,
  MarkdownCell,
  MarkdownCheckbox,
  MarkdownHeaderCell,
  MarkdownHeading,
  type MarkdownHeadingLevel,
  MarkdownImage,
  MarkdownInlineCode,
  MarkdownLink,
  MarkdownList,
  MarkdownListItem,
  MarkdownOrderedList,
  MarkdownParagraph,
  MarkdownRule,
  MarkdownTable,
  MarkdownTableRow,
  MarkdownTableScroll,
} from "@botiverse/raft-ui";
import type { AgentProfile } from "@shared/models";

const ASCII_PUNCT_RE = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;

function isSafeHref(rawHref: string): boolean {
  const href = rawHref.trim();
  if (!href) return false;
  if (
    href.startsWith("#") ||
    href.startsWith("/") ||
    href.startsWith("./") ||
    href.startsWith("../")
  ) {
    return !href.startsWith("//");
  }
  try {
    const parsed = new URL(href);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:" ||
      parsed.protocol === "raftlocal-media:"
    );
  } catch {
    return false;
  }
}

function scanBacktickSpan(
  text: string,
  openPos: number,
): { code: string; tickLen: number; endPos: number } | null {
  let tickLen = 0;
  while (openPos + tickLen < text.length && text[openPos + tickLen] === "`") {
    tickLen++;
  }
  if (tickLen === 0) return null;

  let j = openPos + tickLen;
  while (j < text.length) {
    if (text[j] === "`") {
      let run = 0;
      while (j + run < text.length && text[j + run] === "`") {
        run++;
      }
      if (run === tickLen) {
        let raw = text.slice(openPos + tickLen, j);
        if (
          raw.length >= 2 &&
          raw.startsWith(" ") &&
          raw.endsWith(" ") &&
          raw.trim().length > 0
        ) {
          raw = raw.slice(1, -1);
        }
        return { code: raw, tickLen, endPos: j + run };
      }
      j += run;
      continue;
    }
    j++;
  }
  return null;
}

function scanLinkAt(
  text: string,
  openBracketPos: number,
): { label: string; href: string; endPos: number } | null {
  if (text[openBracketPos] !== "[") return null;

  let depth = 1;
  let j = openBracketPos + 1;
  while (j < text.length && depth > 0) {
    const ch = text[j]!;
    if (ch === "\\") {
      j += 2;
      continue;
    }
    if (ch === "`") {
      const span = scanBacktickSpan(text, j);
      if (span) {
        j = span.endPos;
        continue;
      }
      while (j < text.length && text[j] === "`") j++;
      continue;
    }
    if (ch === "[") {
      depth++;
    } else if (ch === "]") {
      depth--;
      if (depth === 0) break;
    }
    j++;
  }

  if (depth !== 0 || j >= text.length || text[j + 1] !== "(") {
    return null;
  }

  const label = text.slice(openBracketPos + 1, j);
  let k = j + 2;
  while (k < text.length && (text[k] === " " || text[k] === "\t")) k++;
  if (k >= text.length) return null;

  let href = "";
  if (text[k] === "<") {
    k++;
    const hrefStart = k;
    while (k < text.length && text[k] !== ">") {
      if (text[k] === "\\") k++;
      k++;
    }
    if (k >= text.length || text[k] !== ">") return null;
    href = text.slice(hrefStart, k);
    k++;
  } else {
    const hrefStart = k;
    let parenDepth = 0;
    while (k < text.length) {
      const c = text[k]!;
      if (c === "\\") {
        k += 2;
        continue;
      }
      if (c === " " || c === "\t") {
        break;
      }
      if (c === "(") {
        parenDepth++;
      } else if (c === ")") {
        if (parenDepth === 0) break;
        parenDepth--;
      }
      k++;
    }
    href = text.slice(hrefStart, k);
  }

  while (k < text.length && (text[k] === " " || text[k] === "\t")) k++;
  // Optional link title in quotes
  if (k < text.length && (text[k] === '"' || text[k] === "'")) {
    const quote = text[k]!;
    k++;
    while (k < text.length && text[k] !== quote) {
      if (text[k] === "\\") k++;
      k++;
    }
    if (k >= text.length) return null;
    k++;
    while (k < text.length && (text[k] === " " || text[k] === "\t")) k++;
  }

  if (k >= text.length || text[k] !== ")") {
    return null;
  }

  return { label, href: href.trim(), endPos: k + 1 };
}

function findClosingDelimiter(
  text: string,
  startIdx: number,
  delim: "**" | "__" | "~~" | "*" | "_",
): { closeIdx: number; sawCandidate: boolean } {
  const dLen = delim.length;
  const dChar = delim[0]!;
  let sawCandidate = false;
  let j = startIdx;

  while (j <= text.length - dLen) {
    const ch = text[j]!;
    if (ch === "\\") {
      j += 2;
      continue;
    }
    if (ch === "`") {
      const span = scanBacktickSpan(text, j);
      if (span) {
        j = span.endPos;
        continue;
      }
      while (j < text.length && text[j] === "`") j++;
      continue;
    }
    if (ch === "[") {
      const lnk = scanLinkAt(text, j);
      if (lnk) {
        j = lnk.endPos;
        continue;
      }
    }

    if (dLen === 1 && ch === dChar && text[j + 1] === dChar) {
      while (j < text.length && text[j] === dChar) j++;
      continue;
    }

    if (text.startsWith(delim, j)) {
      if (dLen === 2 && text[j + 2] === dChar) {
        // Handle e.g. `***bold-italic***` where closing `***` closes inner `**` or outer `*`
      }
      sawCandidate = true;
      const prevChar = j > startIdx ? text[j - 1]! : "";
      const afterChar = text[j + dLen] ?? "";
      const notPrecededBySpace = j > startIdx && !/\s/.test(prevChar);
      const underscoreBoundaryOk =
        dChar !== "_" || !/[a-zA-Z0-9]/.test(afterChar);
      const digitStarGuard =
        delim === "*" && /\d/.test(prevChar) && /\d/.test(afterChar);

      if (notPrecededBySpace && underscoreBoundaryOk && !digitStarGuard) {
        return { closeIdx: j, sawCandidate: true };
      }
    }
    j++;
  }

  return { closeIdx: -1, sawCandidate };
}

function countChar(s: string, target: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === target) n++;
  }
  return n;
}

function trimBareAutolink(rawUrl: string): string {
  let url = rawUrl;
  while (url.length > 0) {
    const last = url[url.length - 1]!;
    if (/[.,;:?!'"’”»。，、；：？！]/.test(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ")" && countChar(url, ")") > countChar(url, "(")) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === "）" && countChar(url, "）") > countChar(url, "（")) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === "】" && countChar(url, "】") > countChar(url, "【")) {
      url = url.slice(0, -1);
      continue;
    }
    break;
  }
  return url;
}

function renderInline(
  text: string,
  agents: AgentProfile[],
  onClickAgent?: (agentId: string) => void,
  depth = 0,
): ReactNode[] {
  if (!text) return [];
  if (depth > 8) return [text];

  const parts: ReactNode[] = [];
  let plainBuf = "";
  let pos = 0;
  let key = 0;
  const deadDelims = new Set<string>();

  const flushPlain = () => {
    if (plainBuf) {
      parts.push(plainBuf);
      plainBuf = "";
    }
  };

  while (pos < text.length) {
    const ch = text[pos]!;

    // 1. Backslash escape
    if (ch === "\\" && pos + 1 < text.length && ASCII_PUNCT_RE.test(text[pos + 1]!)) {
      plainBuf += text[pos + 1]!;
      pos += 2;
      continue;
    }

    // 2. Inline code span (`...` or ``...``)
    if (ch === "`") {
      const span = scanBacktickSpan(text, pos);
      if (span) {
        flushPlain();
        parts.push(
          <MarkdownInlineCode key={`ic_${String(key++)}`}>
            {span.code}
          </MarkdownInlineCode>,
        );
        pos = span.endPos;
        continue;
      }
      let run = 0;
      while (pos + run < text.length && text[pos + run] === "`") run++;
      plainBuf += text.slice(pos, pos + run);
      pos += run;
      continue;
    }

    // 3. Markdown image ![alt](src)
    if (ch === "!" && text[pos + 1] === "[") {
      const imgMatch = scanLinkAt(text, pos + 1);
      if (imgMatch) {
        flushPlain();
        if (isSafeHref(imgMatch.href)) {
          parts.push(
            <MarkdownImage
              key={`img_${String(key++)}`}
              src={imgMatch.href}
              alt={imgMatch.label}
            />,
          );
        } else {
          parts.push(imgMatch.label);
        }
        pos = imgMatch.endPos;
        continue;
      }
    }

    // 4. Markdown link [label](href)
    if (ch === "[") {
      const linkMatch = scanLinkAt(text, pos);
      if (linkMatch) {
        flushPlain();
        const innerChildren = renderInline(
          linkMatch.label,
          agents,
          onClickAgent,
          depth + 1,
        );
        if (isSafeHref(linkMatch.href)) {
          parts.push(
            <MarkdownLink
              key={`ln_${String(key++)}`}
              href={linkMatch.href}
              target="_blank"
              rel="noreferrer"
            >
              {innerChildren}
            </MarkdownLink>,
          );
        } else {
          parts.push(
            <Fragment key={`ln_unsafe_${String(key++)}`}>
              {innerChildren}
            </Fragment>,
          );
        }
        pos = linkMatch.endPos;
        continue;
      }
    }

    // 5. Angle-bracket autolink <https://...>
    if (ch === "<") {
      const angleMatch = /^<(https?:\/\/[^\s<>]+)>/.exec(text.slice(pos));
      if (angleMatch) {
        const url = angleMatch[1]!;
        flushPlain();
        parts.push(
          <MarkdownLink
            key={`al_${String(key++)}`}
            href={url}
            target="_blank"
            rel="noreferrer"
          >
            {url}
          </MarkdownLink>,
        );
        pos += angleMatch[0].length;
        continue;
      }
    }

    // 6. Bare GFM autolink https://... or http://...
    if (
      (ch === "h" || ch === "H") &&
      (pos === 0 || !/[a-zA-Z0-9/]/.test(text[pos - 1]!)) &&
      /^https?:\/\/[^\s<>[\]"'`]+/i.test(text.slice(pos))
    ) {
      const rawMatch = /^https?:\/\/[^\s<>[\]"'`]+/i.exec(text.slice(pos))!;
      const cleanUrl = trimBareAutolink(rawMatch[0]);
      if (cleanUrl.length > "https://".length && isSafeHref(cleanUrl)) {
        flushPlain();
        parts.push(
          <MarkdownLink
            key={`url_${String(key++)}`}
            href={cleanUrl}
            target="_blank"
            rel="noreferrer"
          >
            {cleanUrl}
          </MarkdownLink>,
        );
        pos += cleanUrl.length;
        continue;
      }
    }

    // 7. Strikethrough ~~...~~
    if (
      ch === "~" &&
      text[pos + 1] === "~" &&
      text[pos + 2] !== "~" &&
      !deadDelims.has("~~") &&
      pos + 2 < text.length &&
      !/\s/.test(text[pos + 2]!)
    ) {
      const { closeIdx, sawCandidate } = findClosingDelimiter(text, pos + 2, "~~");
      if (closeIdx !== -1) {
        flushPlain();
        parts.push(
          <del key={`del_${String(key++)}`} className="line-through">
            {renderInline(text.slice(pos + 2, closeIdx), agents, onClickAgent, depth + 1)}
          </del>,
        );
        pos = closeIdx + 2;
        continue;
      }
      if (!sawCandidate) deadDelims.add("~~");
    }

    // 8. Bold **...** or __...__
    if (
      ((ch === "*" && text[pos + 1] === "*") ||
        (ch === "_" &&
          text[pos + 1] === "_" &&
          (pos === 0 || !/[a-zA-Z0-9]/.test(text[pos - 1]!)))) &&
      pos + 2 < text.length &&
      !/\s/.test(text[pos + 2]!)
    ) {
      const delim = ch === "*" ? "**" : "__";
      if (!deadDelims.has(delim)) {
        const { closeIdx, sawCandidate } = findClosingDelimiter(text, pos + 2, delim);
        if (closeIdx !== -1) {
          flushPlain();
          parts.push(
            <strong key={`b_${String(key++)}`}>
              {renderInline(
                text.slice(pos + 2, closeIdx),
                agents,
                onClickAgent,
                depth + 1,
              )}
            </strong>,
          );
          pos = closeIdx + 2;
          continue;
        }
        if (!sawCandidate) deadDelims.add(delim);
      }
    }

    // 9. Italic *...* or _..._
    if (
      (ch === "*" ||
        (ch === "_" && (pos === 0 || !/[a-zA-Z0-9]/.test(text[pos - 1]!)))) &&
      text[pos + 1] !== ch &&
      pos + 1 < text.length &&
      !/\s/.test(text[pos + 1]!) &&
      !(
        ch === "*" &&
        pos > 0 &&
        /\d/.test(text[pos - 1]!) &&
        /\d/.test(text[pos + 1]!)
      )
    ) {
      const delim = ch === "*" ? "*" : "_";
      if (!deadDelims.has(delim)) {
        const { closeIdx, sawCandidate } = findClosingDelimiter(text, pos + 1, delim);
        if (closeIdx !== -1) {
          flushPlain();
          parts.push(
            <em key={`em_${String(key++)}`} className="italic">
              {renderInline(
                text.slice(pos + 1, closeIdx),
                agents,
                onClickAgent,
                depth + 1,
              )}
            </em>,
          );
          pos = closeIdx + 1;
          continue;
        }
        if (!sawCandidate) deadDelims.add(delim);
      }
    }

    // 10. @me and @agent mentions
    if (
      ch === "@" &&
      (pos === 0 || /[\s([{（【"“'‘]/.test(text[pos - 1]!))
    ) {
      const mentionMatch = /^@([a-zA-Z0-9_-]+)/.exec(text.slice(pos));
      if (mentionMatch) {
        const rawHandle = mentionMatch[1]!;
        const lower = rawHandle.toLowerCase();
        const afterMention = text[pos + mentionMatch[0].length] ?? "";
        if (afterMention !== "/") {
          if (lower === "me") {
            flushPlain();
            parts.push(
              <Badge key={`m_${String(key++)}`} variant="you" appearance="soft">
                @me
              </Badge>,
            );
            pos += mentionMatch[0].length;
            continue;
          }
          const ag = agents.find((a) => a.handle.toLowerCase() === lower);
          if (ag) {
            flushPlain();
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
            pos += mentionMatch[0].length;
            continue;
          }
        }
      }
    }

    plainBuf += ch;
    pos++;
  }

  flushPlain();
  return parts;
}

function getIndentWidth(line: string): number {
  let width = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === " ") width += 1;
    else if (ch === "\t") width += 2;
    else break;
  }
  return width;
}

function stripIndent(line: string, maxSpaces: number): string {
  let removed = 0;
  let idx = 0;
  while (idx < line.length && removed < maxSpaces) {
    if (line[idx] === " ") {
      removed += 1;
      idx++;
    } else if (line[idx] === "\t") {
      removed += 2;
      idx++;
    } else {
      break;
    }
  }
  return line.slice(idx);
}

function isHorizontalRule(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3) return false;
  return (
    /^(?:-\s*){3,}$/.test(trimmed) ||
    /^(?:\*\s*){3,}$/.test(trimmed) ||
    /^(?:_\s*){3,}$/.test(trimmed)
  );
}

function matchCodeFenceOpen(
  line: string,
): { fenceChar: "`" | "~"; fenceLen: number; lang: string } | null {
  const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return null;
  const fence = m[1]!;
  const info = m[2]!.trim();
  if (fence[0] === "`" && info.includes("`")) return null;
  return {
    fenceChar: fence[0] as "`" | "~",
    fenceLen: fence.length,
    lang: info.split(/\s+/)[0] ?? "",
  };
}

function isCodeFenceClose(
  line: string,
  fenceChar: "`" | "~",
  fenceLen: number,
): boolean {
  const trimmed = line.trim();
  if (trimmed.length < fenceLen) return false;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] !== fenceChar) return false;
  }
  return true;
}

interface ListMarkerMatch {
  ordered: boolean;
  indent: number;
  contentIndent: number;
  startNum: number;
  rest: string;
}

function matchListMarker(line: string): ListMarkerMatch | null {
  if (isHorizontalRule(line)) return null;
  const indent = getIndentWidth(line);
  const trimmedStart = line.trimStart();

  const ul = /^([-*+])(\s+)(.*)$/.exec(trimmedStart);
  if (ul) {
    return {
      ordered: false,
      indent,
      contentIndent: indent + ul[1]!.length + ul[2]!.length,
      startNum: 1,
      rest: ul[3]!,
    };
  }

  const ol = /^(\d{1,9})[.)](\s+)(.*)$/.exec(trimmedStart);
  if (ol) {
    return {
      ordered: true,
      indent,
      contentIndent: indent + ol[1]!.length + 1 + ol[2]!.length,
      startNum: Number(ol[1]!),
      rest: ol[3]!,
    };
  }

  return null;
}

function splitTableCells(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return null;

  const rawCells: string[] = [];
  let buf = "";
  let pos = 0;
  let sawUnescapedPipe = false;

  while (pos < trimmed.length) {
    const ch = trimmed[pos]!;
    if (ch === "\\" && pos + 1 < trimmed.length) {
      if (trimmed[pos + 1] === "|") {
        buf += "|";
        pos += 2;
        continue;
      }
      buf += ch + trimmed[pos + 1]!;
      pos += 2;
      continue;
    }
    if (ch === "`") {
      const span = scanBacktickSpan(trimmed, pos);
      if (span) {
        buf += trimmed.slice(pos, span.endPos);
        pos = span.endPos;
        continue;
      }
    }
    if (ch === "|") {
      sawUnescapedPipe = true;
      rawCells.push(buf);
      buf = "";
      pos++;
      continue;
    }
    buf += ch;
    pos++;
  }
  rawCells.push(buf);

  if (!sawUnescapedPipe) return null;
  if (trimmed.startsWith("|") && rawCells.length > 0 && rawCells[0]!.trim() === "") {
    rawCells.shift();
  }
  if (
    trimmed.endsWith("|") &&
    !trimmed.endsWith("\\|") &&
    rawCells.length > 0 &&
    rawCells[rawCells.length - 1]!.trim() === ""
  ) {
    rawCells.pop();
  }
  return rawCells.map((c) => c.trim());
}

type TableAlign = "left" | "center" | "right" | undefined;

function parseTableHeaderAndAlign(
  lines: string[],
  idx: number,
): { headers: string[]; aligns: TableAlign[] } | null {
  if (idx + 1 >= lines.length) return null;
  const headerLine = lines[idx] ?? "";
  const delimLine = lines[idx + 1] ?? "";
  if (!delimLine.includes("|")) return null;

  const headers = splitTableCells(headerLine);
  const delims = splitTableCells(delimLine);
  if (!headers || !delims || headers.length === 0 || headers.length !== delims.length) {
    return null;
  }
  if (
    headers.length === 1 &&
    !(headerLine.trim().startsWith("|") && headerLine.trim().endsWith("|"))
  ) {
    return null;
  }

  const aligns: TableAlign[] = [];
  for (const d of delims) {
    if (!/^:?-+:?$/.test(d)) return null;
    const left = d.startsWith(":");
    const right = d.endsWith(":");
    aligns.push(left && right ? "center" : right ? "right" : left ? "left" : undefined);
  }
  return { headers, aligns };
}

function renderBlocks(
  lines: string[],
  agents: AgentProfile[],
  onClickAgent?: (agentId: string) => void,
  depth = 0,
): ReactNode[] {
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    // 1. Blank line
    if (line.trim() === "") {
      i++;
      continue;
    }

    // 2. Fenced code block (``` or ~~~)
    const fenceOpen = matchCodeFenceOpen(line);
    if (fenceOpen) {
      const fenceIndent = getIndentWidth(line);
      const codeLines: string[] = [];
      i++;
      while (
        i < lines.length &&
        !isCodeFenceClose(lines[i] ?? "", fenceOpen.fenceChar, fenceOpen.fenceLen)
      ) {
        codeLines.push(stripIndent(lines[i] ?? "", fenceIndent));
        i++;
      }
      if (i < lines.length) i++; // skip closing fence
      blocks.push(
        <CodeBlock key={`cb_${String(blockKey++)}`} className="my-2">
          {fenceOpen.lang ? (
            <CodeBlockHeader>
              <CodeBlockTitle>{fenceOpen.lang}</CodeBlockTitle>
            </CodeBlockHeader>
          ) : null}
          <CodeBlockBody>
            <CodeBlockPre>{codeLines.join("\n")}</CodeBlockPre>
          </CodeBlockBody>
        </CodeBlock>,
      );
      continue;
    }

    // 3. Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push(<MarkdownRule key={`hr_${String(blockKey++)}`} />);
      i++;
      continue;
    }

    // 4. ATX Heading (# .. ######)
    const headingMatch = /^\s*(#{1,6})\s+(.+?)(?:\s+#+\s*)?$/.exec(line);
    if (headingMatch) {
      const lvl = Math.min(6, headingMatch[1]!.length) as MarkdownHeadingLevel;
      blocks.push(
        <MarkdownHeading key={`h_${String(blockKey++)}`} level={lvl}>
          {renderInline(headingMatch[2]!, agents, onClickAgent)}
        </MarkdownHeading>,
      );
      i++;
      continue;
    }

    // 5. GFM Table
    const tableSpec = parseTableHeaderAndAlign(lines, i);
    if (tableSpec) {
      const { headers, aligns } = tableSpec;
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length) {
        const rLine = lines[i] ?? "";
        if (
          rLine.trim() === "" ||
          matchCodeFenceOpen(rLine) ||
          isHorizontalRule(rLine) ||
          /^\s*#{1,6}\s+/.test(rLine) ||
          /^\s*>/.test(rLine)
        ) {
          break;
        }
        const cells = splitTableCells(rLine);
        if (!cells) break;
        bodyRows.push(cells);
        i++;
      }

      blocks.push(
        <MarkdownTableScroll key={`tbl_${String(blockKey++)}`}>
          <MarkdownTable>
            <thead>
              <MarkdownTableRow>
                {headers.map((hdr, cIdx) => (
                  <MarkdownHeaderCell
                    key={`th_${String(cIdx)}`}
                    style={aligns[cIdx] ? { textAlign: aligns[cIdx] } : undefined}
                  >
                    {renderInline(hdr, agents, onClickAgent)}
                  </MarkdownHeaderCell>
                ))}
              </MarkdownTableRow>
            </thead>
            {bodyRows.length > 0 ? (
              <tbody>
                {bodyRows.map((row, rIdx) => (
                  <MarkdownTableRow key={`tr_${String(rIdx)}`}>
                    {headers.map((_, cIdx) => (
                      <MarkdownCell
                        key={`td_${String(cIdx)}`}
                        style={aligns[cIdx] ? { textAlign: aligns[cIdx] } : undefined}
                      >
                        {renderInline(row[cIdx] ?? "", agents, onClickAgent)}
                      </MarkdownCell>
                    ))}
                  </MarkdownTableRow>
                ))}
              </tbody>
            ) : null}
          </MarkdownTable>
        </MarkdownTableScroll>,
      );
      continue;
    }

    // 6. Blockquote (> ...)
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? "")) {
        quoteLines.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        <MarkdownBlockquote key={`bq_${String(blockKey++)}`}>
          {depth < 6
            ? renderBlocks(quoteLines, agents, onClickAgent, depth + 1)
            : renderInline(quoteLines.join(" "), agents, onClickAgent)}
        </MarkdownBlockquote>,
      );
      continue;
    }

    // 7. Nested Ordered & Unordered Lists (with GFM Task Checkboxes)
    const firstList = matchListMarker(line);
    if (firstList) {
      const listOrdered = firstList.ordered;
      const listIndent = firstList.indent;
      const startNum = firstList.startNum;
      const items: Array<{
        head: string;
        checked: boolean | null;
        childLines: string[];
      }> = [];

      while (i < lines.length) {
        const curLine = lines[i] ?? "";
        const marker = matchListMarker(curLine);
        if (
          !marker ||
          marker.ordered !== listOrdered ||
          marker.indent > listIndent + 1
        ) {
          break;
        }

        let head = marker.rest;
        let checked: boolean | null = null;
        const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(head);
        if (taskMatch) {
          checked = taskMatch[1]!.toLowerCase() === "x";
          head = taskMatch[2]!;
        }

        const itemContentIndent = marker.contentIndent;
        const childLines: string[] = [];
        i++;

        while (i < lines.length) {
          const nextLine = lines[i] ?? "";
          if (nextLine.trim() === "") {
            // Look ahead past blank lines to see if this item or same list continues
            let look = i + 1;
            while (look < lines.length && (lines[look] ?? "").trim() === "") {
              look++;
            }
            if (look >= lines.length) break;
            const afterBlank = lines[look] ?? "";
            const afterMarker = matchListMarker(afterBlank);
            const afterIndent = getIndentWidth(afterBlank);

            if (afterIndent >= itemContentIndent || (afterMarker && afterMarker.indent > listIndent)) {
              childLines.push("");
              i = look;
              continue;
            }
            if (
              afterMarker &&
              afterMarker.ordered === listOrdered &&
              afterMarker.indent <= listIndent + 1
            ) {
              i = look;
              break;
            }
            break;
          }

          if (
            isHorizontalRule(nextLine) ||
            /^\s*#{1,6}\s+/.test(nextLine)
          ) {
            if (getIndentWidth(nextLine) <= listIndent) break;
          }

          const nextMarker = matchListMarker(nextLine);
          if (nextMarker) {
            if (nextMarker.indent > listIndent) {
              // Nested sub-list (either ordered or unordered!) belongs inside this item
              childLines.push(nextLine);
              i++;
              continue;
            }
            // Sibling list item (or different list type at <= listIndent)
            break;
          }

          const nextIndent = getIndentWidth(nextLine);
          if (nextIndent > listIndent) {
            // If an indented code fence starts inside this list item, consume until its closing fence
            const innerFence = matchCodeFenceOpen(nextLine);
            if (innerFence) {
              childLines.push(nextLine);
              i++;
              while (
                i < lines.length &&
                !isCodeFenceClose(lines[i] ?? "", innerFence.fenceChar, innerFence.fenceLen)
              ) {
                childLines.push(lines[i] ?? "");
                i++;
              }
              if (i < lines.length) {
                childLines.push(lines[i] ?? "");
                i++;
              }
              continue;
            }

            childLines.push(nextLine);
            i++;
            continue;
          }

          break;
        }

        const nonEmptyChildIndents = childLines
          .filter((cl) => cl.trim() !== "")
          .map((cl) => getIndentWidth(cl));
        const minChildIndent =
          nonEmptyChildIndents.length > 0 ? Math.min(...nonEmptyChildIndents) : 0;
        const normalizedChildren =
          minChildIndent > 0
            ? childLines.map((cl) => (cl.trim() === "" ? "" : stripIndent(cl, minChildIndent)))
            : childLines;

        items.push({ head, checked, childLines: normalizedChildren });
      }

      const renderedItems = items.map((it, idx) => (
        <MarkdownListItem key={`li_${String(idx)}`}>
          {it.checked !== null ? <MarkdownCheckbox checked={it.checked} /> : null}
          {renderInline(it.head, agents, onClickAgent)}
          {it.childLines.length > 0 && depth < 6
            ? renderBlocks(it.childLines, agents, onClickAgent, depth + 1)
            : null}
        </MarkdownListItem>
      ));

      if (listOrdered) {
        blocks.push(
          <MarkdownOrderedList
            key={`ol_${String(blockKey++)}`}
            start={startNum !== 1 ? startNum : undefined}
          >
            {renderedItems}
          </MarkdownOrderedList>,
        );
      } else {
        blocks.push(
          <MarkdownList key={`ul_${String(blockKey++)}`}>
            {renderedItems}
          </MarkdownList>,
        );
      }
      continue;
    }

    // 8. Normal paragraph (preserves soft single-newline breaks)
    const paraLines: string[] = [line];
    i++;
    while (i < lines.length) {
      const next = lines[i] ?? "";
      if (
        next.trim() === "" ||
        matchCodeFenceOpen(next) ||
        isHorizontalRule(next) ||
        /^\s*#{1,6}\s+/.test(next) ||
        /^\s*>\s?/.test(next) ||
        matchListMarker(next) ||
        parseTableHeaderAndAlign(lines, i)
      ) {
        break;
      }
      paraLines.push(next);
      i++;
    }

    blocks.push(
      <MarkdownParagraph key={`p_${String(blockKey++)}`}>
        {paraLines.map((pLine, pIdx) => (
          <Fragment key={`pl_${String(pIdx)}`}>
            {pIdx > 0 ? <br /> : null}
            {renderInline(pLine, agents, onClickAgent)}
          </Fragment>
        ))}
      </MarkdownParagraph>,
    );
  }

  return blocks;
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
  const normalized = content.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks = renderBlocks(lines, agents, onClickAgent, 0);
  return <div className="space-y-1.5 select-text">{blocks}</div>;
}
