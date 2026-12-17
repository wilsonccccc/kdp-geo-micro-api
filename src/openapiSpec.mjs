export const OPENAPI_YAML = `openapi: 3.1.0
info:
  title: KDP Preflight, Spine, AI-GEO & EU AI Act Article 50 Auditor Micro-API
  version: 1.2.0
  description: Deterministic Amazon KDP paperback cover dimensions, 300-DPI bleed box preflight audit, US printing royalty calculator, and streaming llms.txt / AI-GEO / AdSense CSP / EU AI Act Article 50 site readiness auditor.
  license:
    name: MIT
    url: https://github.com/xiaomo945/kdp-geo-micro-api/blob/main/LICENSE
servers:
  - url: https://kdp-geo-micro-api.f76560453.workers.dev
    description: Cloudflare Workers Edge Endpoint
components:
  securitySchemes:
    RapidApiSecret:
      type: apiKey
      in: header
      name: X-RapidAPI-Proxy-Secret
paths:
  /health:
    get:
      operationId: healthCheck
      summary: Service health and route directory
      responses:
        "200":
          description: Service status and available endpoints
  /v1/kdp/cover-wrap-spec:
    post:
      operationId: computeCoverWrapSpec
      summary: Compute full-wrap paperback cover dimensions and spine width
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [pages]
              properties:
                trim: { type: string, default: "6x9" }
                pages: { type: integer, minimum: 24, maximum: 828 }
                paper: { type: string, enum: [white, cream, standard-color, premium-color], default: white }
                interiorBleed: { type: boolean, default: false }
      responses:
        "200":
          description: Computed KDP cover wrap dimensions
  /v1/kdp/bleed-gutter-audit:
    post:
      operationId: auditBleedAndGutter
      summary: Audit PDF interior dimensions and inside gutter against KDP rejection rules
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [actualWidthIn, actualHeightIn, pages]
              properties:
                actualWidthIn: { type: number }
                actualHeightIn: { type: number }
                trim: { type: string, default: "6x9" }
                pages: { type: integer, minimum: 24, maximum: 828 }
                paper: { type: string, enum: [white, cream, standard-color, premium-color], default: white }
                interiorBleed: { type: boolean, default: true }
                insideMarginIn: { type: number }
      responses:
        "200":
          description: Preflight PASS/FAIL verdict and actionable mismatch breakdown
  /v1/kdp/royalty-estimate:
    post:
      operationId: estimateRoyalty
      summary: Estimate Amazon.com print cost and net royalty
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [pages, listPriceUsd]
              properties:
                trim: { type: string, default: "6x9" }
                pages: { type: integer, minimum: 24, maximum: 828 }
                paper: { type: string, enum: [white, cream, standard-color, premium-color], default: white }
                listPriceUsd: { type: number, minimum: 0 }
      responses:
        "200":
          description: Print cost and royalty breakdown
  /v1/geo/audit-url:
    post:
      operationId: auditSiteGeoReadiness
      summary: Audit a public URL for llms.txt, AI bot rules, JSON-LD, canonical, AdSense CSP blockers, and passive Article 50 provenance signals
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [url]
              properties:
                url: { type: string, format: uri }
                checkLlmsTxt: { type: boolean, default: true }
                checkRobots: { type: boolean, default: true }
                checkAdsenseCsp: { type: boolean, default: true }
                timeoutMs: { type: integer, minimum: 500, maximum: 8000, default: 5000 }
      responses:
        "200":
          description: Structured GEO, SEO, Article 50, and monetization readiness score
  /v1/geo/article50-audit:
    post:
      operationId: auditArticle50Compliance
      summary: Audit a public URL for EU AI Act Article 50 machine-readable disclosure meta tags, transparency DOM markers, and IPTC/C2PA provenance signals
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [url]
              properties:
                url: { type: string, format: uri }
                timeoutMs: { type: integer, minimum: 500, maximum: 8000, default: 5000 }
      responses:
        "200":
          description: EU AI Act Article 50 compliance score, verdict, and actionable recommendations
  /v1/geo/structured-extract:
    post:
      operationId: extractStructuredSignals
      summary: Extract clean title, meta, canonical, OpenGraph, headings, JSON-LD types, and Article 50 status from a public URL
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [url]
              properties:
                url: { type: string, format: uri }
                timeoutMs: { type: integer, minimum: 500, maximum: 8000, default: 5000 }
      responses:
        "200":
          description: Clean structured page metadata and Schema.org summary for AI agents and MCP pipelines
`;
