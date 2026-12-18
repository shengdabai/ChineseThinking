import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  authorizeAIRequest,
  issueTrialToken,
  TRIAL_COOKIE_NAME,
  verifyTrialToken,
} from "../src/lib/ai-auth.ts";
import {
  createChallengeSubmitHandler,
  createChatPostHandler,
} from "../src/lib/ai-routes.ts";
import {
  challengeInput,
  chatInput,
  clientIp,
  InputError,
  readJson,
} from "../src/lib/api-input.ts";
import { checkRateLimit } from "../src/lib/rate-limit.ts";

const TEST_SECRET = "test-secret-key-at-least-32-chars-long";
const VALID_CHAT_BODY = JSON.stringify({
  messages: [{ role: "user", content: "你好" }],
  level: "beginner",
  scenario: "free",
});
const VALID_CHALLENGE_BODY = JSON.stringify({
  scenario: "Order tea at a cafe",
  userResponse: "我要一杯茶",
  level: "beginner",
});

function makeChatHandler(chatWithAI, options = {}) {
  return createChatPostHandler({
    authorize: (req) => authorizeAIRequest(req, options),
    checkRateLimit,
    clientIp,
    readJson,
    chatInput,
    InputError,
    chatWithAI,
  });
}

function makeChallengeHandler(getChallengeFeedback, options = {}) {
  return createChallengeSubmitHandler({
    authorize: (req) => authorizeAIRequest(req, options),
    checkRateLimit,
    clientIp,
    readJson,
    challengeInput,
    InputError,
    getChallengeFeedback,
  });
}

test("trial tokens verify valid signatures and reject tampered, malformed, or expired tokens", () => {
  const now = 1_700_000_000_000;
  const token = issueTrialToken({
    subject: "tester_01",
    ttlSeconds: 300,
    secret: TEST_SECRET,
    now,
  });

  const valid = verifyTrialToken(token, { secret: TEST_SECRET, now: now + 100_000 });
  assert.deepEqual(valid, { subject: "tester_01", exp: Math.floor(now / 1000) + 300 });

  // Expired at exact boundary and beyond
  assert.equal(verifyTrialToken(token, { secret: TEST_SECRET, now: now + 300_000 }), null);
  assert.equal(verifyTrialToken(token, { secret: TEST_SECRET, now: now + 301_000 }), null);

  // Wrong secret
  assert.equal(verifyTrialToken(token, { secret: "another-secret-key-at-least-32-chars", now }), null);

  // Tampered payload or signature
  const parts = token.split(".");
  assert.equal(
    verifyTrialToken(`${parts[0]}.${parts[1]}.tester_02.${parts[3]}`, { secret: TEST_SECRET, now }),
    null
  );
  assert.equal(
    verifyTrialToken(`${parts[0]}.${parts[1]}.${parts[2]}.${"0".repeat(64)}`, { secret: TEST_SECRET, now }),
    null
  );

  // Malformed tokens
  for (const bad of ["", "v1", "v1.notanumber.sub.sig", "v2.9999999999.sub." + "a".repeat(64)]) {
    assert.equal(verifyTrialToken(bad, { secret: TEST_SECRET, now }), null);
  }
});

test("chat route rejects missing, invalid, expired, and unconfigured credentials with zero model calls", async () => {
  let modelCalls = 0;
  const chatSpy = async () => {
    modelCalls++;
    return new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"text":"你好"}\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });
  };

  const now = 1_700_000_000_000;
  const handler = makeChatHandler(chatSpy, { secret: TEST_SECRET, now: () => now });

  // 1. Missing credentials -> 401
  const resMissing = await handler(
    new Request("https://example.test/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: VALID_CHAT_BODY,
    })
  );
  assert.equal(resMissing.status, 401);
  assert.equal(modelCalls, 0);

  // 2. Invalid Bearer token -> 401
  const resInvalid = await handler(
    new Request("https://example.test/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer invalid.token.value.here",
      },
      body: VALID_CHAT_BODY,
    })
  );
  assert.equal(resInvalid.status, 401);
  assert.equal(modelCalls, 0);

  // 3. Expired trial token -> 401
  const expiredToken = issueTrialToken({
    subject: "expired-user",
    ttlSeconds: 60,
    secret: TEST_SECRET,
    now: now - 120_000,
  });
  const resExpired = await handler(
    new Request("https://example.test/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${expiredToken}`,
      },
      body: VALID_CHAT_BODY,
    })
  );
  assert.equal(resExpired.status, 401);
  assert.equal(modelCalls, 0);

  // 4. Fail-closed when server has neither secret nor Supabase verifier configured -> 401/403
  const unconfiguredHandler = makeChatHandler(chatSpy, { secret: "", verifySupabaseUser: null });
  const resUnconfigured = await unconfiguredHandler(
    new Request("https://example.test/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${expiredToken}`,
      },
      body: VALID_CHAT_BODY,
    })
  );
  assert.ok(resUnconfigured.status === 401 || resUnconfigured.status === 403);
  assert.equal(modelCalls, 0);
});

test("challenge submit route rejects missing, invalid, and expired credentials with zero model calls", async () => {
  let modelCalls = 0;
  const feedbackSpy = async () => {
    modelCalls++;
    return "很好！";
  };

  const now = 1_700_000_000_000;
  const handler = makeChallengeHandler(feedbackSpy, { secret: TEST_SECRET, now: () => now });

  // 1. Missing credentials -> 401
  const resMissing = await handler(
    new Request("https://example.test/api/challenge/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: VALID_CHALLENGE_BODY,
    })
  );
  assert.equal(resMissing.status, 401);
  assert.equal(modelCalls, 0);

  // 2. Invalid cookie -> 401
  const resInvalidCookie = await handler(
    new Request("https://example.test/api/challenge/submit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `${TRIAL_COOKIE_NAME}=bad-cookie-token`,
      },
      body: VALID_CHALLENGE_BODY,
    })
  );
  assert.equal(resInvalidCookie.status, 401);
  assert.equal(modelCalls, 0);

  // 3. Unconfigured server -> 401/403
  const unconfiguredHandler = makeChallengeHandler(feedbackSpy, { secret: "", verifySupabaseUser: null });
  const resUnconfigured = await unconfiguredHandler(
    new Request("https://example.test/api/challenge/submit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer anything",
      },
      body: VALID_CHALLENGE_BODY,
    })
  );
  assert.ok(resUnconfigured.status === 401 || resUnconfigured.status === 403);
  assert.equal(modelCalls, 0);
});

test("both AI routes allow valid trial tokens (Bearer or Cookie) and verified Supabase sessions", async () => {
  const now = 1_700_000_000_000;
  const validToken = issueTrialToken({
    subject: "pilot_user",
    ttlSeconds: 3600,
    secret: TEST_SECRET,
    now,
  });

  let chatCalls = 0;
  const chatHandler = makeChatHandler(
    async () => {
      chatCalls++;
      return new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"text":"你好"}\n\ndata: [DONE]\n\n'));
          controller.close();
        },
      });
    },
    { secret: TEST_SECRET, now: () => now }
  );

  // Bearer trial token on /api/chat
  const chatBearerRes = await chatHandler(
    new Request("https://example.test/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${validToken}`,
      },
      body: VALID_CHAT_BODY,
    })
  );
  assert.equal(chatBearerRes.status, 200);
  assert.equal(chatCalls, 1);

  // Cookie trial token on /api/challenge/submit
  let challengeCalls = 0;
  const challengeHandler = makeChallengeHandler(
    async () => {
      challengeCalls++;
      return "【评价】Great job!";
    },
    { secret: TEST_SECRET, now: () => now }
  );

  const challengeCookieRes = await challengeHandler(
    new Request("https://example.test/api/challenge/submit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `other=1; ${TRIAL_COOKIE_NAME}=${encodeURIComponent(validToken)}`,
      },
      body: VALID_CHALLENGE_BODY,
    })
  );
  assert.equal(challengeCookieRes.status, 200);
  assert.deepEqual(await challengeCookieRes.json(), { feedback: "【评价】Great job!" });
  assert.equal(challengeCalls, 1);

  // Supabase verified session Bearer token
  let supabaseCalls = 0;
  const supabaseHandler = makeChallengeHandler(
    async () => {
      supabaseCalls++;
      return "【评价】Nice!";
    },
    {
      secret: "",
      verifySupabaseUser: async (token) => (token === "sb-valid-jwt" ? { id: "user-123" } : null),
    }
  );

  const sbBad = await supabaseHandler(
    new Request("https://example.test/api/challenge/submit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer sb-invalid-jwt",
      },
      body: VALID_CHALLENGE_BODY,
    })
  );
  assert.equal(sbBad.status, 401);
  assert.equal(supabaseCalls, 0);

  const sbOk = await supabaseHandler(
    new Request("https://example.test/api/challenge/submit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer sb-valid-jwt",
      },
      body: VALID_CHALLENGE_BODY,
    })
  );
  assert.equal(sbOk.status, 200);
  assert.equal(supabaseCalls, 1);
});

test("Next.js API route entrypoints wire both AI endpoints through the authenticated handlers", () => {
  const chatRoute = readFileSync(new URL("../src/app/api/chat/route.ts", import.meta.url), "utf8");
  const challengeRoute = readFileSync(
    new URL("../src/app/api/challenge/submit/route.ts", import.meta.url),
    "utf8"
  );
  assert.match(chatRoute, /createChatPostHandler/);
  assert.match(chatRoute, /authorizeAIRequest/);
  assert.match(challengeRoute, /createChallengeSubmitHandler/);
  assert.match(challengeRoute, /authorizeAIRequest/);
});
