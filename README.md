# AI-GEO, llms.txt, Structured Extract & KDP Preflight MCP Micro-API (`v1.2.0`)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-xiaomo945-kdp-geo-micro-api-e5090952/badge.svg)](https://www.tensorblock.co/mcp/servers/github-xiaomo945-kdp-geo-micro-api-e5090952)

Zero-dependency **Cloudflare Workers**, **RapidAPI** (OpenAPI 3.1), **Apify Pay-Per-Event (`PPE`) Actor**, and **MCP-Ready** Micro-API for deterministic B2B AI-search readiness audits, clean structured metadata extraction, EU AI Act Article 50 verification, and Amazon KDP cover/bleed math.

- **Live Edge API (`v1.2.0`)**: [`https://kdp-geo-micro-api.f76560453.workers.dev`](https://kdp-geo-micro-api.f76560453.workers.dev)
- **Live OpenAPI 3.1 Spec**: [`https://kdp-geo-micro-api.f76560453.workers.dev/openapi.yaml`](https://kdp-geo-micro-api.f76560453.workers.dev/openapi.yaml)
- **B2B Generator & References**: [`useaitools.me/tools/llms-txt-generator/`](https://useaitools.me/tools/llms-txt-generator/) · [`kdp.useaitools.net`](https://kdp.useaitools.net/) · [`useaiimage.com/article-50-ai-provenance/`](https://useaiimage.com/article-50-ai-provenance/)

- **Apify Store & MCP URL**: [`https://apify.com/flyinghippo/kdp-geo-micro-api`](https://apify.com/flyinghippo/kdp-geo-micro-api)

### Quick Install in Claude Code / Claude Desktop / Cursor (`mcp.json`)

```json
{
  "mcpServers": {
    "kdp-geo-micro-api": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.apify.com/?actors=flyinghippo/kdp-geo-micro-api"]
    }
  }
}
```

---

## Core Capabilities

1. **Streaming AI-GEO, `llms.txt`, Robots & Structured Extract API** (`/v1/geo/audit-url`, `/v1/geo/article50-audit`, `/v1/geo/structured-extract`):
   - **SSRF-Hardened & Memory-Bounded**: Manual redirect inspection, private/loopback IP blocking, `512 KB` streaming reader cap.
   - **GEO Readiness Scoring (0–100)**: Checks `/llms.txt` markdown structure, `/robots.txt` rules for `GPTBot`, `ClaudeBot`, and `PerplexityBot`, self-referencing canonicals, Schema.org `@type` JSON-LD blocks, AdSense CSP headers, and EU AI Act Article 50 tags.
   - **Clean Structured Extraction (`structured_extract`)**: Returns `<title>`, meta description, canonical URL, OpenGraph cards, H1/H2 outlines, and detected JSON-LD types ready for LLM RAG & MCP pipelines.
2. **Amazon KDP Preflight, Cover Spine & Royalty Engine** (`/v1/kdp/*`):
   - Computes exact paperback full-wrap dimensions (`0.125"` bleed, `300 DPI` pixel targets), spine widths (`24–828` pages), inside gutter validation, and US printing cost / royalty estimates (`60%` vs `40%` breakdown).

---

## Apify Store Pay-Per-Event (`PPE`) Pricing & Native MCP Server Mode

Configured in `.actor/pay_per_event.json` with `Actor.charge()` budget-limit protection (`eventChargeLimitReached`):

| Event Name | Trigger | Suggested Price |
|---|---|---|
| `actor-start` | Charged once per Actor run or MCP initialization | `$0.0005` |
| `geo-url-audit` | Per public URL audited in `geo_audit` mode | `$0.0030` |
| `article50-url-audit` | Per public URL audited in `article50_audit` mode | `$0.0030` |
| `structured-extract` | Per public URL extracted in `structured_extract` mode | `$0.0040` |
| `kdp-preflight-job` | Per KDP cover-wrap/royalty specification calculated | `$0.0020` |

### Run via Apify CLI / Local Node
```bash
# Structured AI metadata & JSON-LD extraction
node apify/main.mjs '{"mode":"structured_extract","maxUrls":10,"startUrls":[{"url":"https://useaitools.me/"}]}'

# AI-GEO, llms.txt & crawler batch audit
node apify/main.mjs '{"mode":"geo_audit","maxUrls":25,"startUrls":[{"url":"https://useaitools.me/"}]}'

# EU AI Act Article 50 provenance audit
node apify/main.mjs '{"mode":"article50_audit","maxUrls":25,"startUrls":[{"url":"https://useaitools.me/"}]}'

# Amazon KDP paperback cover & royalty batch spec
node apify/main.mjs '{"mode":"kdp_preflight","kdpJobs":[{"trim":"6x9","pages":200,"paper":"cream","interiorBleed":true,"listPriceUsd":14.99}]}'
```

### Connect from Claude Desktop / Cursor / MCP Clients (via Apify MCP Server)
Point your MCP client directly to `https://mcp.apify.com/?actors=flyinghippo/kdp-geo-micro-api` (see the `mcpServers` JSON snippet at the top of this README) with input schema matching `.actor/input_schema.json`.

---

## Local Tests & OpenAPI Sync

```bash
npm test
```

## License

MIT — see [LICENSE](LICENSE).
