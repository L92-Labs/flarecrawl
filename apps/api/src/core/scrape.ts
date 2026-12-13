import {
  attributeSelectors,
  changeTrackingTag,
  DEFAULT_MAX_AGE_MS,
  formatNames,
  highlightsQuery,
  jsonFormatOptions,
  questionText,
  wantsScreenshot,
  type FormatName,
  type ScrapeData,
  type ScrapeRequest,
  type Strategy,
} from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import {
  extractAttributes,
  extractHighlights,
  extractMenu,
  extractPage,
  extractPageMetadata,
  extractProduct,
  filterTags,
  redactPii,
  simpleDiff,
  stripBase64Images,
  stripBoilerplate,
  stripChrome,
  summarizeMarkdown,
} from "../html";
import { executeRender } from "../renderers/router";
import type { FetchImpl } from "../renderers/fetch";
import { UrlPolicyError } from "../url-policy";
import { badRequest, notFound } from "../errors";
import { cacheGet, cachePut, hashKey } from "./cache";
import { extractStructured } from "./ai";
import { MEDIA_CREDITS, isStreamingHost, looksLikeDirectMedia, transcribeMediaUrl } from "./media";
export { MEDIA_CREDITS };

export async function scrapeUrl(
  env: AppEnv,
  input: ScrapeRequest,
  fetchImpl?: FetchImpl,
): Promise<ScrapeData> {
  const names: FormatName[] = formatNames(input.formats);
  const strategy: Strategy =
    input.strategy ?? (input.actions?.length ? "browser" : "auto");
  const cacheKey = await hashKey(["scrape", input.url, names.join(","), strategy]);
  const maxAge = input.maxAge === 0 ? 0 : (input.maxAge ?? DEFAULT_MAX_AGE_MS);
  const cacheOnly = Boolean(input.lockdown || (input.minAge ?? 0) > 0);
  if ((maxAge > 0 || cacheOnly) && input.storeInCache !== false && !input.zeroDataRetention) {
    const cached = await cacheGet(env, `scrape:${cacheKey}`, cacheOnly ? undefined : maxAge);
    if (cached) {
      try {
        if (input.minAge && input.minAge > 1) {
          const raw = await env.CACHE.get(`scrape:${cacheKey}`);
          if (raw) {
            const parsed = JSON.parse(raw) as { storedAt?: number };
            if (parsed.storedAt && Date.now() - parsed.storedAt < input.minAge) {
              throw notFound("SCRAPE_NO_CACHED_DATA");
            }
          }
        }
        return JSON.parse(cached) as ScrapeData;
      } catch (error) {
        if (error instanceof Error && error.message === "SCRAPE_NO_CACHED_DATA") throw error;
      }
    } else if (cacheOnly) {
      throw notFound(input.lockdown ? "SCRAPE_LOCKDOWN_CACHE_MISS" : "SCRAPE_NO_CACHED_DATA");
    }
  }
  try {
    const result = await executeRender(
      {
        url: input.url,
        formats: names,
        headers: mobileHeaders(input),
        timeoutMs: input.timeout,
        waitForMs: input.waitFor,
        jsonOptions: jsonFormatOptions(input.formats, input.jsonOptions),
        actions: input.actions,
        parsers: input.parsers,
      },
      strategy,
      env,
      fetchImpl,
    );
    let html = result.html;
    if (!result.nativeMarkdown) {
      if (input.onlyMainContent !== false) html = await stripChrome(html);
      if (input.onlyCleanContent) html = await stripBoilerplate(html);
      if (input.includeTags || input.excludeTags) {
        html = await filterTags(html, input.includeTags, input.excludeTags);
      }
      if (input.removeBase64Images) html = await stripBase64Images(html);
    }
    const extracted = await extractPage(html, input.url);
    // Prefer renderer markdown (kitesurf/browser/anydoc) when present.
    let markdown =
      result.markdown && result.markdown.trim().length > 0
        ? result.markdown
        : extracted.markdown;
    if (input.redactPII) markdown = await redactPii(markdown);
    const extras = await extractPageMetadata(result.html, input.url);
    const warnings: string[] = [];
    if (input.proxy) {
      warnings.push("proxy is accepted but not applied yet (residential/proxy later)");
    }
    if (input.location) {
      warnings.push("location is accepted but not applied yet");
    }
    if (input.blockAds || input.skipTlsVerification || input.fastMode) {
      warnings.push("blockAds/skipTlsVerification/fastMode are accepted but not applied yet");
    }
    if (input.profile) warnings.push("browser profiles are not persisted in this build");
    if (result.trace.some((step) => step.reason === "ocr")) {
      warnings.push("document markdown produced via Workers AI OCR");
    }

    let audioTranscript: string | null = null;
    let videoTranscript: string | null = null;
    if (names.includes("audio") || names.includes("video")) {
      if (isStreamingHost(input.url) || looksLikeDirectMedia(input.url, result.contentType)) {
        const media = await transcribeMediaUrl(env, input.url);
        if (media.warning) warnings.push(media.warning);
        if (media.text) {
          if (names.includes("audio")) audioTranscript = media.text;
          if (names.includes("video")) videoTranscript = media.text;
          if (!markdown.trim()) markdown = media.text;
        }
      } else {
        warnings.push(
          "audio/video formats need a direct media URL (e.g. .mp3/.wav/.mp4); streaming hosts and proxy later",
        );
      }
    }
    const data: ScrapeData = {
      metadata: {
        title: result.title ?? extracted.title,
        description: result.description ?? extracted.description,
        language: extras.language,
        sourceURL: input.url,
        url: input.url,
        statusCode: result.statusCode,
        contentType: result.contentType,
        ogTitle: extras.ogTitle,
        ogDescription: extras.ogDescription,
        ogImage: extras.ogImage,
        ogUrl: extras.ogUrl,
        favicon: extras.favicon,
      },
    };
    if (names.includes("markdown")) data.markdown = markdown;
    if (names.includes("html")) data.html = html;
    if (names.includes("rawHtml")) data.rawHtml = result.html;
    if (names.includes("links")) data.links = extracted.links;
    if (wantsScreenshot(input.formats)) data.screenshot = result.screenshot;
    if (names.includes("images")) data.images = extracted.images;
    if (names.includes("branding")) data.branding = extracted.branding;
    if (names.includes("product")) data.product = await extractProduct(result.html);
    if (names.includes("menu")) data.menu = await extractMenu(result.html, input.url);
    if (names.includes("summary")) data.summary = await summarizeMarkdown(markdown);
    if (names.includes("audio")) data.audio = audioTranscript;
    if (names.includes("video")) data.video = videoTranscript;
    const selectors = attributeSelectors(input.formats);
    if (names.includes("attributes") && selectors.length) {
      data.attributes = await extractAttributes(html, selectors);
    }
    const jsonOpts = jsonFormatOptions(input.formats, input.jsonOptions);
    if (jsonOpts) {
      data.json =
        result.json ??
        (await extractStructured(env, markdown, jsonOpts.prompt, jsonOpts.schema));
    }
    const asked = questionText(input.formats);
    if (asked || names.includes("question") || names.includes("query")) {
      const q = asked ?? "What is this page about?";
      const extractedAnswer = await extractStructured(env, markdown, q);
      data.answer =
        typeof extractedAnswer === "string"
          ? extractedAnswer
          : extractedAnswer && typeof extractedAnswer === "object" && "text" in extractedAnswer
            ? String((extractedAnswer as { text: unknown }).text)
            : JSON.stringify(extractedAnswer);
    }
    if (names.includes("highlights")) {
      data.highlights = await extractHighlights(markdown, highlightsQuery(input.formats) ?? asked);
    }
    const tag = changeTrackingTag(input.formats);
    if (names.includes("changeTracking")) {
      const previous = await cacheGet(env, `change:${tag ?? "default"}:${input.url}`);
      data.changeTracking = await simpleDiff(previous ?? "", markdown);
      if (!input.zeroDataRetention) {
        await cachePut(env, `change:${tag ?? "default"}:${input.url}`, markdown);
      }
    }
    if (input.actions?.length) {
      data.actions = {
        screenshots: result.screenshot ? [result.screenshot] : [],
        scrapes: [],
        javascriptReturns: [],
        pdfs: [],
      };
    }
    if (input.trace) data.trace = result.trace;
    if (warnings.length) data.warning = warnings.join("; ");
    if (input.storeInCache !== false && !input.zeroDataRetention && !input.lockdown) {
      await cachePut(env, `scrape:${cacheKey}`, JSON.stringify(data), 86_400);
    }
    return data;
  } catch (error) {
    if (error instanceof UrlPolicyError) {
      throw badRequest(error.message);
    }
    throw error;
  }
}

function mobileHeaders(input: ScrapeRequest): Record<string, string> | undefined {
  if (!input.mobile && !input.headers) return input.headers;
  const headers = { ...input.headers };
  if (input.mobile && !Object.keys(headers).some((key) => key.toLowerCase() === "user-agent")) {
    headers["user-agent"] =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
  }
  return headers;
}
