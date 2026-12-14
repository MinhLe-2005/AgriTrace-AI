import { NextRequest } from "next/server";
import { resolveBackendApiBase } from "@/lib/ai-server";

export const dynamic = "force-dynamic";

async function proxyToBackend(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const base = resolveBackendApiBase().replace(/\/$/, "");
  const targetUrl = `${base}/${path.join("/")}${req.nextUrl.search}`;

  const headers = new Headers();
  const forwardHeaders = [
    "authorization",
    "content-type",
    "accept",
    "cookie",
    "x-requested-with",
    "x-client-id",
  ];
  for (const key of forwardHeaders) {
    const value = req.headers.get(key);
    if (value) headers.set(key, value);
  }
  if (base.includes("ngrok")) {
    headers.set("ngrok-skip-browser-warning", "true");
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const bodyBuffer = hasBody ? await req.arrayBuffer() : undefined;

  const upstream = await fetch(targetUrl, {
    method,
    headers,
    body:
      hasBody && bodyBuffer && bodyBuffer.byteLength > 0
        ? bodyBuffer
        : undefined,
    redirect: "manual",
  });

  const respHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      lower !== "content-encoding" &&
      lower !== "transfer-encoding" &&
      lower !== "connection"
    ) {
      respHeaders.set(key, value);
    }
  });

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: respHeaders,
  });
}

export {
  proxyToBackend as GET,
  proxyToBackend as POST,
  proxyToBackend as PUT,
  proxyToBackend as PATCH,
  proxyToBackend as DELETE,
  proxyToBackend as HEAD,
  proxyToBackend as OPTIONS,
};
