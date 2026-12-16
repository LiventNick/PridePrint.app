// Fetches a remote image on behalf of the Button Printer so the browser
// isn't blocked by CORS. Only the app itself calls this (same origin),
// so no CORS headers are sent, and only images are passed back.

const MAX_BYTES = 20 * 1024 * 1024; // 20 MB

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const targetParam = url.searchParams.get("url");

  if (!targetParam) {
    return new Response("Missing url parameter", { status: 400 });
  }

  let target;
  try {
    target = new URL(targetParam);
  } catch {
    return new Response("Invalid url parameter", { status: 400 });
  }

  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return new Response("Only http and https URLs are allowed", { status: 400 });
  }

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      headers: {
        "User-Agent": "PridePrintProxy/1.0",
        "Accept": "image/*",
      },
    });
  } catch {
    return new Response("Failed to fetch image", { status: 502 });
  }

  if (!upstream.ok) {
    return new Response("Failed to fetch image", { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("image/")) {
    return new Response("URL did not return an image", { status: 415 });
  }

  const contentLength = Number(upstream.headers.get("content-length") || 0);
  if (contentLength > MAX_BYTES) {
    return new Response("Image is too large", { status: 413 });
  }

  // Build a fresh response so none of the remote site's headers
  // (cookies etc.) are passed through to our domain.
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      // Stops a proxied SVG from running scripts if opened directly on our domain
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
