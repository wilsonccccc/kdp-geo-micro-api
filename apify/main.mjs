import fs from 'node:fs';
import path from 'node:path';
import { auditArticle50Compliance, auditSiteGeo, extractStructuredSignals } from '../src/geoAuditor.mjs';
import { computeCoverWrapSpec, estimateUsPaperbackRoyalty } from '../src/kdpMath.mjs';
import { createPpeBilling, resolveApifySdk } from './ppeBilling.mjs';

export async function runApifyActor({ input, storageDir = path.resolve('storage'), fetchImpl = fetch, actorSdk = undefined } = {}) {
  const sdk = await resolveApifySdk(actorSdk);
  if (sdk && typeof sdk.init === 'function') {
    await sdk.init();
  }

  let payload = input;
  if (!payload && sdk && typeof sdk.getInput === 'function') {
    payload = await sdk.getInput();
  }
  if (!payload) {
    const cliArg = process.argv[2];
    if (cliArg && cliArg.trim().startsWith('{')) {
      payload = JSON.parse(cliArg);
    } else {
      const inputPath = path.join(storageDir, 'key_value_stores', 'default', 'INPUT.json');
      payload = fs.existsSync(inputPath)
        ? JSON.parse(fs.readFileSync(inputPath, 'utf8'))
        : { mode: 'kdp_preflight', kdpJobs: [{ trim: '6x9', pages: 200, paper: 'cream', interiorBleed: true, listPriceUsd: 14.99 }] };
    }
  }

  const ppe = createPpeBilling({ actorSdk: sdk });
  await ppe.charge('actor-start', 1);

  const mode = payload.mode || (Array.isArray(payload.startUrls) ? 'geo_audit' : 'kdp_preflight');
  const maxUrls = Math.max(1, Math.min(100, Number(payload.maxUrls) || 25));
  const timeoutMs = Math.max(500, Math.min(8000, Number(payload.timeoutMs) || 5000));
  const results = [];

  if (!ppe.isLimitReached()) {
    if (mode === 'geo_audit' || mode === 'article50_audit' || mode === 'structured_extract') {
      const urls = (payload.startUrls || [])
        .map((entry) => (typeof entry === 'string' ? entry : entry?.url))
        .filter(Boolean)
        .slice(0, maxUrls);

      const eventName =
        mode === 'article50_audit'
          ? 'article50-url-audit'
          : mode === 'structured_extract'
            ? 'structured-extract'
            : 'geo-url-audit';

      for (const url of urls) {
        const charge = await ppe.charge(eventName, 1);
        if (charge.eventChargeLimitReached) break;
        try {
          if (mode === 'article50_audit') {
            const res = await auditArticle50Compliance({ url, timeoutMs }, { fetchImpl });
            results.push({
              mode: 'article50_audit',
              url: res.auditedUrl,
              article50Detected: Boolean(res.article50?.detected),
              issues: res.recommendations,
              ...res,
            });
          } else if (mode === 'structured_extract') {
            const res = await extractStructuredSignals({ url, timeoutMs }, { fetchImpl });
            results.push({
              mode: 'structured_extract',
              url: res.auditedUrl,
              verdict: res.httpStatus >= 200 && res.httpStatus < 300 ? 'OK' : 'HTTP_ERROR',
              issues: [],
              ...res,
            });
          } else {
            const res = await auditSiteGeo({ url, timeoutMs }, { fetchImpl });
            const verdict = res.score >= 80 ? 'PASS' : res.score >= 50 ? 'REVIEW' : 'FAIL';
            results.push({
              mode: 'geo_audit',
              url: res.auditedUrl,
              verdict,
              article50Detected: Boolean(res.article50?.detected),
              issues: res.recommendations,
              ...res,
            });
          }
        } catch (err) {
          results.push({
            mode,
            url,
            ok: false,
            score: 0,
            verdict: 'ERROR',
            article50Detected: false,
            issues: [err instanceof Error ? err.message : String(err)],
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    } else {
      const jobs = Array.isArray(payload.kdpJobs) && payload.kdpJobs.length > 0 ? payload.kdpJobs : [payload];
      for (const job of jobs) {
        const charge = await ppe.charge('kdp-preflight-job', 1);
        if (charge.eventChargeLimitReached) break;
        const spec = computeCoverWrapSpec(job);
        const royalty = job.listPriceUsd !== undefined ? estimateUsPaperbackRoyalty(job) : null;
        results.push({ mode: 'kdp_preflight', spec, ...(royalty ? { royalty } : {}) });
      }
    }
  }

  const ppeSummary = ppe.getSummary();

  if (sdk && typeof sdk.pushData === 'function') {
    if (results.length > 0) await sdk.pushData(results);
    if (typeof sdk.setValue === 'function') await sdk.setValue('PPE_SUMMARY', ppeSummary);
    if (typeof sdk.exit === 'function') await sdk.exit();
  }

  const datasetDir = path.join(storageDir, 'datasets', 'default');
  const kvsDir = path.join(storageDir, 'key_value_stores', 'default');
  fs.mkdirSync(datasetDir, { recursive: true });
  fs.mkdirSync(kvsDir, { recursive: true });
  results.forEach((row, idx) => {
    const file = path.join(datasetDir, `${String(idx + 1).padStart(9, '0')}.json`);
    fs.writeFileSync(file, JSON.stringify(row, null, 2), 'utf8');
  });
  fs.writeFileSync(path.join(kvsDir, 'PPE_SUMMARY.json'), JSON.stringify(ppeSummary, null, 2), 'utf8');

  return results;
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('main.mjs')) {
  const out = await runApifyActor();
  console.log(JSON.stringify(out, null, 2));
}
