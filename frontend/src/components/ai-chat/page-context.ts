export interface WebPageContext {
  url: string;
  title: string;
  headings: string[];
  visibleText: string;
}

const MAX_HEADINGS = 6;
const MAX_VISIBLE_TEXT_CHARS = 2800;

/**
 * Safely captures a sanitized snapshot of what the customer currently sees on the webpage
 * (route, page title, headings, and rendered storefront cards/content), excluding chat widget UI
 * and form input controls so credentials or private fields are never forwarded.
 */
export function collectLiveWebPageContext(): WebPageContext | undefined {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return undefined;
  }

  try {
    const url = `${window.location.pathname}${window.location.search}`;
    const title = document.title || "AgriTrace";

    const sourceRoot = (document.querySelector("main") as HTMLElement | null) || document.body;
    const cloned = sourceRoot.cloneNode(true) as HTMLElement;

    // Exclude the AI widget itself, nav/footer chrome, scripts, SVGs, and interactive input values
    cloned
      .querySelectorAll(
        '[data-ai-chat-widget="true"], script, style, noscript, svg, header, nav, footer, input, textarea, select, [hidden], [aria-hidden="true"]'
      )
      .forEach((node) => node.remove());

    const headings: string[] = [];
    cloned.querySelectorAll("h1, h2, h3").forEach((el) => {
      if (headings.length >= MAX_HEADINGS) return;
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (text && !headings.includes(text)) {
        headings.push(text.slice(0, 120));
      }
    });

    const rawText = (cloned.textContent || "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n")
      .trim();

    const compactLines: string[] = [];
    let totalLen = 0;
    for (const line of rawText.split("\n")) {
      const cleaned = line.trim();
      if (!cleaned) continue;
      if (totalLen + cleaned.length + 1 > MAX_VISIBLE_TEXT_CHARS) {
        const remaining = MAX_VISIBLE_TEXT_CHARS - totalLen;
        if (remaining > 20) {
          compactLines.push(cleaned.slice(0, remaining) + "...");
        }
        break;
      }
      compactLines.push(cleaned);
      totalLen += cleaned.length + 1;
    }

    return {
      url,
      title,
      headings,
      visibleText: compactLines.join("\n"),
    };
  } catch {
    return {
      url: `${window.location.pathname}${window.location.search}`,
      title: document.title || "AgriTrace",
      headings: [],
      visibleText: "",
    };
  }
}
