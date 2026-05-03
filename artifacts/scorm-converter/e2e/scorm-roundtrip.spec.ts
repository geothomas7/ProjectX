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
 *   - BASE_URL pointing at a running api-server (or its proxy).
 *   - SCORM_FIXTURE_PPTX path to a small (<1 MB) .pptx on disk.
 *
 * Optional:
 *   - SCORM_CLOUD_KEY: when set, future iterations should POST the
 *     downloaded zip to SCORM Cloud's conformance test API and assert
 *     the run succeeds. Left as a follow-up so this spec doesn't
 *     require an external paid account to run.
 */

const enabled = !!(process.env.BASE_URL && process.env.SCORM_FIXTURE_PPTX);
test.skip(!enabled, "Set BASE_URL and SCORM_FIXTURE_PPTX to run the SCORM round-trip");

test("upload → process → download → manifest parses", async ({ request }) => {
  const fixturePath = process.env.SCORM_FIXTURE_PPTX!;
  const fixture = await readFile(fixturePath);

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
  // Schema location must reference SCORM 1.2 since that's what we asked for.
  expect(manifest).toContain("1.2");
  // Every slide PNG should be referenced by the manifest.
  const slidePngs = names.filter((n) => /^slides\/page-\d{4}\.png$/.test(n));
  for (const slide of slidePngs) expect(manifest).toContain(slide);
});
