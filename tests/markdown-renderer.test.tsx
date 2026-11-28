import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownRenderer, normalizeMathMarkdown } from "@/components/markdown-renderer";

const EXAMPLE_A = `# Registration Performance

## Overview

Registrations currently stand at **2,800**, with **2,050 verified attendees**.

## Key findings

1. Student Referrals have the lowest CAC at ₹69.09.
2. College Partnerships deliver 385 verified attendees.
3. Paid Social has a relatively high CAC of ₹273.53.

## Campaign comparison

| Campaign | Spend | Verified | CAC |
|---|---:|---:|---:|
| Student Referrals | ₹19,000 | 275 | ₹69.09 |
| College Partnerships | ₹31,000 | 385 | ₹80.52 |
| Paid Social | ₹93,000 | 340 | ₹273.53 |

**Recommendation:** Investigate Paid Social and Creator Partners before increasing their budgets.`;

const EXAMPLE_B = String.raw`Inline: The conversion rate is calculated as \(CR = \frac{\text{Conversions}}{\text{Visitors}} \times 100\).

Display:

\[
CAC = \frac{\text{Total Marketing Spend}}{\text{Verified Attendees}}
\]

Also test:

\[
\sum_{i=1}^{n} x_i
\]

\[
\begin{bmatrix}
1 & 2 \\
3 & 4
\end{bmatrix}
\]`;

const EXAMPLE_C = String.raw`Here is a **bold** and *italic* summary with an inline formula $E = mc^2$.

- Primary findings
  - Sub-item with currency: budget between $2,000 and $5,000, or ₹2,000 per day
  - Sub-item with [OpenRouter Docs](https://openrouter.ai/docs/quickstart)

| Metric | Value |
|---|---:|
| Budget | $2,000 |
| Spend | ₹2,000 |

$$
\frac{a+b}{c} = x
$$

${"```"}sql
SELECT campaign_id, SUM(spend) FROM marketing GROUP BY campaign_id;
${"```"}`;

describe("MarkdownRenderer", () => {
  it("renders Example A (headings, bold, ordered list, aligned table)", () => {
    const html = renderToStaticMarkup(<MarkdownRenderer content={EXAMPLE_A} />);
    expect(html).toContain("<h1");
    expect(html).toContain("Registration Performance");
    expect(html).toContain("<h2");
    expect(html).toContain("<strong");
    expect(html).toContain("2,800");
    expect(html).toContain("<ol");
    expect(html).toContain("<table");
    expect(html).toContain("Student Referrals");
    expect(html).toContain("text-align:right");
    expect(html).not.toContain("**Recommendation:**");
  });

  it("renders Example B (inline & display LaTeX, summation, matrix via KaTeX)", () => {
    const html = renderToStaticMarkup(<MarkdownRenderer content={EXAMPLE_B} />);
    expect(html).toContain('class="katex"');
    expect(html).toContain('class="katex-display"');
    expect(html).toContain("Conversions");
    expect(html).toContain("Total Marketing Spend");
    expect(html).not.toContain("\\[");
    expect(html).not.toContain("\\(");
  });

  it("renders Example C (mixed content, code blocks, links, and keeps currency out of KaTeX)", () => {
    const html = renderToStaticMarkup(<MarkdownRenderer content={EXAMPLE_C} />);
    expect(html).toContain("<strong");
    expect(html).toContain("<em");
    expect(html).toContain("<ul");
    expect(html).toContain("<table");
    expect(html).toContain('class="katex"');
    expect(html).toContain('class="katex-display"');
    expect(html).toContain("<pre");
    expect(html).toContain("hljs");
    expect(html).toContain("$2,000");
    expect(html).toContain("$5,000");
    expect(html).toContain("₹2,000");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');

    // Currency normalization must escape standalone $2,000 without touching code blocks
    const normalized = normalizeMathMarkdown("Spend between $2,000 and $5,000. `$2,000`");
    expect(normalized).toContain("\\$2,000");
    expect(normalized).toContain("\\$5,000");
    expect(normalized).toContain("`$2,000`");
  });

  it("handles invalid LaTeX gracefully and sanitizes unsafe HTML/links", () => {
    const invalidMath = "Broken math: $\\nonexistentcommand{abc}$ and safe text.";
    const mathHtml = renderToStaticMarkup(<MarkdownRenderer content={invalidMath} />);
    expect(mathHtml).toContain("safe text.");

    const unsafe = `<script>alert(1)</script>\n\n[Click](javascript:alert(1))`;
    const safeHtml = renderToStaticMarkup(<MarkdownRenderer content={unsafe} />);
    expect(safeHtml).not.toContain("<script>");
    expect(safeHtml).not.toContain('href="javascript:');
  });
});
