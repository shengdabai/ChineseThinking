import { createHmac, timingSafeEqual } from "node:crypto";

export const TRIAL_COOKIE_NAME = "ct_trial_token";

const TOKEN_VERSION = "v1";
const MIN_SECRET_LENGTH = 16;
const SUBJECT_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SIGNATURE_RE = /^[0-9a-f]{64}$/;

export interface VerifiedTrialToken {
  subject: string;
  exp: number;
}

export interface AIAuthSuccess {
  ok: true;
  actorId: string;
  method: "trial_token" | "supabase";
}

export interface AIAuthFailure {
  ok: false;
  status: 401 | 403;
  error: string;
}

export type AIAuthResult = AIAuthSuccess | AIAuthFailure;

export interface AIAuthOptions {
  secret?: string | null;
  now?: () => number;
  verifySupabaseUser?: ((token: string) => Promise<{ id: string } | null>) | null;
}

function normalizedSecret(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length >= MIN_SECRET_LENGTH ? trimmed : null;
}

function signPayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function issueTrialToken(params: {
  subject: string;
  ttlSeconds: number;
  secret?: string;
  now?: number;
}): string {
  const secret = normalizedSecret(params.secret ?? process.env.AI_ACCESS_SECRET);
  if (!secret) {
    throw new Error(`AI_ACCESS_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  if (!SUBJECT_RE.test(params.subject)) {
    throw new Error("Invalid trial token subject");
  }
  if (!Number.isFinite(params.ttlSeconds) || params.ttlSeconds <= 0) {
    throw new Error("ttlSeconds must be a positive number");
  }
  const nowMs = params.now ?? Date.now();
  const exp = Math.floor(nowMs / 1000) + Math.floor(params.ttlSeconds);
  const payload = `${TOKEN_VERSION}.${exp}.${params.subject}`;
  const signature = signPayload(payload, secret);
  return `${payload}.${signature}`;
}

export function verifyTrialToken(
  token: string,
  options: { secret?: string | null; now?: number } = {}
): VerifiedTrialToken | null {
  const secret = normalizedSecret(
    options.secret !== undefined ? options.secret : process.env.AI_ACCESS_SECRET
  );
  if (!secret || typeof token !== "string") return null;

  const parts = token.split(".");
  if (parts.length !== 4) return null;

  const [version, expRaw, subject, signature] = parts;
  if (version !== TOKEN_VERSION) return null;
  if (!/^\d{1,12}$/.test(expRaw)) return null;
  if (!SUBJECT_RE.test(subject)) return null;
  if (!SIGNATURE_RE.test(signature)) return null;

  const exp = Number(expRaw);
  const nowSec = Math.floor((options.now ?? Date.now()) / 1000);
  if (!Number.isSafeInteger(exp) || exp <= nowSec) return null;

  const payload = `${version}.${expRaw}.${subject}`;
  const expected = signPayload(payload, secret);
  const actualBuf = Buffer.from(signature, "hex");
  const expectedBuf = Buffer.from(expected, "hex");
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(actualBuf, expectedBuf)) return null;

  return { subject, exp };
}

function extractBearerToken(headers: Headers): string | null {
  const header = headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

function extractCookieToken(headers: Headers, cookieName: string): string | null {
  const cookieHeader = headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name !== cookieName) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return null;
    }
  }
  return null;
}

export async function authorizeAIRequest(
  request: Request,
  options: AIAuthOptions = {}
): Promise<AIAuthResult> {
  const bearerToken = extractBearerToken(request.headers);
  const cookieToken = extractCookieToken(request.headers, TRIAL_COOKIE_NAME);
  const token = bearerToken ?? cookieToken;

  if (!token) {
    return {
      ok: false,
      status: 401,
      error: "Authentication required to access AI endpoints.",
    };
  }

  const secret = normalizedSecret(
    options.secret !== undefined ? options.secret : process.env.AI_ACCESS_SECRET
  );
  const nowMs = options.now ? options.now() : Date.now();

  if (secret) {
    const verifiedTrial = verifyTrialToken(token, { secret, now: nowMs });
    if (verifiedTrial) {
      return {
        ok: true,
        actorId: `trial:${verifiedTrial.subject}`,
        method: "trial_token",
      };
    }
  }

  const verifySupabase = options.verifySupabaseUser ?? null;
  if (bearerToken && verifySupabase) {
    try {
      const user = await verifySupabase(bearerToken);
      if (user && typeof user.id === "string" && user.id.trim()) {
        return {
          ok: true,
          actorId: `user:${user.id.trim()}`,
          method: "supabase",
        };
      }
    } catch {
      return {
        ok: false,
        status: 401,
        error: "Invalid or expired access credential.",
      };
    }
  }

  if (!secret && !verifySupabase) {
    return {
      ok: false,
      status: 403,
      error: "AI access is not enabled on this server.",
    };
  }

  return {
    ok: false,
    status: 401,
    error: "Invalid or expired access credential.",
  };
}
