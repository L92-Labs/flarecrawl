/**
 * Before/after benchmark: TS html-fallback vs Rust WASM extract.
 *
 *   FLARECRAWL_BENCH=1 pnpm bench:extract
 *   FLARECRAWL_BENCH=1 FLARECRAWL_BENCH_LIVE=1 pnpm bench:extract   # fetch real URLs
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import init, { extract_page as extractPageWasm } from "@flarecrawl/extract-wasm";
import * as fallback from "../../src/html-fallback";

const enabled = process.env.FLARECRAWL_BENCH === "1";
const root = path.dirname(fileURLToPath(import.meta.url));
const ITERATIONS = Number(process.env.FLARECRAWL_BENCH_ITERS ?? 100);

async function initExtractWasmNode(): Promise<void> {
  const wasmPath = path.resolve(
    root,
    "../../../../packages/extract-wasm/pkg/flarecrawl_extract_wasm_bg.wasm",
  );
  const bytes = readFileSync(wasmPath);
  await init({ module_or_path: bytes });
}

type Fixture = { name: string; url: string; html: string; bytes: number };

function loadFixture(name: string, url: string): Fixture {
  const file = path.join(root, "../fixtures/pages", name);
  const html = readFileSync(file, "utf8");
  return { name, url, html, bytes: Buffer.byteLength(html, "utf8") };
}

async function liveFixture(url: string): Promise<Fixture> {
  const res = await fetch(url, {
    headers: { "user-agent": "FlarecrawlBench/0.1" },
  });
  const html = await res.text();
  return { name: new URL(url).hostname, url, html, bytes: Buffer.byteLength(html, "utf8") };
}

function bench(label: string, fn: () => void, iterations: number): { totalMs: number; perOpMs: number } {
  fn();
  const start = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  const totalMs = performance.now() - start;
  const perOpMs = totalMs / iterations;
  return { totalMs, perOpMs };
}

function previewMarkdown(md: string, max = 280): string {
  const one = md.replace(/\s+/g, " ").trim();
  return one.length <= max ? one : `${one.slice(0, max)}…`;
}

describe.skipIf(!enabled)("extract benchmark", () => {
  it("typescript vs rust wasm (before / after)", async () => {
    await initExtractWasmNode();

    const fixtures: Fixture[] = [
      loadFixture("simple.html", "https://example.com/"),
    ];

    if (process.env.FLARECRAWL_BENCH_LIVE === "1") {
      fixtures.push(await liveFixture("https://example.com/"));
      try {
        fixtures.push(await liveFixture("https://www.rust-lang.org/"));
      } catch {
        console.log("  (skipped rust-lang.org — fetch failed)");
      }
    }

    console.log("\n── Flarecrawl extract: before (TS) vs after (Rust WASM) ──\n");
    console.log(`  iterations per engine: ${ITERATIONS}\n`);

    const report: string[] = [
      "Flarecrawl extract benchmark — before (TS) vs after (Rust WASM)",
      `iterations per engine: ${ITERATIONS}`,
      "",
    ];

    for (const fixture of fixtures) {
      console.log(`▸ ${fixture.name}  (${(fixture.bytes / 1024).toFixed(1)} KiB HTML)`);
      report.push(`▸ ${fixture.name} (${(fixture.bytes / 1024).toFixed(1)} KiB HTML)`);

      const tsPage = fallback.extractPage(fixture.html, fixture.url);
      const rustPage = extractPageWasm(fixture.html, fixture.url) as typeof tsPage;

      const lines: string[] = [];
      const log = (line: string) => {
        console.log(line);
        lines.push(line);
      };

      const tsBench = bench("before (typescript)", () => {
        fallback.extractPage(fixture.html, fixture.url);
      }, ITERATIONS);

      const rustBench = bench("after (rust wasm)", () => {
        extractPageWasm(fixture.html, fixture.url);
      }, ITERATIONS);

      const speedup = tsBench.perOpMs / rustBench.perOpMs;
      log(
        `  ${"before (typescript)".padEnd(22)} ${tsBench.totalMs.toFixed(1).padStart(8)} ms total  ${tsBench.perOpMs.toFixed(3).padStart(8)} ms/op`,
      );
      log(
        `  ${"after (rust wasm)".padEnd(22)} ${rustBench.totalMs.toFixed(1).padStart(8)} ms total  ${rustBench.perOpMs.toFixed(3).padStart(8)} ms/op`,
      );
      log(
        `  ${"speedup".padEnd(22)} ${speedup.toFixed(2)}x ${speedup >= 1 ? "(wasm faster)" : "(typescript faster on this size)"}`,
      );
      log("");
      log("  markdown preview (typescript):");
      log(`    ${previewMarkdown(tsPage.markdown)}`);
      log("  markdown preview (rust wasm):");
      log(`    ${previewMarkdown(rustPage.markdown)}`);
      log(
        `\n  parity: title match=${tsPage.title === rustPage.title}  links ts=${tsPage.links.length} rust=${rustPage.links.length}`,
      );
      report.push(...lines, "");
    }

    const reportPath = path.join(root, "last-bench.txt");
    writeFileSync(reportPath, `${report.join("\n")}\n`, "utf8");
    console.log(`\nReport written to ${reportPath}\n`);

    expect(true).toBe(true);
  });
});
