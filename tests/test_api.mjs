import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runApifyActor } from '../apify/main.mjs';
import { OPENAPI_YAML } from '../src/openapiSpec.mjs';
import { createHandler } from '../src/worker.mjs';

function makeMockFetch(routes) {
  return async (url) => {
    const key = String(url);
    if (!routes[key]) {
      return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
    }
    const spec = routes[key];
    return new Response(spec.body || '', {
      status: spec.status || 200,
      headers: spec.headers || {},
    });
  };
}

test('GET /health and /openapi.yaml match repo openapi.yaml exactly', async () => {
  const worker = createHandler();
  const resHealth = await worker.fetch(new Request('https://api.example.com/health'), {
    ALLOW_UNAUTHENTICATED_DEMO: 'true',
  });
  assert.equal(resHealth.status, 200);
  const hJson = await resHealth.json();
  assert.equal(hJson.ok, true);
  assert.ok(hJson.endpoints.includes('POST /v1/geo/audit-url'));
  assert.ok(hJson.endpoints.includes('POST /v1/geo/article50-audit'));

  const resYaml = await worker.fetch(new Request('https://api.example.com/openapi.yaml'));
  assert.equal(resYaml.status, 200);
  const servedYaml = (await resYaml.text()).trim();
  const diskYaml = fs.readFileSync(path.resolve('openapi.yaml'), 'utf8').trim();
  assert.equal(servedYaml, OPENAPI_YAML.trim());
  assert.equal(servedYaml, diskYaml);
});

test('POST KDP routes return deterministic wrap specs, bleed audit verdicts, and royalties', async () => {
  const worker = createHandler();
  const env = { ALLOW_UNAUTHENTICATED_DEMO: 'true' };

  const specRes = await worker.fetch(
    new Request('https://api.example.com/v1/kdp/cover-wrap-spec', {
      method: 'POST',
      body: JSON.stringify({ trim: '6x9', pages: 200, paper: 'cream', interiorBleed: true }),
    }),
    env
  );
  assert.equal(specRes.status, 200);
  const specJson = await specRes.json();
  assert.equal(specJson.data.spine_in, 0.5);
  assert.deepEqual(specJson.data.cover_wrap_px_300dpi, { width: 3825, height: 2775 });

  const auditRes = await worker.fetch(
    new Request('https://api.example.com/v1/kdp/bleed-gutter-audit', {
      method: 'POST',
      body: JSON.stringify({
        actualWidthIn: 6.0,
        actualHeightIn: 9.0,
        trim: '6x9',
        pages: 200,
        interiorBleed: true,
        insideMarginIn: 0.375,
      }),
    }),
    env
  );
  assert.equal(auditRes.status, 200);
  const auditJson = await auditRes.json();
  assert.equal(auditJson.verdict, 'FAIL');
  assert.equal(auditJson.issues.length, 2);

  const royalRes = await worker.fetch(
    new Request('https://api.example.com/v1/kdp/royalty-estimate', {
      method: 'POST',
      body: JSON.stringify({ trim: '6x9', pages: 200, paper: 'cream', listPriceUsd: 14.99 }),
    }),
    env
  );
  assert.equal(royalRes.status, 200);
  const royalJson = await royalRes.json();
  assert.equal(royalJson.data.print_cost_usd, 3.4);
  assert.equal(royalJson.data.royalty_60pct_usd, 5.59);
});

test('POST /v1/geo/audit-url scores high on compliant sites and catches bot/CSP/llms issues', async () => {
  const goodFetch = makeMockFetch({
    'https://good.example.com/': {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
      body: `<html><head><link rel="canonical" href="https://good.example.com/"><script type="application/ld+json">{"@type":"SoftwareApplication"}</script></head><body>ca-pub-2700548653982928</body></html>`,
    },
    'https://good.example.com/llms.txt': {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
      body: '# Good Site\n\n- [Home](https://good.example.com/)\n- [Tools](https://good.example.com/tools/)\n- [Submit](https://good.example.com/submit/)\n',
    },
    'https://good.example.com/robots.txt': {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
      body: 'User-agent: *\nAllow: /\n',
    },
  });

  const goodWorker = createHandler({ fetchImpl: goodFetch });
  const env = { ALLOW_UNAUTHENTICATED_DEMO: 'true' };

  const resGood = await goodWorker.fetch(
    new Request('https://api.example.com/v1/geo/audit-url', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://good.example.com/' }),
    }),
    env
  );
  assert.equal(resGood.status, 200);
  const goodJson = await resGood.json();
  assert.equal(goodJson.score, 100);
  assert.equal(goodJson.htmlSignals.detectedAdsenseTag, true);
  assert.equal(goodJson.llmsTxt.linkCount, 3);

  const badFetch = makeMockFetch({
    'https://bad.example.com/': {
      status: 200,
      headers: {
        'Content-Type': 'text/html',
        'Content-Security-Policy': "script-src 'self'",
      },
      body: '<html><head></head><body>No schema</body></html>',
    },
    'https://bad.example.com/robots.txt': {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
      body: 'User-agent: GPTBot\nDisallow: /\n',
    },
  });
  const badWorker = createHandler({ fetchImpl: badFetch });
  const resBad = await badWorker.fetch(
    new Request('https://api.example.com/v1/geo/audit-url', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://bad.example.com/' }),
    }),
    env
  );
  assert.equal(resBad.status, 200);
  const badJson = await resBad.json();
  assert.equal(badJson.score, 20);
  assert.equal(badJson.robotsTxt.allowsGPTBot, false);
  assert.equal(badJson.htmlSignals.hasBlockingCspHeader, true);
  assert.equal(badJson.llmsTxt.present, false);
});

test('SSRF protection blocks loopback, metadata IP, non-HTTP protocols, private redirects, and oversized streams', async () => {
  const redirectFetch = async (url) => {
    if (String(url).startsWith('https://redir.example.com/')) {
      return new Response('', {
        status: 302,
        headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
      });
    }
    return new Response('ok', { status: 200 });
  };
  const worker = createHandler({ fetchImpl: redirectFetch });
  const env = { ALLOW_UNAUTHENTICATED_DEMO: 'true', MAX_FETCH_BYTES: '64' };

  for (const blocked of [
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1:8080/',
    'http://[::1]/',
    'file:///etc/passwd',
    'https://redir.example.com/',
  ]) {
    const res = await worker.fetch(
      new Request('https://api.example.com/v1/geo/audit-url', {
        method: 'POST',
        body: JSON.stringify({ url: blocked }),
      }),
      env
    );
    assert.equal(res.status, 400, `Expected 400 for ${blocked}, got ${res.status}`);
  }

  // Test bounded streaming cap
  const bigStreamWorker = createHandler({
    fetchImpl: async () => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('<html>' + 'A'.repeat(256) + '</html>'));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/html' } });
    },
  });
  const bigRes = await bigStreamWorker.fetch(
    new Request('https://api.example.com/v1/geo/audit-url', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://big.example.com/', checkLlmsTxt: false, checkRobots: false }),
    }),
    { ALLOW_UNAUTHENTICATED_DEMO: 'true', MAX_FETCH_BYTES: '64' }
  );
  assert.equal(bigRes.status, 200);
  const bigJson = await bigRes.json();
  assert.equal(bigJson.truncatedHtml, true);
});

test('RapidAPI shared secret enforcement uses constant-time comparison and blocks unauthorized requests', async () => {
  const worker = createHandler();
  const env = { RAPIDAPI_PROXY_SECRET: 'super-secret-token-xyz' };

  const resNoHdr = await worker.fetch(
    new Request('https://api.example.com/v1/kdp/cover-wrap-spec', {
      method: 'POST',
      body: JSON.stringify({ pages: 200 }),
    }),
    env
  );
  assert.equal(resNoHdr.status, 401);

  const resWrong = await worker.fetch(
    new Request('https://api.example.com/v1/kdp/cover-wrap-spec', {
      method: 'POST',
      headers: { 'X-RapidAPI-Proxy-Secret': 'wrong-token' },
      body: JSON.stringify({ pages: 200 }),
    }),
    env
  );
  assert.equal(resWrong.status, 401);

  const resRight = await worker.fetch(
    new Request('https://api.example.com/v1/kdp/cover-wrap-spec', {
      method: 'POST',
      headers: { 'X-RapidAPI-Proxy-Secret': 'super-secret-token-xyz' },
      body: JSON.stringify({ pages: 200 }),
    }),
    env
  );
  assert.equal(resRight.status, 200);

  // Fail-closed checks when demo mode is disabled or secret is empty whitespace
  const resFailClosed = await worker.fetch(
    new Request('https://api.example.com/v1/kdp/cover-wrap-spec', {
      method: 'POST',
      body: JSON.stringify({ pages: 200 }),
    }),
    { ALLOW_UNAUTHENTICATED_DEMO: 'false', RAPIDAPI_PROXY_SECRET: '   ' }
  );
  assert.equal(resFailClosed.status, 401);
});

test('Apify Actor runner writes clean dataset output locally', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kdp-geo-apify-'));
  const rows = await runApifyActor({
    input: { mode: 'kdp_preflight', kdpJobs: [{ trim: '6x9', pages: 200, paper: 'cream', listPriceUsd: 14.99 }] },
    storageDir: tmpDir,
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].spec.spine_in, 0.5);
  assert.equal(rows[0].royalty.royalty_60pct_usd, 5.59);
  assert.ok(fs.existsSync(path.join(tmpDir, 'datasets', 'default', '000000001.json')));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('POST /v1/geo/article50-audit and Apify article50_audit/geo_audit modes evaluate EU AI Act Article 50 readiness', async () => {
  const fetchStub = makeMockFetch({
    'https://ai.example.com/': {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
      body: `<!doctype html><html><head>
        <link rel="canonical" href="https://ai.example.com/">
        <meta name="ai-disclosure" content="assisted" />
        <meta name="ai-provenance-standard" content="eu-ai-act-article-50;iptc-trainedAlgorithmicMedia" />
        <script type="application/ld+json">{"@type":"WebPage","digitalSourceType":"http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"}</script>
      </head><body>
        <aside class="uat-ai-disclosure" data-article-50="true">AI-Assisted Content</aside>
      </body></html>`,
    },
    'https://plain.example.com/': {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
      body: '<html><head></head><body>Plain HTML without AI provenance signals</body></html>',
    },
  });

  const worker = createHandler({ fetchImpl: fetchStub });
  const env = { ALLOW_UNAUTHENTICATED_DEMO: 'true' };

  const resCompliant = await worker.fetch(
    new Request('https://api.example.com/v1/geo/article50-audit', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://ai.example.com/' }),
    }),
    env
  );
  assert.equal(resCompliant.status, 200);
  const compliantJson = await resCompliant.json();
  assert.equal(compliantJson.score, 100);
  assert.equal(compliantJson.verdict, 'PASS');
  assert.equal(compliantJson.article50.detected, true);
  assert.equal(compliantJson.article50.metaDisclosure, 'assisted');
  assert.equal(compliantJson.article50.domDisclosure, true);
  assert.equal(compliantJson.article50.iptcTrainedAlgorithmicMedia, true);

  const resMissing = await worker.fetch(
    new Request('https://api.example.com/v1/geo/article50-audit', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://plain.example.com/' }),
    }),
    env
  );
  assert.equal(resMissing.status, 200);
  const missingJson = await resMissing.json();
  assert.equal(missingJson.score, 20);
  assert.equal(missingJson.verdict, 'MISSING');
  assert.equal(missingJson.article50.detected, false);

  const resBlocked = await worker.fetch(
    new Request('https://api.example.com/v1/geo/article50-audit', {
      method: 'POST',
      body: JSON.stringify({ url: 'http://127.0.0.1/' }),
    }),
    env
  );
  assert.equal(resBlocked.status, 400);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kdp-article50-apify-'));
  const rows = await runApifyActor({
    input: {
      mode: 'article50_audit',
      maxUrls: 1,
      startUrls: [{ url: 'https://ai.example.com/' }, { url: 'https://plain.example.com/' }],
    },
    storageDir: tmpDir,
    fetchImpl: fetchStub,
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].verdict, 'PASS');
  assert.equal(rows[0].article50Detected, true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('POST /v1/geo/structured-extract and Apify PPE billing + eventChargeLimitReached guard', async () => {
  const fetchStub = makeMockFetch({
    'https://docs.example.com/guide': {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
      body: `<!doctype html><html lang="en"><head>
        <title>B2B GEO Indexing Guide</title>
        <meta name="description" content="Complete technical breakdown for AI search readiness." />
        <meta property="og:title" content="B2B GEO Guide OG" />
        <link rel="canonical" href="https://docs.example.com/guide" />
        <script type="application/ld+json">{"@type":"TechArticle","name":"GEO Guide"}</script>
      </head><body>
        <h1>GEO Indexing Playbook</h1>
        <h2>Step 1: Add llms.txt</h2>
      </body></html>`,
    },
    'https://docs.example.com/second': {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
      body: '<html><head><title>Second Page</title></head><body><h1>Second</h1></body></html>',
    },
  });

  const worker = createHandler({ fetchImpl: fetchStub });
  const env = { ALLOW_UNAUTHENTICATED_DEMO: 'true' };
  const extRes = await worker.fetch(
    new Request('https://api.example.com/v1/geo/structured-extract', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://docs.example.com/guide' }),
    }),
    env
  );
  assert.equal(extRes.status, 200);
  const extJson = await extRes.json();
  assert.equal(extJson.title, 'B2B GEO Indexing Guide');
  assert.equal(extJson.openGraph.title, 'B2B GEO Guide OG');
  assert.deepEqual(extJson.headings.h1, ['GEO Indexing Playbook']);
  assert.deepEqual(extJson.jsonLdTypes, ['TechArticle']);

  // Verify Actor.charge calls & budget limit early stop
  const charged = [];
  const pushed = [];
  const stubSdk = {
    async init() {},
    async charge({ eventName, count }) {
      charged.push({ eventName, count });
      return { eventChargeLimitReached: eventName === 'structured-extract' && charged.length >= 3 };
    },
    async pushData(items) { pushed.push(...items); },
    async setValue() {},
    async exit() {},
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kdp-ppe-test-'));
  const rows = await runApifyActor({
    input: {
      mode: 'structured_extract',
      startUrls: [
        { url: 'https://docs.example.com/guide' },
        { url: 'https://docs.example.com/second' },
        { url: 'https://docs.example.com/guide' },
      ],
    },
    storageDir: tmpDir,
    fetchImpl: fetchStub,
    actorSdk: stubSdk,
  });

  assert.equal(rows.length, 1);
  assert.equal(pushed.length, 1);
  assert.deepEqual(charged.map((c) => c.eventName), ['actor-start', 'structured-extract', 'structured-extract']);
  const ppeSummary = JSON.parse(fs.readFileSync(path.join(tmpDir, 'key_value_stores', 'default', 'PPE_SUMMARY.json'), 'utf8'));
  assert.equal(ppeSummary.pricingModel, 'PAY_PER_EVENT');
  assert.equal(ppeSummary.haltedByChargeLimit, true);
  assert.ok(ppeSummary.totalEstimatedUsd > 0);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
