# Flarecrawl

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Turn web pages into Markdown, structured data and links. Flarecrawl runs on
Cloudflare Workers and exposes an HTTP API, MCP tools and a Next.js playground.

[Try the playground](https://crawl.l92-labs.com/playground) · [API source](apps/api/src) · [TypeScript SDK](packages/sdk)

![Flarecrawl playground with page extraction controls](docs/images/flarecrawl-home.webp)

## Local setup

Use Node.js 22, pnpm 11.16.0, Rust with rustup and wasm-pack. From the
repository root run the following commands.

```sh
pnpm install --frozen-lockfile
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
pnpm build:wasm
pnpm --filter @flarecrawl/api exec wrangler d1 migrations apply DB --local --env dev
cp apps/api/.dev.vars.example apps/api/.dev.vars
```

Set a unique local `ADMIN_TOKEN` in the copied file, then run `pnpm dev`.
The API listens on port 8787 and the playground on port 3000. Use the local
key creation example in [the API template](apps/api/.dev.vars.example).
Set `FLARECRAWL_PLAYGROUND_KEY` in `apps/web/.env.local` to the returned
key and restart the web process. Keep both files private.

## Check the local API

With the development server running, use a second terminal to check the KV, R2 and D1 bindings.

```sh
curl -fsS http://localhost:8787/readyz
```

## Test and build

```sh
pnpm typecheck
pnpm lint
pnpm test
cargo test --locked --manifest-path packages/extract-wasm/Cargo.toml
pnpm --filter @flarecrawl/web build
```

The WASM extractor handles HTML parsing. Rebuild it after Rust changes.
The API test suites use local fixtures. Browser rendering and AI features
can call Cloudflare services and incur charges.

## Hosting

The [API configuration](apps/api/wrangler.jsonc) uses placeholder D1 and
KV IDs. Provision your own database, namespace, R2 bucket and queue before
deploying. Apply the SQL migrations to your database. Configure Browser
Rendering and Workers AI for the features you use. Set your web origin in
`CORS_ORIGINS` and point both API URLs in the [web configuration](apps/web/wrangler.jsonc)
at your own Worker. Configure deployment secrets separately.

[MIT license](LICENSE)

## Releases

After CI passes on main, maintainers can push a stable version tag such as `v1.2.3` to publish [release notes and source archives](https://github.com/L92-Labs/flarecrawl/releases).
