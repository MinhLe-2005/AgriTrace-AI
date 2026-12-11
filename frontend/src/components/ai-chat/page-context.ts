export interface WebPageContext {
  url: string;
  title: string;
  headings: string[];
  visibleText: string;
}

const MAX_HEADINGS = 6;
const MAX_VISIBLE_TEXT_CHARS = 2800;

const RESTRICTED_ROUTE_PREFIXES = [
  "/dashboard/admin",
  "/dashboard/farmer",
  "/dashboard/warehouse",
  "/dashboard/distributor",
  "/dashboard/customer",
  "/login",
  "/register",
  "/forgot-password",
  "/profile",
  "/account",
  "/checkout",
];

const SAFE_QUERY_KEYS = new Set(["search", "q", "category", "tab", "page", "sort", "cert", "lot"]);

function sanitizeSafeUrl(pathname: string, search: string): string {
  if (!search) return pathname;
  try {
    const params = new URLSearchParams(search);
    const safe = new URLSearchParams();
    params.forEach((value, key) => {
      if (SAFE_QUERY_KEYS.has(key.toLowerCase())) {
        safe.set(key, value);
      }
    });
    const qs = safe.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  } catch {
    return pathname;
  }
}

function redactSensitiveText(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:\+?84|0)[35789]\d{8}\b/g, "[sđt]");
}

/**
 * Safely captures a sanitized snapshot of what the customer currently sees on public storefront pages
 * (route, page title, headings, and rendered storefront cards/content). Never scrapes internal staff
 * dashboards, auth screens, checkout forms, input values, or personal contact identifiers.
 */
export function collectLiveWebPageContext(): WebPageContext | undefined {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return undefined;
  }

  try {
    const pathname = window.location.pathname || "/";
    const url = sanitizeSafeUrl(pathname, window.location.search);
    const title = document.title || "AgriTrace";

    const isRestrictedRoute = RESTRICTED_ROUTE_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );
    if (isRestrictedRoute) {
      return {
        url: pathname,
        title,
        headings: [],
        visibleText: "",
      };
    }

    const sourceRoot = (document.querySelector("main") as HTMLElement | null) || document.body;
    const cloned = sourceRoot.cloneNode(true) as HTMLElement;

    // Exclude the AI widget itself, nav/footer chrome, scripts, SVGs, private containers, and inputs
    cloned
      .querySelectorAll(
        '[data-ai-chat-widget="true"], [data-sensitive="true"], [data-private="true"], script, style, noscript, svg, header, nav, footer, input, textarea, select, [hidden], [aria-hidden="true"]'
      )
      .forEach((node) => node.remove());

    const headings: string[] = [];
    cloned.querySelectorAll("h1, h2, h3").forEach((el) => {
      if (headings.length >= MAX_HEADINGS) return;
      const text = redactSensitiveText((el.textContent || "").replace(/\s+/g, " ").trim());
      if (text && !headings.includes(text)) {
        headings.push(text.slice(0, 120));
      }
    });

    const rawText = redactSensitiveText(
      (cloned.textContent || "")
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n+/g, "\n")
        .trim()
    );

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
      url: window.location.pathname || "/",
      title: document.title || "AgriTrace",
      headings: [],
      visibleText: "",
    };
  }
}
