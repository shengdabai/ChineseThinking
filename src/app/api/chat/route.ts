import { NextRequest } from "next/server";
import { chatWithAI } from "@/lib/ai";
import { authorizeAIRequest } from "@/lib/ai-auth";
import { createChatPostHandler } from "@/lib/ai-routes";
import { chatInput, clientIp, InputError, readJson } from "@/lib/api-input";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSupabaseServerConfigured, verifySupabaseAccessToken } from "@/lib/supabase";

const handleChatPost = createChatPostHandler({
  authorize: (req) =>
    authorizeAIRequest(req, {
      verifySupabaseUser: isSupabaseServerConfigured() ? verifySupabaseAccessToken : null,
    }),
  checkRateLimit,
  clientIp,
  readJson,
  chatInput,
  InputError,
  chatWithAI,
});

export async function POST(request: NextRequest) {
  return handleChatPost(request);
}
