import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MinimizeRmsd } from "molstar/lib/mol-math/linear-algebra/3d/minimize-rmsd.js";
import { Vec3 } from "molstar/lib/mol-math/linear-algebra/3d/vec3.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ligandId = "x00011-1";
const methods = ["boltz2", "chai1", "esmfold2", "openfold3", "protenix"];
const outputDir = path.join(
  root,
  "public",
  "structures",
  "overviews",
  ligandId,
);
const radii = { C: 0.76, N: 0.71, O: 0.66, S: 1.05 };
const backboneAtomNames = new Set(["N", "CA", "C", "O"]);
const headerBytes = 64;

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

  let endColumn = firstColumn;
  while (lines[endColumn]?.trim().startsWith("_atom_site.")) endColumn += 1;
  const columns = lines.slice(firstColumn, endColumn).map((line) => line.trim());
  const column = Object.fromEntries(
    columns.map((name, index) => [name.slice("_atom_site.".length), index]),
  );
  const required = [
    "group_PDB",
    "type_symbol",
    "label_atom_id",
    "label_comp_id",
    "Cartn_x",
    "Cartn_y",
    "Cartn_z",
    "auth_seq_id",
    "auth_asym_id",
  ];
  for (const name of required) {
    if (column[name] === undefined) {
      throw new Error(`${filename}: atom_site.${name} is missing`);
    }
  }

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
  return { column, rows };
}

function value(parsed, row, name) {
  return unquote(row[parsed.column[name]]);
}

function coordinate(parsed, row) {
  return [
    Number(value(parsed, row, "Cartn_x")),
    Number(value(parsed, row, "Cartn_y")),
    Number(value(parsed, row, "Cartn_z")),
  ];
}

function proteinKey(parsed, row) {
  return [
    value(parsed, row, "type_symbol"),
    value(parsed, row, "label_atom_id"),
    value(parsed, row, "label_comp_id"),
    value(parsed, row, "auth_seq_id"),
    value(parsed, row, "auth_asym_id"),
  ].join("|");
}

function atomMetadata(parsed, row) {
  return [
    value(parsed, row, "type_symbol"),
    value(parsed, row, "label_atom_id"),
    value(parsed, row, "label_comp_id"),
    Number(value(parsed, row, "auth_seq_id")),
    value(parsed, row, "auth_asym_id"),
  ];
}

function ligandGraph(parsed, rows) {
  const atoms = rows.map((row) => ({
    element: value(parsed, row, "type_symbol"),
    coordinate: coordinate(parsed, row),
  }));
  const edges = Array.from({ length: atoms.length }, () =>
    Array(atoms.length).fill(false),
  );
  for (let i = 0; i < atoms.length; i += 1) {
    for (let j = i + 1; j < atoms.length; j += 1) {
      const a = atoms[i];
      const b = atoms[j];
      const dx = a.coordinate[0] - b.coordinate[0];
      const dy = a.coordinate[1] - b.coordinate[1];
      const dz = a.coordinate[2] - b.coordinate[2];
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const limit =
        (radii[a.element] ?? 0.77) + (radii[b.element] ?? 0.77) + 0.45;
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
    throw new Error(`${method}: ligand graph does not match the canonical ligand`);
  }
  return mapping;
}

function positions(rows) {
  const result = MinimizeRmsd.Positions.empty(rows.length);
  for (let index = 0; index < rows.length; index += 1) {
    const point = rows[index];
    result.x[index] = point[0];
    result.y[index] = point[1];
    result.z[index] = point[2];
  }
  return result;
}

function transformed(point, transform) {
  const output = Vec3();
  Vec3.transformMat4(output, Vec3.create(point[0], point[1], point[2]), transform);
  return [output[0], output[1], output[2]];
}

function quantize(coordinates, backboneAtomCount, poseCount, ligandAtomCount) {
  const minimum = [Infinity, Infinity, Infinity];
  const maximum = [-Infinity, -Infinity, -Infinity];
  for (const point of coordinates) {
    for (let axis = 0; axis < 3; axis += 1) {
      minimum[axis] = Math.min(minimum[axis], point[axis]);
      maximum[axis] = Math.max(maximum[axis], point[axis]);
    }
  }
  const scale = minimum.map((value, axis) =>
    maximum[axis] === value ? 1 : (maximum[axis] - value) / 65_535,
  );
  const buffer = new ArrayBuffer(headerBytes + coordinates.length * 3 * 2);
  const bytes = new Uint8Array(buffer);
  bytes.set(new TextEncoder().encode("CFQ16LE\0"), 0);
  const header = new DataView(buffer);
  header.setUint32(8, 1, true);
  header.setUint32(12, coordinates.length, true);
  header.setUint32(16, backboneAtomCount, true);
  header.setUint32(20, poseCount, true);
  header.setUint32(24, ligandAtomCount, true);
  for (let axis = 0; axis < 3; axis += 1) {
    header.setFloat32(32 + axis * 4, minimum[axis], true);
    header.setFloat32(44 + axis * 4, scale[axis], true);
  }
  const output = new Uint16Array(buffer, headerBytes);
  for (let atom = 0; atom < coordinates.length; atom += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      output[atom * 3 + axis] = Math.round(
        (coordinates[atom][axis] - minimum[axis]) / scale[axis],
      );
    }
  }
  return {
    buffer,
    minimum,
    maximum,
    scale,
    maxError: Math.sqrt(scale.reduce((sum, value) => sum + value ** 2, 0)) / 2,
  };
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
const canonicalProtein = canonical.rows.filter(
  (row) => value(canonical, row, "group_PDB") === "ATOM",
);
const canonicalBackbone = canonicalProtein.filter((row) =>
  backboneAtomNames.has(value(canonical, row, "label_atom_id")),
);
const canonicalCalphas = canonicalProtein.filter(
  (row) => value(canonical, row, "label_atom_id") === "CA",
);
const canonicalLigand = canonical.rows.filter(
  (row) => value(canonical, row, "group_PDB") === "HETATM",
);
const canonicalLigandGraph = ligandGraph(canonical, canonicalLigand);
const canonicalCaCoordinates = canonicalCalphas.map((row) =>
  coordinate(canonical, row),
);
const targetPositions = positions(canonicalCaCoordinates);
const coordinates = canonicalBackbone.map((row) => coordinate(canonical, row));
const poses = [];
const alignmentRmsds = [];

for (const method of methods) {
  const files = methodFiles.get(method);
  const representative = parseCif(
    await readFile(files[0], "utf8"),
    path.basename(files[0]),
  );
  const representativeLigand = representative.rows.filter(
    (row) => value(representative, row, "group_PDB") === "HETATM",
  );
  const ligandMapping = graphMapping(
    ligandGraph(representative, representativeLigand),
    canonicalLigandGraph,
    method,
  );
  const ligandNameToCanonical = new Map(
    representativeLigand.map((row, index) => [
      value(representative, row, "label_atom_id"),
      ligandMapping[index],
    ]),
  );

  for (const file of files) {
    const parsed = parseCif(await readFile(file, "utf8"), path.basename(file));
    const proteinRows = parsed.rows.filter(
      (row) => value(parsed, row, "group_PDB") === "ATOM",
    );
    const proteinIndex = new Map(
      proteinRows.map((row) => [proteinKey(parsed, row), row]),
    );
    const mobileCaCoordinates = canonicalCalphas.map((canonicalRow) => {
      const row = proteinIndex.get(proteinKey(canonical, canonicalRow));
      if (!row) {
        throw new Error(
          `${path.basename(file)}: missing ${proteinKey(canonical, canonicalRow)}`,
        );
      }
      return coordinate(parsed, row);
    });
    const { bTransform, rmsd } = MinimizeRmsd.compute({
      a: targetPositions,
      b: positions(mobileCaCoordinates),
    });
    alignmentRmsds.push(rmsd);

    const ligandRows = parsed.rows.filter(
      (row) => value(parsed, row, "group_PDB") === "HETATM",
    );
    if (ligandRows.length !== canonicalLigand.length) {
      throw new Error(`${path.basename(file)}: ligand atom count differs`);
    }
    const normalized = Array(canonicalLigand.length);
    for (const row of ligandRows) {
      const canonicalIndex = ligandNameToCanonical.get(
        value(parsed, row, "label_atom_id"),
      );
      if (canonicalIndex === undefined) {
        throw new Error(
          `${path.basename(file)}: unknown ligand atom ` +
            value(parsed, row, "label_atom_id"),
        );
      }
      normalized[canonicalIndex] = transformed(coordinate(parsed, row), bTransform);
    }
    if (normalized.some((point) => !point)) {
      throw new Error(`${path.basename(file)}: incomplete ligand mapping`);
    }
    coordinates.push(...normalized);
    poses.push([
      method,
      path.basename(file, ".cif"),
      Number(rmsd.toFixed(4)),
    ]);
  }
}

const quantized = quantize(
  coordinates,
  canonicalBackbone.length,
  poses.length,
  canonicalLigand.length,
);
const meanRmsd =
  alignmentRmsds.reduce((sum, value) => sum + value, 0) / alignmentRmsds.length;
const manifest = {
  format: "cofold-q16-v1",
  ligand: ligandId,
  methods,
  poseCount: poses.length,
  backboneAtomCount: canonicalBackbone.length,
  ligandAtomCount: canonicalLigand.length,
  coordinateCount: coordinates.length,
  coordinateFile: "coordinates.q16",
  coordinateBytes: quantized.buffer.byteLength,
  sourceBytes,
  quantization: {
    bits: 16,
    minimum: quantized.minimum,
    maximum: quantized.maximum,
    scale: quantized.scale,
    maxErrorAngstrom: quantized.maxError,
  },
  alignment: {
    atom: "CA",
    atomCount: canonicalCalphas.length,
    meanRmsdAngstrom: meanRmsd,
    maxRmsdAngstrom: Math.max(...alignmentRmsds),
  },
  proteinAtoms: canonicalBackbone.map((row) => atomMetadata(canonical, row)),
  ligandAtoms: canonicalLigand.map((row) => atomMetadata(canonical, row)),
  poses,
};

await mkdir(outputDir, { recursive: true });
await writeFile(
  path.join(outputDir, "coordinates.q16"),
  new Uint8Array(quantized.buffer),
);
await writeFile(
  path.join(outputDir, "manifest.json"),
  `${JSON.stringify(manifest)}\n`,
);

console.log(
  `Built ${poses.length} aligned ligand poses + one ${canonicalBackbone.length}-atom ` +
    `backbone in ${quantized.buffer.byteLength.toLocaleString()} bytes.`,
);
console.log(
  `CA alignment RMSD: mean ${meanRmsd.toFixed(3)} Å, max ` +
    `${Math.max(...alignmentRmsds).toFixed(3)} Å. Quantization error ≤ ` +
    `${quantized.maxError.toFixed(4)} Å.`,
);
