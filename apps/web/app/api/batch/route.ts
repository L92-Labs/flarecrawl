import { proxyPlaygroundApi } from "../../../lib/proxy-api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return proxyPlaygroundApi(request, "/v2/batch/scrape");
}
