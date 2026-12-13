"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { formatApiError } from "../lib/api-error";

type Mode =
  | "scrape"
  | "crawl"
  | "map"
  | "batch"
  | "parse"
  | "search"
  | "extract"
  | "agent";
type Format = "markdown" | "html" | "links" | "rawHtml" | "images" | "summary";
type SearchSource = "web" | "news" | "images";
type SnippetLang = "curl" | "js" | "python";
type ResultTab = "markdown" | "links" | "json";

type Preset = {
  label: string;
  mode: Mode;
  url?: string;
  query?: string;
  prompt?: string;
  formats?: Format[];
  urls?: string;
  depth?: number;
  sources?: SearchSource[];
  enableWebSearch?: boolean;
};

const PRESETS: Preset[] = [
  {
    label: "Docs page",
    mode: "scrape",
    url: "https://developers.cloudflare.com/workers/",
    formats: ["markdown", "links"],
  },
  {
    label: "example.com",
    mode: "scrape",
    url: "https://example.com",
    formats: ["markdown"],
  },
  {
    label: "Map depth 1",
    mode: "map",
    url: "https://example.com",
    depth: 1,
  },
  {
    label: "Parse PDF URL",
    mode: "parse",
    url: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
  },
  {
    label: "Extract page",
    mode: "extract",
    url: "https://example.com",
    prompt: "Extract the page title, main purpose, and any links mentioned as JSON.",
  },
  {
    label: "Extract + search",
    mode: "extract",
    url: "https://developers.cloudflare.com/workers/",
    prompt: "Summarize Cloudflare Workers: what it is, key features, and pricing signals.",
    enableWebSearch: true,
  },
  {
    label: "Agent research",
    mode: "agent",
    prompt: "What are Cloudflare Workers and when should I use them?",
  },
  {
    label: "Agent from URL",
    mode: "agent",
    url: "https://developers.cloudflare.com/workers/",
    prompt: "Explain this page in 5 bullets for a YC founder demo.",
  },
  {
    label: "Web search",
    mode: "search",
    query: "cloudflare workers",
    sources: ["web"],
  },
  {
    label: "News search",
    mode: "search",
    query: "cloudflare",
    sources: ["news"],
  },
  {
    label: "Images search",
    mode: "search",
    query: "cloudflare workers",
    sources: ["images"],
  },
  {
    label: "Crawl shallow",
    mode: "crawl",
    url: "https://example.com",
    formats: ["markdown"],
  },
  {
    label: "Batch 2 URLs",
    mode: "batch",
    url: "https://example.com",
    urls: "https://example.com\nhttps://example.org",
    formats: ["markdown"],
  },
];


const FORMAT_OPTS: Format[] = [
  "markdown",
  "html",
  "links",
  "rawHtml",
  "images",
  "summary",
];

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function loadUsage(signal?: AbortSignal): Promise<UsageSnapshot | undefined> {
  try {
    const res = await fetch("/api/usage", { signal });
    const data = await res.json();
    if (!res.ok || data?.success === false) return;
    return {
      remainingCredits: Number(data?.credits?.remainingCredits ?? 0),
      planCredits: Number(data?.credits?.planCredits ?? 0),
      jobsInQueue: Number(data?.queue?.jobsInQueue ?? 0),
      activeJobs: Number(data?.queue?.activeJobsInQueue ?? 0),
      recent: Array.isArray(data?.recent)
        ? data.recent.map(
            (row: { endpoint?: string; status?: string; url?: string }) => ({
              endpoint: String(row.endpoint ?? ""),
              status: String(row.status ?? ""),
              url: String(row.url ?? ""),
            }),
          )
        : [],
    };
  } catch {
    // non-blocking — playground still works without the strip
  }
}


type UsageSnapshot = {
  remainingCredits: number;
  planCredits: number;
  jobsInQueue: number;
  activeJobs: number;
  recent: Array<{ endpoint: string; status: string; url: string }>;
};

export function PlaygroundClient() {
  const [mode, setMode] = useState<Mode>("scrape");
  const [url, setUrl] = useState("https://example.com");
  const [batchUrls, setBatchUrls] = useState(
    "https://example.com\nhttps://example.org",
  );
  const [formats, setFormats] = useState<Format[]>(["markdown"]);
  const [onlyMain, setOnlyMain] = useState(true);
  const [strategy, setStrategy] = useState("auto");
  const [limit, setLimit] = useState(5);
  const [mapDepth, setMapDepth] = useState(0);
  const [query, setQuery] = useState("cloudflare workers");
  const [searchSources, setSearchSources] = useState<SearchSource[]>(["web"]);
  const [prompt, setPrompt] = useState(
    "Extract the page title, main purpose, and any links mentioned as JSON.",
  );
  const [enableWebSearch, setEnableWebSearch] = useState(false);
  const [markdown, setMarkdown] = useState("");
  const [links, setLinks] = useState<string[]>([]);
  const [json, setJson] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [resultTab, setResultTab] = useState<ResultTab>("markdown");
  const [snippetLang, setSnippetLang] = useState<SnippetLang>("curl");
  const [pending, startTransition] = useTransition();
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);

  async function refreshUsage() {
    const snapshot = await loadUsage();
    if (snapshot) setUsage(snapshot);
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadUsage(controller.signal).then((snapshot) => {
      if (snapshot && !controller.signal.aborted) setUsage(snapshot);
    });
    return () => controller.abort();
  }, []);

  const bodyForMode = useMemo(() => {
    if (mode === "scrape") {
      return {
        url,
        formats,
        onlyMainContent: onlyMain,
        strategy,
      };
    }
    if (mode === "parse") {
      return {
        url,
        formats: formats.length ? formats : ["markdown", "metadata"],
        strategy,
      };
    }
    if (mode === "search") {
      return {
        query,
        limit,
        sources: searchSources.length ? searchSources : ["web"],
      };
    }
    if (mode === "extract") {
      const urls = url.trim() ? [url.trim()] : undefined;
      return {
        ...(urls ? { urls } : {}),
        prompt: prompt.trim() || undefined,
        enableWebSearch: enableWebSearch || undefined,
        strategy,
      };
    }
    if (mode === "agent") {
      const urls = url.trim() ? [url.trim()] : undefined;
      return {
        prompt: prompt.trim(),
        ...(urls ? { urls } : {}),
        strategy,
      };
    }
    if (mode === "crawl") {
      return {
        url,
        limit,
        maxDiscoveryDepth: 1,
        scrapeOptions: { formats, onlyMainContent: onlyMain, strategy },
      };
    }
    if (mode === "map") {
      return {
        url,
        limit: Math.max(limit, 20),
        maxDiscoveryDepth: mapDepth,
        strategy: strategy === "auto" ? "fetch" : strategy,
      };
    }
    const urls = batchUrls
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter(Boolean);
    return {
      urls,
      formats,
      onlyMainContent: onlyMain,
      strategy,
    };
  }, [
    mode,
    url,
    batchUrls,
    formats,
    onlyMain,
    strategy,
    limit,
    mapDepth,
    query,
    searchSources,
    prompt,
    enableWebSearch,
  ]);

  const snippets = useMemo(() => {
    const body = JSON.stringify(bodyForMode, null, 2);
    const path =
      mode === "scrape"
        ? "/v2/scrape"
        : mode === "crawl"
          ? "/v2/crawl"
          : mode === "map"
            ? "/v2/map"
            : mode === "parse"
              ? "/v2/parse"
              : mode === "search"
                ? "/v2/search"
                : mode === "extract"
                  ? "/v2/extract"
                  : mode === "agent"
                    ? "/v2/agent"
                    : "/v2/batch/scrape";
    const curl = `curl -sS -X POST "$API${path}" \\\n  -H "Authorization: Bearer fc-…" \\\n  -H "Content-Type: application/json" \\\n  -d '${body.replace(/'/g, "'\\''")}'`;
    const method =
      mode === "scrape"
        ? "scrape"
        : mode === "crawl"
          ? "crawl"
          : mode === "map"
            ? "map"
            : mode === "parse"
              ? "parse"
              : mode === "search"
                ? "search"
                : mode === "extract"
                  ? "extract"
                  : mode === "agent"
                    ? "agent"
                    : "startBatchScrape";
    const js = `import { Flarecrawl } from "@flarecrawl/sdk";\n\nconst client = new Flarecrawl({ apiKey: "fc-…", apiUrl: process.env.API });\nconst result = await client.${method}(${body});\nconsole.log(result);`;
    const py = `import httpx, json\n\npayload = json.loads('''${body}''')\nr = httpx.post(\n    f"{{API}}{path}",\n    headers={"Authorization": "Bearer fc-…", "Content-Type": "application/json"},\n    json=payload,\n)\nprint(r.json())`;
    return { curl, js, python: py } as const;
  }, [bodyForMode, mode]);

  function toggleFormat(f: Format) {
    setFormats((prev) =>
      prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f],
    );
  }

  function toggleSearchSource(s: SearchSource) {
    setSearchSources((prev) => {
      if (prev.includes(s)) {
        const next = prev.filter((x) => x !== s);
        return next.length ? next : prev;
      }
      return [...prev, s];
    });
  }

  function applyPreset(p: Preset) {
    setMode(p.mode);
    if (p.url) setUrl(p.url);
    else if (p.mode === "agent") setUrl("");
    if (p.query) setQuery(p.query);
    if (p.prompt) setPrompt(p.prompt);
    if (p.formats) setFormats(p.formats);
    if (p.urls) setBatchUrls(p.urls);
    if (typeof p.depth === "number") setMapDepth(p.depth);
    if (p.sources) setSearchSources(p.sources);
    if (typeof p.enableWebSearch === "boolean") setEnableWebSearch(p.enableWebSearch);
    else if (p.mode === "extract") setEnableWebSearch(false);
    setError(false);
    setStatus(`Preset: ${p.label}`);
  }

  function applyResult(data: unknown, ms: number) {
    setJson(JSON.stringify(data, null, 2));
    setLatencyMs(ms);
    const root = data as {
      data?: {
        markdown?: string;
        html?: string;
        links?: string[];
        content?: string;
      };
      links?: string[];
      success?: boolean;
      status?: string;
      completed?: number;
      total?: number;
      error?: string;
      message?: string;
    };

    if (mode === "map") {
      const mapLinks = Array.isArray(root.links)
        ? root.links
        : Array.isArray((root as { data?: { links?: string[] } }).data?.links)
          ? ((root as { data: { links: string[] } }).data.links)
          : [];
      // mapSite may return { success, links }
      const alt = (data as { links?: string[] }).links ?? [];
      const finalLinks = mapLinks.length ? mapLinks : alt;
      setLinks(finalLinks.map(String));
      setMarkdown(finalLinks.map((l) => `- ${l}`).join("\n"));
      setResultTab("links");
      return;
    }

    if (mode === "search") {
      const bag = (root as {
        data?: {
          web?: Array<{ url?: string; title?: string | null; description?: string | null }>;
          news?: Array<{ url?: string; title?: string | null; description?: string | null }>;
          images?: Array<{ url?: string; title?: string | null; description?: string | null }>;
        };
        warning?: string;
      }).data;
      const sections: Array<[string, Array<{ url?: string; title?: string | null; description?: string | null }> | undefined]> = [
        ["web", bag?.web],
        ["news", bag?.news],
        ["images", bag?.images],
      ];
      const lines: string[] = [];
      const urls: string[] = [];
      for (const [label, hits] of sections) {
        if (!hits?.length) continue;
        lines.push(`## ${label} (${hits.length})`);
        for (const hit of hits) {
          const title = hit.title?.trim() || hit.url || "(untitled)";
          lines.push(`- [${title}](${hit.url ?? ""})`);
          if (hit.description) lines.push(`  ${hit.description}`);
          if (hit.url) urls.push(hit.url);
        }
        lines.push("");
      }
      const warning = (data as { warning?: string }).warning;
      if (warning) lines.unshift(`> ${warning}\n`);
      setMarkdown(lines.join("\n").trim() || "(no results)");
      setLinks(urls);
      setResultTab("markdown");
      return;
    }

    if (mode === "extract") {
      const payload = (root as { data?: unknown }).data;
      if (payload == null) {
        setMarkdown(root.error ? String(root.error) : "(waiting for extract result)");
        setLinks(url.trim() ? [url.trim()] : []);
      } else if (typeof payload === "string") {
        setMarkdown(payload);
        setLinks(url.trim() ? [url.trim()] : []);
      } else {
        setMarkdown("```json\n" + JSON.stringify(payload, null, 2) + "\n```");
        setLinks(url.trim() ? [url.trim()] : []);
      }
      setResultTab("markdown");
      return;
    }

    if (mode === "agent") {
      const payload = (root as {
        data?: { answer?: unknown; sources?: string[] };
        error?: string;
      }).data;
      if (payload == null) {
        setMarkdown(root.error ? String(root.error) : "(waiting for agent result)");
        setLinks([]);
      } else {
        const answer = payload.answer;
        const sources = Array.isArray(payload.sources) ? payload.sources : [];
        const answerMd =
          typeof answer === "string"
            ? answer
            : "```json\n" + JSON.stringify(answer, null, 2) + "\n```";
        const srcMd = sources.length
          ? "\n\n## Sources\n" + sources.map((s) => `- ${s}`).join("\n")
          : "";
        setMarkdown(answerMd + srcMd);
        setLinks(sources);
      }
      setResultTab("markdown");
      return;
    }

    if (mode === "crawl" || mode === "batch") {
      const pages = (root as { data?: Array<{ markdown?: string; metadata?: { sourceURL?: string } }> }).data;
      if (Array.isArray(pages)) {
        const md = pages
          .map((p, i) => {
            const src = p.metadata?.sourceURL ?? `page ${i + 1}`;
            return `## ${src}\n\n${p.markdown ?? ""}`;
          })
          .join("\n\n");
        setMarkdown(md);
        setLinks(
          pages
            .map((p) => p.metadata?.sourceURL)
            .filter((u): u is string => Boolean(u)),
        );
      } else {
        setMarkdown("");
        setLinks([]);
      }
      setResultTab("markdown");
      return;
    }

    const md =
      root?.data?.markdown ??
      root?.data?.content ??
      (typeof root?.data?.html === "string" ? root.data.html : "");
    setMarkdown(typeof md === "string" ? md : "");
    setLinks(Array.isArray(root?.data?.links) ? root.data!.links! : []);
    setResultTab("markdown");
  }

  async function pollJob(path: string, started: number) {
    for (let i = 0; i < 40; i++) {
      await sleep(1000);
      const res = await fetch(path);
      const data = await res.json();
      setJson(JSON.stringify(data, null, 2));
      const statusName = String(data?.status ?? "");
      setStatus(
        `${statusName || "polling"} · ${data?.completed ?? 0}/${data?.total ?? "?"} · ${Date.now() - started}ms`,
      );
      if (!res.ok || data?.success === false) {
        setError(true);
        setStatus(formatApiError(data, `HTTP ${res.status}`));
        applyResult(data, Date.now() - started);
        return;
      }
      if (statusName === "completed" || statusName === "failed" || statusName === "cancelled") {
        setError(statusName !== "completed");
        applyResult(data, Date.now() - started);
        setStatus(
          `${statusName} · ${data?.completed ?? 0}/${data?.total ?? "?"} · ${Date.now() - started}ms`,
        );
        void refreshUsage();
        return;
      }
    }
    setError(true);
    setStatus("timed out waiting for job");
  }

  function run() {
    setError(false);
    setStatus(mode === "scrape" ? "Scraping…" : "Starting…");
    setLatencyMs(null);
    startTransition(async () => {
      const started = Date.now();
      try {
        if (mode === "scrape" || mode === "parse") {
          const res = await fetch(mode === "scrape" ? "/api/scrape" : "/api/parse", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(bodyForMode),
          });
          const data = await res.json();
          applyResult(data, Date.now() - started);
          if (!res.ok || data?.success === false) {
            setError(true);
            setStatus(formatApiError(data, `HTTP ${res.status}`));
          } else {
            setError(false);
            setStatus(`OK · ${res.status} · ${Date.now() - started}ms`);
            void refreshUsage();
          }
          return;
        }

        if (mode === "search") {
          const res = await fetch("/api/search", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(bodyForMode),
          });
          const data = await res.json();
          applyResult(data, Date.now() - started);
          if (!res.ok || data?.success === false) {
            setError(true);
            setStatus(formatApiError(data, `HTTP ${res.status}`));
          } else {
            const n =
              (data?.data?.web?.length ?? 0) +
              (data?.data?.news?.length ?? 0) +
              (data?.data?.images?.length ?? 0);
            setError(false);
            setStatus(
              `OK · ${n} hits${data?.warning ? " · warning" : ""} · ${Date.now() - started}ms`,
            );
            void refreshUsage();
          }
          return;
        }

        if (mode === "map") {
          const res = await fetch("/api/map", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(bodyForMode),
          });
          const data = await res.json();
          applyResult(data, Date.now() - started);
          if (!res.ok || data?.success === false) {
            setError(true);
            setStatus(formatApiError(data, `HTTP ${res.status}`));
          } else {
            const n = Array.isArray(data?.links) ? data.links.length : 0;
            setError(false);
            setStatus(`OK · ${n} links · ${Date.now() - started}ms`);
            void refreshUsage();
          }
          return;
        }

        const startPath =
          mode === "crawl"
            ? "/api/crawl"
            : mode === "extract"
              ? "/api/extract"
              : mode === "agent"
                ? "/api/agent"
                : "/api/batch";
        const res = await fetch(startPath, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(bodyForMode),
        });
        const startedJob = await res.json();
        setJson(JSON.stringify(startedJob, null, 2));
        if (!res.ok || startedJob?.success === false || !startedJob?.id) {
          setError(true);
          setStatus(
            formatApiError(startedJob, `HTTP ${res.status}`),
          );
          return;
        }
        const pollPath =
          mode === "crawl"
            ? `/api/crawl/${startedJob.id}`
            : mode === "extract"
              ? `/api/extract/${startedJob.id}`
              : mode === "agent"
                ? `/api/agent/${startedJob.id}`
                : `/api/batch/${startedJob.id}`;
        setStatus(`Job ${startedJob.id.slice(0, 8)}… polling`);
        await pollJob(pollPath, started);
      } catch (e) {
        setError(true);
        setStatus(
          e instanceof Error
            ? e.message === "Failed to fetch"
              ? "Failed to fetch — check Access session (reload /playground) or try again"
              : e.message
            : "request failed",
        );
      }
    });
  }

  const snippet = snippets[snippetLang === "python" ? "python" : snippetLang];
  const modePresets = PRESETS.filter((p) => p.mode === mode);
  const searchJumps = PRESETS.filter((p) => p.mode === "search");

  return (
    <div className="playground">
      {usage && (
        <div className="usage-strip" aria-live="polite">
          <span>
            Credits{" "}
            <strong>
              {usage.remainingCredits.toLocaleString()}
            </strong>
            <span className="usage-muted">
              {" "}
              / {usage.planCredits.toLocaleString()}
            </span>
          </span>
          <span className="usage-sep" aria-hidden>
            ·
          </span>
          <span>
            Queue <strong>{usage.activeJobs}</strong>
            <span className="usage-muted"> active</span>
            {usage.jobsInQueue > 0 ? (
              <span className="usage-muted">
                {" "}
                · {usage.jobsInQueue} queued
              </span>
            ) : null}
          </span>
          {usage.recent[0] ? (
            <>
              <span className="usage-sep" aria-hidden>
                ·
              </span>
              <span className="usage-recent" title={usage.recent[0].url}>
                Last {usage.recent[0].endpoint}{" "}
                <strong>{usage.recent[0].status}</strong>
              </span>
            </>
          ) : null}
          <button
            type="button"
            className="btn btn-ghost usage-refresh"
            onClick={() => void refreshUsage()}
          >
            Refresh
          </button>
        </div>
      )}
      <div className="panel panel-pad">
        <div className="mode-tabs" role="tablist" aria-label="API mode">
          {(["scrape", "crawl", "map", "batch", "parse", "search", "extract", "agent"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className={`mode-tab ${mode === m ? "active" : ""}`}
              onClick={() => setMode(m)}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="presets" aria-label={`${mode} examples`}>
          {modePresets.map((p) => (
            <button
              key={p.label}
              type="button"
              className="preset-chip"
              onClick={() => applyPreset(p)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {mode !== "search" && (
          <div className="presets presets-secondary" aria-label="Search shortcuts">
            <span className="presets-label">Search</span>
            {searchJumps.map((p) => (
              <button
                key={p.label}
                type="button"
                className="preset-chip"
                onClick={() => applyPreset(p)}
              >
                {p.label.replace(/ search$/i, "")}
              </button>
            ))}
          </div>
        )}

        {mode === "batch" ? (
          <div className="field">
            <label htmlFor="urls">URLs (one per line)</label>
            <textarea
              id="urls"
              rows={4}
              value={batchUrls}
              onChange={(e) => setBatchUrls(e.target.value)}
            />
          </div>
        ) : mode === "search" ? (
          <div className="field">
            <label htmlFor="query">Query</label>
            <input
              id="query"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="search terms"
            />
          </div>
        ) : mode === "agent" ? (
          <div className="field">
            <label htmlFor="url">Seed URL (optional)</label>
            <input
              id="url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="leave empty to search from prompt"
            />
          </div>
        ) : (
          <div className="field">
            <label htmlFor="url">URL</label>
            <input
              id="url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
            />
          </div>
        )}

        {mode === "search" && (
          <div className="checks">
            {(["web", "news", "images"] as SearchSource[]).map((s) => (
              <label key={s}>
                <input
                  type="checkbox"
                  checked={searchSources.includes(s)}
                  onChange={() => toggleSearchSource(s)}
                />
                {s}
              </label>
            ))}
          </div>
        )}

        {mode === "extract" && (
          <>
            <div className="field">
              <label htmlFor="prompt">Prompt</label>
              <textarea
                id="prompt"
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="What should we extract?"
              />
            </div>
            <div className="checks">
              <label>
                <input
                  type="checkbox"
                  checked={enableWebSearch}
                  onChange={(e) => setEnableWebSearch(e.target.checked)}
                />
                enableWebSearch
              </label>
            </div>
          </>
        )}

        {mode === "agent" && (
          <div className="field">
            <label htmlFor="agent-prompt">Prompt</label>
            <textarea
              id="agent-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Research question"
            />
          </div>
        )}

        {mode !== "map" &&
          mode !== "parse" &&
          mode !== "search" &&
          mode !== "extract" &&
          mode !== "agent" && (
          <div className="checks">
            {FORMAT_OPTS.map((f) => (
              <label key={f}>
                <input
                  type="checkbox"
                  checked={formats.includes(f)}
                  onChange={() => toggleFormat(f)}
                />
                {f}
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={onlyMain}
                onChange={(e) => setOnlyMain(e.target.checked)}
              />
              onlyMainContent
            </label>
          </div>
        )}

        <div className="field-row">
          {mode !== "map" && mode !== "search" && (
            <div className="field">
              <label htmlFor="strategy">Strategy</label>
              <select
                id="strategy"
                value={strategy}
                onChange={(e) => setStrategy(e.target.value)}
              >
                <option value="auto">auto</option>
                <option value="fetch">fetch</option>
                <option value="kitesurf">kitesurf</option>
                <option value="browser">browser</option>
              </select>
            </div>
          )}
          {(mode === "crawl" ||
            mode === "map" ||
            mode === "batch" ||
            mode === "search") && (
            <div className="field">
              <label htmlFor="limit">Limit</label>
              <input
                id="limit"
                type="text"
                inputMode="numeric"
                value={String(limit)}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) setLimit(Math.max(1, Math.min(100, n)));
                }}
              />
            </div>
          )}
          {mode === "map" && (
            <div className="field">
              <label htmlFor="mapDepth">maxDiscoveryDepth</label>
              <input
                id="mapDepth"
                type="text"
                inputMode="numeric"
                value={String(mapDepth)}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) setMapDepth(Math.max(0, Math.min(5, n)));
                }}
              />
            </div>
          )}
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={
            pending ||
            (mode === "search"
              ? !query.trim()
              : mode === "extract"
                ? !prompt.trim() || (!url.trim() && !enableWebSearch)
                : mode === "agent"
                  ? !prompt.trim()
                  : mode !== "batch" && !url)
          }
          onClick={run}
        >
          {pending
            ? "Running…"
            : mode === "scrape"
              ? "Scrape"
              : mode === "map"
                ? "Map"
                : mode === "crawl"
                  ? "Start crawl"
                  : mode === "parse"
                    ? "Parse"
                    : mode === "search"
                      ? "Search"
                      : mode === "extract"
                        ? "Start extract"
                        : mode === "agent"
                          ? "Start agent"
                          : "Start batch"}
        </button>
        <p
          className={`status-line ${error ? "error" : status.startsWith("OK") || status.includes("completed") ? "ok" : ""}`}
        >
          {status}
          {latencyMs != null && !status.includes("ms") ? ` · ${latencyMs}ms` : ""}
        </p>
      </div>

      <div className="results">
        <div className="panel result-pane">
          <header>
            <div className="result-tabs">
              {(["markdown", "links", "json"] as ResultTab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`result-tab ${resultTab === t ? "active" : ""}`}
                  onClick={() => setResultTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: "0.35rem 0.7rem", fontSize: "0.75rem" }}
              onClick={() =>
                navigator.clipboard.writeText(
                  resultTab === "json"
                    ? json
                    : resultTab === "links"
                      ? links.join("\n")
                      : markdown,
                )
              }
              disabled={
                resultTab === "json"
                  ? !json
                  : resultTab === "links"
                    ? !links.length
                    : !markdown
              }
            >
              Copy
            </button>
          </header>
          <pre className="result-body">
            {resultTab === "json"
              ? json || "—"
              : resultTab === "links"
                ? links.length
                  ? links.join("\n")
                  : "—"
                : markdown || "—"}
          </pre>
        </div>

        <div className="panel result-pane">
          <header>
            <div className="result-tabs">
              {(["curl", "js", "python"] as SnippetLang[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  className={`result-tab ${snippetLang === l ? "active" : ""}`}
                  onClick={() => setSnippetLang(l)}
                >
                  {l}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: "0.35rem 0.7rem", fontSize: "0.75rem" }}
              onClick={() => navigator.clipboard.writeText(snippet)}
            >
              Copy
            </button>
          </header>
          <pre className="result-body">{snippet}</pre>
        </div>
      </div>
    </div>
  );
}
