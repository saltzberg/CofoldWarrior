import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildQuantizedOverviewCif,
  type QuantizedOverviewManifest,
} from "./quantizedCofold";

const assetRoot = path.resolve(
  process.cwd(),
  "public",
  "structures",
  "overviews",
  "x00011-1",
);

describe("quantized cofold overview", () => {
  it("decodes the 500-pose asset into one model and one protein backbone", async () => {
    const manifest = JSON.parse(
      await readFile(path.join(assetRoot, "manifest.json"), "utf8"),
    ) as QuantizedOverviewManifest;
    const coordinates = await readFile(
      path.join(assetRoot, manifest.coordinateFile),
    );
    const overview = buildQuantizedOverviewCif(
      manifest,
      coordinates.buffer.slice(
        coordinates.byteOffset,
        coordinates.byteOffset + coordinates.byteLength,
      ),
      500,
    );

    expect(overview.poseCount).toBe(500);
    expect(overview.coordinateBytes).toBe(46_096);
    expect(overview.maxErrorAngstrom).toBeLessThan(0.001);
    expect(overview.cif.match(/^ATOM /gm)).toHaveLength(1_172);
    expect(overview.cif.match(/^HETATM /gm)).toHaveLength(6_500);
    expect(overview.cif).toContain("L500 6");
  });
});
