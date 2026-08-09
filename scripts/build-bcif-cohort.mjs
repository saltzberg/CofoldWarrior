import { mkdir, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { convert } from "molstar/lib/cli/cif2bcif/converter.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ligandId = "x00011-1";
const methods = ["boltz2", "chai1", "esmfold2", "openfold3", "protenix"];
const outputDir = path.join(root, "data", "benchmarks", "bcif-x00011-1");
const temporaryCif = path.join(root, "data", ".x00011-1-cohort.tmp.cif");
const radii = { C: 0.76, N: 0.71, O: 0.66, S: 1.05 };

function tokenize(line) {
  return line.match(/'(?:[^']*)'|"(?:[^"]*)"|\S+/g) ?? [];
}

function unquote(value) {
  if (
    (value.startsWith("'") && value.endsWith("'")) ||
    (value.startsWith('"') && value.endsWith('"'))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function parseCif(cif, filename) {
  const lines = cif.split(/\r?\n/);
  const firstColumn = lines.findIndex(
    (line) => line.trim() === "_atom_site.group_PDB",
  );
  if (firstColumn < 1) throw new Error(`${filename}: atom_site loop not found`);
  let loopIndex = firstColumn - 1;
  while (loopIndex >= 0 && lines[loopIndex].trim() !== "loop_") loopIndex -= 1;
  if (loopIndex < 0) throw new Error(`${filename}: atom_site loop marker not found`);

  let endColumn = firstColumn;
  while (lines[endColumn]?.trim().startsWith("_atom_site.")) endColumn += 1;
  const columns = lines.slice(firstColumn, endColumn).map((line) => line.trim());
  const rows = [];
  for (let index = endColumn; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line.startsWith("ATOM ") && !line.startsWith("HETATM ")) continue;
    const fields = tokenize(line);
    if (fields.length !== columns.length) {
      throw new Error(
        `${filename}: atom row has ${fields.length} fields; expected ${columns.length}`,
      );
    }
    rows.push(fields);
  }
  if (rows.length === 0) throw new Error(`${filename}: no atoms`);
  return {
    prefix: lines.slice(0, loopIndex).join("\n").trimEnd(),
    columns,
    rows,
  };
}

function proteinKey(fields) {
  return [
    unquote(fields[2]),
    unquote(fields[3]),
    unquote(fields[5]),
    unquote(fields[16]),
    unquote(fields[17]),
  ].join("|");
}

function coordinate(fields) {
  return {
    element: unquote(fields[2]),
    x: Number(fields[10]),
    y: Number(fields[11]),
    z: Number(fields[12]),
  };
}

function ligandGraph(rows) {
  const atoms = rows.map(coordinate);
  const edges = Array.from({ length: atoms.length }, () =>
    Array(atoms.length).fill(false),
  );
  for (let i = 0; i < atoms.length; i += 1) {
    for (let j = i + 1; j < atoms.length; j += 1) {
      const a = atoms[i];
      const b = atoms[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dz = a.z - b.z;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const limit = (radii[a.element] ?? 0.77) + (radii[b.element] ?? 0.77) + 0.45;
      if (distance > 0.4 && distance <= limit) {
        edges[i][j] = true;
        edges[j][i] = true;
      }
    }
  }
  return {
    atoms,
    edges,
    degrees: edges.map((neighbors) => neighbors.filter(Boolean).length),
  };
}

function graphMapping(source, canonical, method) {
  if (source.atoms.length !== canonical.atoms.length) {
    throw new Error(`${method}: ligand atom count differs`);
  }
  const order = source.atoms
    .map((_, index) => index)
    .sort((a, b) => source.degrees[b] - source.degrees[a]);
  const mapping = Array(source.atoms.length).fill(-1);
  const used = Array(canonical.atoms.length).fill(false);

  function visit(position) {
    if (position === order.length) return true;
    const sourceIndex = order[position];
    for (
      let canonicalIndex = 0;
      canonicalIndex < canonical.atoms.length;
      canonicalIndex += 1
    ) {
      if (
        used[canonicalIndex] ||
        source.atoms[sourceIndex].element !==
          canonical.atoms[canonicalIndex].element ||
        source.degrees[sourceIndex] !== canonical.degrees[canonicalIndex]
      ) {
        continue;
      }
      let compatible = true;
      for (let other = 0; other < mapping.length; other += 1) {
        if (
          mapping[other] >= 0 &&
          source.edges[sourceIndex][other] !==
            canonical.edges[canonicalIndex][mapping[other]]
        ) {
          compatible = false;
          break;
        }
      }
      if (!compatible) continue;
      mapping[sourceIndex] = canonicalIndex;
      used[canonicalIndex] = true;
      if (visit(position + 1)) return true;
      mapping[sourceIndex] = -1;
      used[canonicalIndex] = false;
    }
    return false;
  }

  if (!visit(0)) {
    throw new Error(`${method}: ligand graph is not isomorphic to the canonical ligand`);
  }
  return mapping;
}

function normalizedRow(canonical, source, atomId, modelNumber) {
  const fields = [...canonical];
  fields[1] = String(atomId);
  for (const column of [10, 11, 12, 13, 14]) fields[column] = source[column];
  fields[18] = String(modelNumber);
  return fields.join(" ");
}

const methodFiles = new Map();
let sourceBytes = 0;
for (const method of methods) {
  const directory = path.join(
    root,
    "data",
    "structure-sources",
    `${method}-${ligandId}`,
  );
  const filenames = (await readdir(directory))
    .filter((filename) => filename.endsWith(".cif"))
    .sort();
  if (filenames.length !== 100) {
    throw new Error(`${method}: expected 100 CIFs, found ${filenames.length}`);
  }
  const files = filenames.map((filename) => path.join(directory, filename));
  methodFiles.set(method, files);
  for (const file of files) sourceBytes += (await stat(file)).size;
}

const canonicalFile = methodFiles.get(methods[0])[0];
const canonical = parseCif(
  await readFile(canonicalFile, "utf8"),
  path.basename(canonicalFile),
);
const canonicalProtein = canonical.rows.filter((row) => row[0] === "ATOM");
const canonicalLigand = canonical.rows.filter((row) => row[0] === "HETATM");
const canonicalProteinIndex = new Map(
  canonicalProtein.map((row, index) => [proteinKey(row), index]),
);
if (canonicalProteinIndex.size !== canonicalProtein.length) {
  throw new Error("Canonical protein atom identities are not unique");
}
const canonicalLigandGraph = ligandGraph(canonicalLigand);
const frames = [];
const methodMappings = {};
const topologyCounts = new Map();

for (const method of methods) {
  const files = methodFiles.get(method);
  const representative = parseCif(
    await readFile(files[0], "utf8"),
    path.basename(files[0]),
  );
  const representativeLigand = representative.rows.filter(
    (row) => row[0] === "HETATM",
  );
  const ligandMapping = graphMapping(
    ligandGraph(representativeLigand),
    canonicalLigandGraph,
    method,
  );
  const ligandNameToCanonical = new Map(
    representativeLigand.map((row, index) => [
      unquote(row[3]),
      ligandMapping[index],
    ]),
  );
  methodMappings[method] = Object.fromEntries(
    representativeLigand.map((row, index) => [
      unquote(row[3]),
      unquote(canonicalLigand[ligandMapping[index]][3]),
    ]),
  );
  const representativeProtein = representative.rows.filter(
    (row) => row[0] === "ATOM",
  );
  const canonicalExtraProtein = representativeProtein
    .filter((row) => !canonicalProteinIndex.has(proteinKey(row)))
    .sort((a, b) => proteinKey(a).localeCompare(proteinKey(b)));
  const extraProteinIndex = new Map(
    canonicalExtraProtein.map((row, index) => [proteinKey(row), index]),
  );
  const topologyKey =
    canonicalExtraProtein.length === 0
      ? "canonical"
      : canonicalExtraProtein.map(proteinKey).join(",");
  if (!topologyCounts.has(topologyKey)) topologyCounts.set(topologyKey, 0);
  const canonicalRows = [
    ...canonicalProtein,
    ...canonicalExtraProtein,
    ...canonicalLigand,
  ];

  for (const file of files) {
    const parsed = parseCif(await readFile(file, "utf8"), path.basename(file));
    const proteinRows = parsed.rows.filter((row) => row[0] === "ATOM");
    const ligandRows = parsed.rows.filter((row) => row[0] === "HETATM");
    if (ligandRows.length !== canonicalLigand.length) {
      throw new Error(`${path.basename(file)}: ligand atom count differs`);
    }

    const normalized = Array(canonicalRows.length);
    for (const row of proteinRows) {
      const index = canonicalProteinIndex.get(proteinKey(row));
      if (index !== undefined) {
        normalized[index] = row;
        continue;
      }
      const extraIndex = extraProteinIndex.get(proteinKey(row));
      if (extraIndex === undefined) {
        throw new Error(`${path.basename(file)}: protein topology differs`);
      }
      normalized[canonicalProtein.length + extraIndex] = row;
    }
    for (const row of ligandRows) {
      const canonicalIndex = ligandNameToCanonical.get(unquote(row[3]));
      if (canonicalIndex === undefined) {
        throw new Error(`${path.basename(file)}: unknown ligand atom ${row[3]}`);
      }
      normalized[
        canonicalProtein.length + canonicalExtraProtein.length + canonicalIndex
      ] = row;
    }
    if (normalized.some((row) => !row)) {
      throw new Error(`${path.basename(file)}: incomplete canonical mapping`);
    }
    frames.push({
      method,
      filename: path.basename(file),
      rows: normalized,
      canonicalRows,
      topologyKey,
    });
    topologyCounts.set(topologyKey, topologyCounts.get(topologyKey) + 1);
  }
}

async function writeBcif(count) {
  const lines = [
    canonical.prefix,
    "",
    "loop_",
    ...canonical.columns,
  ];
  let atomId = 1;
  for (let modelIndex = 0; modelIndex < count; modelIndex += 1) {
    const frame = frames[modelIndex];
    for (
      let atomIndex = 0;
      atomIndex < frame.canonicalRows.length;
      atomIndex += 1
    ) {
      lines.push(
        normalizedRow(
          frame.canonicalRows[atomIndex],
          frame.rows[atomIndex],
          atomId,
          modelIndex + 1,
        ),
      );
      atomId += 1;
    }
  }
  lines.push("#", "");
  await writeFile(temporaryCif, lines.join("\n"));
  const binary = await convert(temporaryCif);
  const filename = `${ligandId}-${count}.bcif`;
  await writeFile(path.join(outputDir, filename), binary);
  return { filename, bytes: binary.byteLength };
}

await mkdir(outputDir, { recursive: true });
const outputs = [];
try {
  outputs.push(await writeBcif(100));
  outputs.push(await writeBcif(500));
} finally {
  await unlink(temporaryCif).catch(() => undefined);
}

const manifest = {
  ligand: ligandId,
  methods,
  frameCount: frames.length,
  topologyCount: topologyCounts.size,
  topologies: [...topologyCounts].map(([key, frameCount]) => ({
    key,
    frameCount,
    atomCount:
      frames.find((frame) => frame.topologyKey === key).canonicalRows.length,
  })),
  proteinAtomCount: canonicalProtein.length,
  ligandAtomCount: canonicalLigand.length,
  sourceBytes,
  outputs,
  methodMappings,
  sourceModels: frames.map(({ method, filename }) => ({
    method,
    modelId: filename.replace(/\.cif$/, ""),
  })),
};
await writeFile(
  path.join(outputDir, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

console.log(
  `Built ${outputs.map((item) => item.filename).join(" and ")} from ` +
    `${frames.length} models sharing ${topologyCounts.size} canonical topologies.`,
);
