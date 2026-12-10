import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Terms from "@/pages/Terms";
import Privacy from "@/pages/Privacy";
import termsSource from "@/content/terms.md?raw";
import privacySource from "@/content/privacy.md?raw";

const OPERATOR = "Jared Ganem, sole proprietor, d/b/a [TRADE NAME]";
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Every piece of visible text in a source document, with only the markup characters removed. */
function visiblePieces(source: string): string[] {
  const pieces: string[] = [];
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line || /^\|[\s:|-]+\|$/.test(line)) continue;
    const text = line.replace(/^#{1,2} /, "").replace(/^- /, "").replace(/\*\*/g, "");
    if (text.startsWith("|")) pieces.push(...text.split("|").map((c) => c.trim()).filter(Boolean));
    else pieces.push(text);
  }
  return pieces.map(squash);
}

function renderPage(page: JSX.Element): string {
  const { container } = render(<MemoryRouter>{page}</MemoryRouter>);
  return squash(container.textContent ?? "");
}

describe("legal pages", () => {
  it("Terms shows every placeholder and the operator line", () => {
    const text = renderPage(<Terms />);
    for (const s of ["[EFFECTIVE DATE]", "[SUPPORT EMAIL]", "[BUSINESS MAILING ADDRESS]", "[TRADE NAME]", "[FOUNDERS ACCESS DESCRIPTION]", OPERATOR]) {
      expect(text).toContain(s);
    }
    expect(screen.getByRole("link", { name: /Back to App/ })).toHaveAttribute("href", "/");
    expect(text).not.toContain("February 18, 2026");
  });

  it("Privacy shows every placeholder and the operator line", () => {
    const text = renderPage(<Privacy />);
    for (const s of ["[EFFECTIVE DATE]", "[SUPPORT EMAIL]", "[BUSINESS MAILING ADDRESS]", "[TRADE NAME]", "[EMAIL PROVIDER]", OPERATOR]) {
      expect(text).toContain(s);
    }
    expect(screen.getByRole("link", { name: /Back to App/ })).toHaveAttribute("href", "/");
    expect(text).not.toContain("February 18, 2026");
  });

  it.each([
    ["Terms", <Terms key="t" />, termsSource],
    ["Privacy", <Privacy key="p" />, privacySource],
  ] as const)("%s puts every line of the source document on screen", (_name, page, source) => {
    const text = renderPage(page);
    const pieces = visiblePieces(source);
    expect(pieces.length).toBeGreaterThan(80);
    for (const piece of pieces) expect(text).toContain(piece);
  });

  it("renders headings, a table with a header row, numbered items and a link", () => {
    const { container } = render(<MemoryRouter><Privacy /></MemoryRouter>);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelectorAll("h2")).toHaveLength(14);
    expect(Array.from(container.querySelectorAll("th")).map((th) => th.textContent)).toEqual(["Provider type", "What they do", "Provider"]);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(8);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector('a[href="https://identitybydesign.app"]')).not.toBeNull();
    expect(container.textContent).not.toContain("**");
  });

  it("renders the indented AI processing sub-list as nested list items with no dash text", () => {
    const { container } = render(<MemoryRouter><Privacy /></MemoryRouter>);
    const nested = Array.from(container.querySelectorAll("ul > li > ul > li"));
    expect(nested.map((li) => squash(li.textContent ?? ""))).toEqual([
      "AI clip naming: sends the clip's audio so the AI can name it.",
      "AI track builder and personalization: send the goals and intake answers you enter, and clip names, not your audio.",
      "Admin-only trends tool: sends stored transcripts for analysis.",
    ]);
    expect(nested[0].parentElement?.parentElement?.textContent).toContain("AI processing.");
    expect(container.querySelectorAll("p ul, p li")).toHaveLength(0);
    for (const el of Array.from(container.querySelectorAll("li, p"))) {
      expect(el.textContent ?? "").not.toMatch(/(^|\s)- /);
    }
  });
});
