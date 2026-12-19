import { createHash } from "node:crypto";

export function signingTokenHash(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function signingTokenFromRequest(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{40,128})$/.exec(authorization);
  return match?.[1] ?? null;
}

export function signingLinkHeaders() {
  return {
    "Cache-Control": "private, no-store, max-age=0",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
}
