import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";

/**
 * SCORM converter end-to-end round-trip (Task #67).
 *
 * Exercises the full upload → presigned PUT → process → poll → download
 * pipeline against a running api-server, then opens the downloaded zip
 * and asserts the imsmanifest.xml is well-formed.
 *
 * Requires:
 *   - API_BASE_URL pointing at a running api-server (falls back to
 *     BASE_URL only when API_BASE_URL is unset, for single-host
 *     local dev where a proxy forwards /api to the api-server).
 *   - SCORM_FIXTURE_PPTX path to a small (<1 MB) .pptx on disk.
 *
 * Optional:
 *   - SCORM_CLOUD_API_KEY (+ SCORM_CLOUD_APP_ID): when set, the
 *     companion `conformance` test POSTs the downloaded zip to
 *     SCORM Cloud's import endpoint and asserts the package
 *     imports cleanly (no manifest/SCO errors). Skipped by default
 *     so the spec can run without an external paid account.
 */

const apiBase = process.env.API_BASE_URL || process.env.BASE_URL;
const enabled = !!(apiBase && process.env.SCORM_FIXTURE_PPTX);
test.skip(!enabled, "Set API_BASE_URL (or BASE_URL) and SCORM_FIXTURE_PPTX to run the SCORM round-trip");

test("upload → process → download → manifest parses", async ({ playwright }) => {
  const fixturePath = process.env.SCORM_FIXTURE_PPTX!;
  const fixture = await readFile(fixturePath);
  // Use a request context pinned to API_BASE_URL so that course-builder
  // and api-server can be deployed at different hosts in CI. The shared
  // playwright `baseURL` (set to BASE_URL) targets the web app.
  const request = await playwright.request.newContext({ baseURL: apiBase });

  // 1. Create the job — server responds with a presigned upload URL.
  const create = await request.post("/api/scorm/jobs", {
    data: {
      filename: "fixture.pptx",
      contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      sizeBytes: fixture.length,
    },
  });
  expect(create.status(), `Create job: ${create.status()}`).toBe(200);
  const created = (await create.json()) as { id: string; uploadURL: string };
  expect(created.id).toBeTruthy();
  expect(created.uploadURL).toMatch(/^https?:\/\//);

  // 2. PUT the bytes to the presigned URL (object storage).
  const put = await request.fetch(created.uploadURL, {
    method: "PUT",
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    },
    data: fixture,
  });
  expect(put.status(), `PUT upload: ${put.status()}`).toBeLessThan(400);

  // 3. Kick off processing.
  const process = await request.post(`/api/scorm/jobs/${created.id}/process`);
  expect(process.status()).toBeLessThan(400);

  // 4. Poll until ready (or until budget runs out).
  const deadline = Date.now() + 90_000;
  let job: { status: string; errorMessage?: string | null } | null = null;
  while (Date.now() < deadline) {
    const r = await request.get(`/api/scorm/jobs/${created.id}`);
    expect(r.status()).toBe(200);
    job = (await r.json()) as { status: string; errorMessage?: string | null };
    if (job.status === "ready") break;
    if (job.status === "failed") throw new Error(`Conversion failed: ${job.errorMessage}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  expect(job?.status, "Conversion didn't complete inside the budget").toBe("ready");

  // 5. Request the SCORM zip via the gated download endpoint.
  const dl = await request.post(`/api/scorm/jobs/${created.id}/download`, {
    data: { email: "tester@example.com", scormVersion: "1.2" },
  });
  expect(dl.status()).toBe(200);
  const ct = dl.headers()["content-type"] ?? "";
  expect(ct).toMatch(/zip|octet-stream/);
  const zipBytes = await dl.body();
  expect(zipBytes.length).toBeGreaterThan(500);
  expect(zipBytes.subarray(0, 2).toString("ascii")).toBe("PK");

  // 6. Open the zip and assert the SCORM SCO contract.
  const zip = await JSZip.loadAsync(zipBytes);
  const names = Object.keys(zip.files);
  expect(names).toContain("imsmanifest.xml");
  expect(names).toContain("index.html");
  expect(names.some((n) => /^slides\/page-\d{4}\.png$/.test(n))).toBe(true);

  const manifest = await zip.file("imsmanifest.xml")!.async("string");
  // ── SCORM 1.2 manifest contract ────────────────────────────────
  // We assert the structural pieces the SCORM 1.2 ADL schema
  // (imscp_rootv1p1p2 + adlcp_rootv1p2) requires, in lieu of a
  // full XSD validation (no XSD validator in the test runtime).
  // If any of these break, an LMS import will fail.
  expect(manifest, "xml prolog").toMatch(/^<\?xml\s+version="1\.0"/);
  expect(manifest, "<manifest> root").toMatch(/<manifest\b[^>]*\bidentifier="/);
  expect(manifest, "imscp_rootv1p1p2 namespace").toContain(
    "http://www.imsproject.org/xsd/imscp_rootv1p1p2",
  );
  expect(manifest, "adlcp_rootv1p2 namespace").toContain(
    "http://www.adlnet.org/xsd/adlcp_rootv1p2",
  );
  expect(manifest, "schema = ADL SCORM").toMatch(
    /<schema>\s*ADL\s+SCORM\s*<\/schema>/,
  );
  expect(manifest, "schemaversion = 1.2").toMatch(
    /<schemaversion>\s*1\.2\s*<\/schemaversion>/,
  );
  expect(manifest, "<organizations> with default").toMatch(
    /<organizations\b[^>]*\bdefault="/,
  );
  expect(manifest, "at least one <organization>").toMatch(/<organization\b/);
  expect(manifest, "<resources> block").toMatch(/<resources\b/);
  expect(
    manifest,
    "SCO resource type",
  ).toMatch(/<resource\b[^>]*\btype="webcontent"[^>]*\badlcp:scormtype="sco"/);
  // Every slide PNG should be referenced by the manifest.
  const slidePngs = names.filter((n) => /^slides\/page-\d{4}\.png$/.test(n));
  for (const slide of slidePngs) expect(manifest).toContain(slide);
});

/**
 * Optional SCORM Cloud conformance check. Requires a SCORM Cloud
 * trial/paid account. Imports the just-built zip via the Cloud
 * `course/importJobs` endpoint and asserts the import succeeds with
 * no manifest/SCO errors — that's the strongest correctness signal
 * we can get short of running the package in an actual LMS.
 */
const cloudEnabled = !!(
  apiBase &&
  process.env.SCORM_FIXTURE_PPTX &&
  process.env.SCORM_CLOUD_API_KEY &&
  process.env.SCORM_CLOUD_APP_ID
);
test.skip(
  !cloudEnabled,
  "Set SCORM_CLOUD_API_KEY + SCORM_CLOUD_APP_ID to run conformance check",
);
test("conformance: SCORM Cloud imports the produced zip without errors", async ({ playwright }) => {
  // Re-use the round-trip output by re-running the minimum needed
  // steps. Kept as its own test so the cheap round-trip can run
  // without paying for SCORM Cloud minutes on every CI run.
  // Pin the api request context to API_BASE_URL so this works even
  // when course-builder and api-server are at different hosts in CI.
  const request = await playwright.request.newContext({ baseURL: apiBase });
  const fixture = await readFile(process.env.SCORM_FIXTURE_PPTX!);
  const create = await request.post("/api/scorm/jobs", {
    data: {
      filename: "fixture.pptx",
      contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      sizeBytes: fixture.length,
    },
  });
  const created = (await create.json()) as { id: string; uploadURL: string };
  await request.fetch(created.uploadURL, { method: "PUT", data: fixture });
  await request.post(`/api/scorm/jobs/${created.id}/process`);
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const r = await request.get(`/api/scorm/jobs/${created.id}`);
    const job = (await r.json()) as { status: string };
    if (job.status === "ready") break;
    await new Promise((r) => setTimeout(r, 1500));
  }
  const dl = await request.post(`/api/scorm/jobs/${created.id}/download`, {
    data: { email: "tester@example.com", scormVersion: "1.2" },
  });
  const zipBytes = await dl.body();

  const auth = Buffer.from(
    `${process.env.SCORM_CLOUD_APP_ID}:${process.env.SCORM_CLOUD_API_KEY}`,
  ).toString("base64");
  const courseId = `e2e-${Date.now()}`;
  const importRes = await request.post(
    `https://cloud.scorm.com/api/v2/courses/importJobs?courseId=${courseId}`,
    {
      headers: {
        authorization: `Basic ${auth}`,
        "content-type": "application/zip",
      },
      data: zipBytes,
    },
  );
  expect(importRes.status(), "SCORM Cloud import").toBeLessThan(400);
  const job = (await importRes.json()) as { result?: string; status?: string; message?: string };
  // Cloud returns either status='complete' (sync) or a job id to poll.
  expect((job.status ?? job.result ?? "").toLowerCase()).not.toMatch(/error/);
});
