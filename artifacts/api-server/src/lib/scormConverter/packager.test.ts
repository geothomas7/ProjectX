import { describe, expect, test } from "vitest";
import JSZip from "jszip";
import { buildScormZipBuffer } from "./packager";

/**
 * SCORM round-trip test (regression for Task #67).
 *
 * Builds a tiny package end-to-end using the real `buildScormZipBuffer`
 * production code path, then re-opens the resulting zip and asserts:
 *   - The zip is a valid PKZip archive.
 *   - Required SCORM files are present (imsmanifest.xml, index.html,
 *     viewer assets, slide PNGs).
 *   - The manifest references the correct SCORM version XSD and lists
 *     the slide PNGs as resources (no broken refs).
 *   - The bundled SCORM-Again runtime is included.
 *
 * Both SCORM 1.2 and 2004 paths are exercised.
 */

function tinyPng(): Buffer {
  // 1x1 transparent PNG, ~70 bytes — enough to be a valid attachment in
  // the package without making the test slow.
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAukB9o2RkhsAAAAASUVORK5CYII=",
    "base64",
  );
}

describe.each([
  { version: "1.2" as const, manifestSchemaHint: "1.2" },
  { version: "2004" as const, manifestSchemaHint: "2004" },
])("buildScormZipBuffer (SCORM $version round-trip)", ({ version, manifestSchemaHint }) => {
  test("produces a valid zip with manifest, index, viewer, and slide PNGs", async () => {
    const buf = await buildScormZipBuffer({
      courseTitle: "Round Trip Test Course",
      scormVersion: version,
      slides: [
        { index: 0, filename: "page-0001.png", png: tinyPng(), width: 1, height: 1 },
        { index: 1, filename: "page-0002.png", png: tinyPng(), width: 1, height: 1 },
      ],
    });

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(200);
    // PKZip magic.
    expect(buf.subarray(0, 2).toString("ascii")).toBe("PK");

    const zip = await JSZip.loadAsync(buf);
    const fileNames = Object.keys(zip.files);

    // Required SCORM SCO contents.
    expect(fileNames).toContain("imsmanifest.xml");
    expect(fileNames).toContain("index.html");
    expect(
      fileNames.some(
        (n) => n.endsWith("scorm-api.js") || n.endsWith("scorm-again.min.js") || n.endsWith("scorm-again.js"),
      ),
    ).toBe(true);
    // Filename comes from the packager's own zero-padded scheme (4 digits)
    // — assert presence of a slide PNG matching that pattern, not a
    // hard-coded literal so future padding tweaks don't cascade.
    const slidePngs = fileNames.filter((n) => /^slides\/page-\d{4}\.png$/.test(n));
    expect(slidePngs.length).toBe(2);

    const manifest = await zip.file("imsmanifest.xml")!.async("string");
    expect(manifest.length).toBeGreaterThan(50);
    // Manifest must list the actual slides as referenced files so the
    // LMS doesn't 404 on launch.
    for (const slide of slidePngs) {
      expect(manifest).toContain(slide);
    }
    // Version-specific schema hints (1.2 vs 2004) must match the build.
    expect(manifest).toContain(manifestSchemaHint);

    // Slide payload preserved byte-for-byte through the zip.
    const slideBytes = await zip.file(slidePngs[0])!.async("nodebuffer");
    expect(slideBytes.equals(tinyPng())).toBe(true);
  });
});
