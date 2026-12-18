import type { AIAuthResult } from "./ai-auth";
import type { ChatMessage, UserLevel } from "./types";

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
}

interface HttpErrorLike extends Error {
  status: number;
}

export interface ChatRouteDeps {
  authorize: (request: Request) => Promise<AIAuthResult>;
  checkRateLimit: (key: string, maxRequests: number, windowMs: number) => RateLimitResult;
  clientIp: (headers: Headers) => string;
  readJson: (request: Request) => Promise<Record<string, unknown>>;
  chatInput: (body: Record<string, unknown>) => {
    messages: Pick<ChatMessage, "role" | "content">[];
    level: UserLevel;
    scenario: string;
  };
  InputError: new (message: string, status?: number) => HttpErrorLike;
  chatWithAI: (
    messages: Pick<ChatMessage, "role" | "content">[],
    level: UserLevel,
    scenario: string
  ) => Promise<ReadableStream>;
}

export interface ChallengeSubmitRouteDeps {
  authorize: (request: Request) => Promise<AIAuthResult>;
  checkRateLimit: (key: string, maxRequests: number, windowMs: number) => RateLimitResult;
  clientIp: (headers: Headers) => string;
  readJson: (request: Request) => Promise<Record<string, unknown>>;
  challengeInput: (body: Record<string, unknown>) => {
    scenario: string;
    userResponse: string;
    level: UserLevel;
  };
  InputError: new (message: string, status?: number) => HttpErrorLike;
  getChallengeFeedback: (
    scenario: string,
    userResponse: string,
    level: UserLevel
  ) => Promise<string>;
}

export function createChatPostHandler(deps: ChatRouteDeps) {
  return async function POST(request: Request): Promise<Response> {
    try {
      const ip = deps.clientIp(request.headers);

      // Rate limit: 30 requests per minute per IP
      const { allowed } = deps.checkRateLimit(`chat:${ip}`, 30, 60000);
      if (!allowed) {
        return Response.json(
          { error: "Too many requests. Please wait a moment." },
          { status: 429, headers: { "Retry-After": "60" } }
        );
      }

      // Fail-closed access verification before quota consumption or model calls
      const auth = await deps.authorize(request);
      if (!auth.ok) {
        return Response.json({ error: auth.error }, { status: auth.status });
      }

      // Server-side daily entitlement check (prevents localStorage bypass)
      const dailyKey = `daily:${auth.actorId}:${ip}:${new Date().toISOString().split("T")[0]}`;
      const { allowed: dailyAllowed } = deps.checkRateLimit(dailyKey, 50, 86400000);
      if (!dailyAllowed) {
        return Response.json(
          { error: "Daily free limit reached. Upgrade to Pro for unlimited access.", upgrade: true },
          { status: 402 }
        );
      }

      const { messages, level, scenario } = deps.chatInput(await deps.readJson(request));

      const stream = await deps.chatWithAI(messages, level, scenario);

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    } catch (error) {
      if (error instanceof deps.InputError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      console.error("Chat API request failed");
      return Response.json(
        { error: "Failed to get AI response. Please try again." },
        { status: 500 }
      );
    }
  };
}

export function createChallengeSubmitHandler(deps: ChallengeSubmitRouteDeps) {
  return async function POST(request: Request): Promise<Response> {
    try {
      // Rate limit: 20 requests per minute per IP
      const ip = deps.clientIp(request.headers);
      const { allowed } = deps.checkRateLimit(`challenge:${ip}`, 20, 60000);
      if (!allowed) {
        return Response.json(
          { error: "Too many requests. Please wait a moment." },
          { status: 429, headers: { "Retry-After": "60" } }
        );
      }

      // Fail-closed access verification before model calls
      const auth = await deps.authorize(request);
      if (!auth.ok) {
        return Response.json({ error: auth.error }, { status: auth.status });
      }

      const { scenario, userResponse, level } = deps.challengeInput(await deps.readJson(request));

      const feedback = await deps.getChallengeFeedback(scenario, userResponse, level);

      return Response.json({ feedback });
    } catch (error) {
      if (error instanceof deps.InputError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      console.error("Challenge submit request failed");
      return Response.json(
        { error: "Failed to evaluate response. Please try again." },
        { status: 500 }
      );
    }
  };
}
