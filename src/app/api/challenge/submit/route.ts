import { NextRequest } from "next/server";
import { getChallengeFeedback } from "@/lib/ai";
import { authorizeAIRequest } from "@/lib/ai-auth";
import { createChallengeSubmitHandler } from "@/lib/ai-routes";
import { challengeInput, clientIp, InputError, readJson } from "@/lib/api-input";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSupabaseServerConfigured, verifySupabaseAccessToken } from "@/lib/supabase";

const handleChallengeSubmitPost = createChallengeSubmitHandler({
  authorize: (req) =>
    authorizeAIRequest(req, {
      verifySupabaseUser: isSupabaseServerConfigured() ? verifySupabaseAccessToken : null,
    }),
  checkRateLimit,
  clientIp,
  readJson,
  challengeInput,
  InputError,
  getChallengeFeedback,
});

export async function POST(request: NextRequest) {
  return handleChallengeSubmitPost(request);
}
