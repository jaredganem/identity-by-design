import { Fragment, type ReactNode } from "react";

/**
 * Tiny renderer for the legal documents in src/content. Supports exactly:
 * "# " h1, "## " h2, paragraphs, "- " bullets (indented ones nest), "1. " numbered items, a pipe table
 * with a header row, **bold**, and bare URLs as links. Text is shown as written.
 */
const URL_RE = /(https?:\/\/[^\s<>()]*[^\s<>().,;:!?"'])/g;
const BOLD_RE = /(\*\*[^*]+\*\*)/g;

function inline(text: string): ReactNode[] {
  return text.split(BOLD_RE).map((part, i) => {
    const bold = part.length > 4 && part.startsWith("**") && part.endsWith("**");
    const nodes = (bold ? part.slice(2, -2) : part).split(URL_RE).map((piece, j) =>
      j % 2 === 1 ? (
        <a key={j} href={piece} className="text-primary hover:underline" target="_blank" rel="noopener noreferrer">
          {piece}
        </a>
      ) : (
        piece
      ),
    );
    return bold ? (
      <strong key={i} className="text-foreground font-semibold">{nodes}</strong>
    ) : (
      <Fragment key={i}>{nodes}</Fragment>
    );
  });
}

const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

function block(lines: string[], key: number): ReactNode {
  const first = lines[0];
  if (lines.length === 1 && first.startsWith("## ")) {
    return <h2 key={key} className="text-lg font-display text-foreground pt-2">{inline(first.slice(3))}</h2>;
  }
  if (lines.length === 1 && first.startsWith("# ")) {
    return <h1 key={key} className="font-display text-3xl text-foreground">{inline(first.slice(2))}</h1>;
  }
  if (lines.every((l) => /^\s*- /.test(l))) {
    // Items indented by two or more spaces nest under the item above them.
    const items: { text: string; children: string[] }[] = [];
    for (const l of lines) {
      const text = l.replace(/^\s*- /, "");
      if (/^\s{2,}/.test(l) && items.length > 0) items[items.length - 1].children.push(text);
      else items.push({ text, children: [] });
    }
    return (
      <ul key={key} className="list-disc pl-6 space-y-1">
        {items.map((item, i) => (
          <li key={i}>
            {inline(item.text)}
            {item.children.length > 0 && (
              <ul className="list-disc pl-6 mt-1 space-y-1">
                {item.children.map((c, j) => <li key={j}>{inline(c)}</li>)}
              </ul>
            )}
          </li>
        ))}
      </ul>
    );
  }
  if (lines.every((l) => /^\d+\. /.test(l))) {
    return (
      <ol key={key} className="space-y-1">
        {lines.map((l, i) => <li key={i}>{inline(l)}</li>)}
      </ol>
    );
  }
  if (lines.length >= 2 && lines.every((l) => l.startsWith("|")) && /^\|[\s:|-]+\|$/.test(lines[1].trim())) {
    return (
      <div key={key} className="overflow-x-auto">
        <table className="w-full text-left border border-border">
          <thead>
            <tr>
              {cells(first).map((c, i) => (
                <th key={i} className="border border-border px-3 py-2 text-foreground font-semibold">{inline(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.slice(2).map((row, r) => (
              <tr key={r}>
                {cells(row).map((c, i) => <td key={i} className="border border-border px-3 py-2 align-top">{inline(c)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <p key={key}>
      {lines.map((l, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {inline(l)}
        </Fragment>
      ))}
    </p>
  );
}

const LegalDocument = ({ source }: { source: string }) => {
  const blocks = source
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").filter((l) => l.trim() !== ""))
    .filter((b) => b.length > 0);
  return (
    <div className="space-y-4 text-sm text-muted-foreground leading-relaxed normal-case tracking-normal">
      {blocks.map((b, i) => block(b, i))}
    </div>
  );
};

export default LegalDocument;
