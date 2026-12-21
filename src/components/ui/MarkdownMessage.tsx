import { Fragment, useState, type ReactNode } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { auraIpc } from '@/lib/ipc';

interface CodeBlockProps {
  lang: string;
  code: string;
}

function CodeBlock({ lang, code }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(code).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      });
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-zinc-950 text-zinc-100">
      <div className="flex items-center justify-between border-b border-white/10 bg-zinc-900/90 px-3 py-1.5 text-[11px] text-zinc-400">
        <span className="font-mono">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code block"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function isSafeHttpUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return lower.startsWith('https://') || lower.startsWith('http://');
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Matches `code`, **bold**, *italic*, or [label](url)
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\([^)\s]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0];
    const k = `${keyPrefix}-${i++}`;

    if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code
          key={k}
          className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--fg-primary)]"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={k} className="font-semibold text-[var(--fg-primary)]">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      nodes.push(
        <em key={k} className="italic">
          {tok.slice(1, -1)}
        </em>,
      );
    } else if (tok.startsWith('[')) {
      const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (isSafeHttpUrl(href)) {
          nodes.push(
            <button
              key={k}
              type="button"
              onClick={() => void auraIpc.openExternalUrl(href)}
              className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] underline decoration-[var(--accent)]/40 hover:decoration-[var(--accent)] cursor-pointer"
            >
              <span>{label}</span>
              <ExternalLink className="h-2.5 w-2.5" />
            </button>,
          );
        } else {
          // Block unsafe schemes (e.g. javascript:, data:, file:) — render plain text only.
          nodes.push(<Fragment key={k}>{label}</Fragment>);
        }
      } else {
        nodes.push(tok);
      }
    }
    lastIndex = match.index + tok.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

interface MarkdownMessageProps {
  content: string;
}

/**
 * Zero-dependency, XSS-safe Markdown renderer built strictly from React elements
 * (never uses `dangerouslySetInnerHTML`).
 */
export function MarkdownMessage({ content }: MarkdownMessageProps) {
  const blocks: ReactNode[] = [];
  const fenceRe = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let blockIdx = 0;

  const pushTextSection = (section: string) => {
    const lines = section.split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        i += 1;
        continue;
      }

      if (/^---+$|^\*\*\*+$/.test(trimmed)) {
        blocks.push(
          <hr
            key={`hr-${blockIdx++}`}
            className="my-2.5 border-[var(--border-hairline)]"
          />,
        );
        i += 1;
        continue;
      }

      const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (heading) {
        const level = heading[1].length;
        const cls =
          level === 1
            ? 'mt-3 mb-1 text-[16px] font-semibold tracking-[-0.015em]'
            : level === 2
              ? 'mt-2.5 mb-1 text-[14.5px] font-semibold'
              : 'mt-2 mb-0.5 text-[13.5px] font-semibold';
        blocks.push(
          <div key={`h-${blockIdx++}`} className={cls}>
            {renderInline(heading[2], `h-${blockIdx}`)}
          </div>,
        );
        i += 1;
        continue;
      }

      if (trimmed.startsWith('> ')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('> ')) {
          quoteLines.push(lines[i].trim().slice(2));
          i += 1;
        }
        blocks.push(
          <blockquote
            key={`bq-${blockIdx++}`}
            className="my-1.5 border-l-2 border-[var(--accent)]/60 pl-3 text-[13px] text-[var(--fg-secondary)]"
          >
            {quoteLines.map((ql, qi) => (
              <div key={qi}>{renderInline(ql, `bq-${blockIdx}-${qi}`)}</div>
            ))}
          </blockquote>,
        );
        continue;
      }

      if (/^[-*]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
          i += 1;
        }
        blocks.push(
          <ul
            key={`ul-${blockIdx++}`}
            className="my-1.5 list-disc space-y-0.5 pl-5 text-[13.5px] leading-relaxed"
          >
            {items.map((item, ii) => (
              <li key={ii}>{renderInline(item, `ul-${blockIdx}-${ii}`)}</li>
            ))}
          </ul>,
        );
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i += 1;
        }
        blocks.push(
          <ol
            key={`ol-${blockIdx++}`}
            className="my-1.5 list-decimal space-y-0.5 pl-5 text-[13.5px] leading-relaxed"
          >
            {items.map((item, ii) => (
              <li key={ii}>{renderInline(item, `ol-${blockIdx}-${ii}`)}</li>
            ))}
          </ol>,
        );
        continue;
      }

      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,3}\s+|[-*]\s+|\d+\.\s+|>\s+|---+$|\*\*\*+$)/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i]);
        i += 1;
      }
      blocks.push(
        <p key={`p-${blockIdx++}`} className="my-1 whitespace-pre-wrap leading-relaxed">
          {renderInline(paraLines.join('\n'), `p-${blockIdx}`)}
        </p>,
      );
    }
  };

  while ((match = fenceRe.exec(content)) !== null) {
    if (match.index > lastIndex) {
      pushTextSection(content.slice(lastIndex, match.index));
    }
    blocks.push(
      <CodeBlock
        key={`cb-${blockIdx++}`}
        lang={match[1]}
        code={match[2].replace(/\n$/, '')}
      />,
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < content.length) {
    pushTextSection(content.slice(lastIndex));
  }

  return <div className="space-y-0.5 text-[13.5px]">{blocks}</div>;
}
