import { proxyPlaygroundApi } from "../../../../lib/proxy-api";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  return proxyPlaygroundApi(request, `/v2/batch/scrape/${id}`, {
    method: "GET",
    query: url.searchParams.toString(),
  });
}
