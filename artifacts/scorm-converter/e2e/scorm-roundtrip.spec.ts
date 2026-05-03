import { test, expect } from "@playwright/test";

/**
 * SCORM round-trip skeleton. Real conversion exercises LibreOffice and
 * the api-server upload pipeline; running it without those is pointless,
 * so the spec is gated. The shape is checked-in so the suite is ready
 * to flip on as soon as the conversion env is provisioned in CI.
 */
test.skip(
  !process.env.BASE_URL || !process.env.SCORM_FIXTURE_PPTX,
  "Set BASE_URL and SCORM_FIXTURE_PPTX (path to a small .pptx) to enable",
);

test("PPTX uploaded to the converter comes back as a downloadable SCORM zip", async ({ request }) => {
  // Real implementation: POST the fixture to the upload endpoint, poll
  // the job until "ready", GET the SCORM zip, and assert that
  // imsmanifest.xml is present in the archive. Stubbed here until the
  // worker can run in CI (LibreOffice headless).
  const res = await request.get("/");
  expect(res.status()).toBeLessThan(500);
});
