import { requireAccess } from "../../../lib/access";
import { apiBase, getEnv, playgroundKeyFor } from "../../../lib/env";
import { rateLimitIp } from "../../../lib/rate-limit";

export const dynamic = "force-dynamic";

/** Aggregated team usage for the playground status strip. */
export async function GET(request: Request) {
  const env = await getEnv();
  const gate = await requireAccess(request, env);
  if ("error" in gate) return gate.error;

  if (gate.identity.public) {
    const rpm = Number(env.PLAYGROUND_RATE_LIMIT_PER_MIN || "20");
    const limited = await rateLimitIp(request, {
      limit: rpm,
      windowSec: 60,
      prefix: "usage",
    });
    if (limited) return limited;
  }

  let key: string;
  try {
    key = await playgroundKeyFor(env, gate.identity.email);
  } catch (e) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "service_unavailable",
          message: e instanceof Error ? e.message : "playground key unavailable",
        },
      },
      { status: 503 },
    );
  }

  const base = apiBase(env);
  const headers = {
    authorization: `Bearer ${key}`,
    "x-flarecrawl-playground": gate.identity.email,
  };

  const [creditsRes, queueRes, activityRes] = await Promise.all([
    fetch(`${base}/v2/team/credit-usage`, { headers }),
    fetch(`${base}/v2/team/queue-status`, { headers }),
    fetch(`${base}/v2/team/activity`, { headers }),
  ]);

  const creditsJson = (await creditsRes.json().catch(() => null)) as {
    data?: {
      remainingCredits?: number;
      planCredits?: number;
    };
  } | null;
  const queueJson = (await queueRes.json().catch(() => null)) as {
    jobsInQueue?: number;
    activeJobsInQueue?: number;
  } | null;
  const activityJson = (await activityRes.json().catch(() => null)) as {
    data?: Array<{
      id: string;
      endpoint: string;
      status: string;
      url: string;
      createdAt: string;
    }>;
  } | null;

  if (!creditsRes.ok) {
    return Response.json(creditsJson ?? { error: "credit-usage failed" }, {
      status: creditsRes.status,
    });
  }

  return Response.json({
    success: true,
    credits: creditsJson?.data ?? null,
    queue: queueRes.ok
      ? {
          jobsInQueue: queueJson?.jobsInQueue ?? 0,
          activeJobsInQueue: queueJson?.activeJobsInQueue ?? 0,
        }
      : null,
    recent:
      activityRes.ok && Array.isArray(activityJson?.data)
        ? activityJson.data.slice(0, 5)
        : [],
  });
}
