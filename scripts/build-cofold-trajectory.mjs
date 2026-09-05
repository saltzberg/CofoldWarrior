import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(
  root,
  "data",
  "structure-sources",
  "boltz2-x00011-1",
);
const outputDir = path.join(
  root,
  "public",
  "examples",
  "pxr-mini",
  "structures",
  "x00011-1-boltz2",
);
function atomKey(fields) {
  return [
    fields[0],
    fields[2],
    fields[3],
    fields[5],
    fields[16],
    fields[17],
  ].join("|");
}

function parseAtoms(cif, filename) {
  const rows = cif
    .split(/\r?\n/)
    .filter((line) => line.startsWith("ATOM ") || line.startsWith("HETATM "))
    .map((line) => line.trim().split(/\s+/));

  if (rows.length === 0) {
    throw new Error(`${filename}: no atom_site rows`);
  }

  const atoms = new Map();
  for (const fields of rows) {
    if (fields.length < 19) {
      throw new Error(`${filename}: incomplete atom_site row`);
    }
    const key = atomKey(fields);
    if (atoms.has(key)) {
      throw new Error(`${filename}: duplicate atom identity ${key}`);
    }
    atoms.set(key, {
      x: Number(fields[10]),
      y: Number(fields[11]),
      z: Number(fields[12]),
    });
  }
  return { atoms, rows };
}

function makeDcd(frames, atomCount) {
  const headerBytes = 92;
  const titleBytes = 92;
  const atomCountBytes = 12;
  const coordinateBlockBytes = atomCount * 4 + 8;
  const frameBytes = coordinateBlockBytes * 3;
  const buffer = Buffer.alloc(
    headerBytes + titleBytes + atomCountBytes + frameBytes * frames.length,
  );
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

  // CHARMM-style DCD with no unit-cell or fourth-coordinate blocks.
  view.setInt32(0, 84, true);
  buffer.write("CORD", 4, "ascii");
  view.setInt32(8, frames.length, true);
  view.setInt32(12, 0, true);
  view.setInt32(16, 1, true);
  view.setFloat32(44, 1, true);
  view.setInt32(88, 84, true);

  view.setInt32(92, 84, true);
  view.setInt32(96, 1, true);
  buffer.write(
    "Cofold Explorer: shared topology coordinate ensemble".padEnd(80, " "),
    100,
    80,
    "ascii",
  );
  view.setInt32(180, 84, true);

  view.setInt32(184, 4, true);
  view.setInt32(188, atomCount, true);
  view.setInt32(192, 4, true);

  let offset = 196;
  for (const frame of frames) {
    for (const axis of ["x", "y", "z"]) {
      const byteLength = atomCount * 4;
      view.setInt32(offset, byteLength, true);
      offset += 4;
      for (let atomIndex = 0; atomIndex < atomCount; atomIndex += 1) {
        view.setFloat32(offset, frame[atomIndex][axis], true);
        offset += 4;
      }
      view.setInt32(offset, byteLength, true);
      offset += 4;
    }
  }
  return buffer;
}

const filenames = (await readdir(sourceDir))
  .filter((filename) => filename.endsWith(".cif"))
  .sort();

if (filenames.length !== 100) {
  throw new Error(`Expected 100 CIF files, found ${filenames.length}`);
}

const firstCif = await readFile(path.join(sourceDir, filenames[0]), "utf8");
const first = parseAtoms(firstCif, filenames[0]);
const canonicalKeys = first.rows.map(atomKey);
const frames = [];

for (const filename of filenames) {
  const cif = await readFile(path.join(sourceDir, filename), "utf8");
  const { atoms } = parseAtoms(cif, filename);
  if (atoms.size !== canonicalKeys.length) {
    throw new Error(
      `${filename}: topology has ${atoms.size} atoms; expected ${canonicalKeys.length}`,
    );
  }
  const frame = canonicalKeys.map((key) => {
    const coordinate = atoms.get(key);
    if (!coordinate) {
      throw new Error(`${filename}: topology differs at ${key}`);
    }
    return coordinate;
  });
  frames.push(frame);
}

await mkdir(outputDir, { recursive: true });
await mkdir(path.join(outputDir, "models"), { recursive: true });
await writeFile(path.join(outputDir, "topology.cif"), firstCif);
for (let index = 0; index < filenames.length; index += 1) {
  await writeFile(
    path.join(
      outputDir,
      "models",
      `${filenames[index].replace(/\.cif$/, "")}.dcd`,
    ),
    makeDcd([frames[index]], canonicalKeys.length),
  );
}

console.log(
  `Built ${frames.length} single-model coordinate files with 1 shared ${canonicalKeys.length}-atom topology.`,
);
