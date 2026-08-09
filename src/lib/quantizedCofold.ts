type AtomMetadata = [
  element: string,
  atomName: string,
  residueName: string,
  residueNumber: number,
  chain: string,
];

type PoseMetadata = [method: string, modelId: string, alignmentRmsd: number];

export interface QuantizedOverviewManifest {
  format: "cofold-q16-v1";
  ligand: string;
  methods: string[];
  poseCount: number;
  backboneAtomCount: number;
  ligandAtomCount: number;
  coordinateCount: number;
  coordinateFile: string;
  coordinateBytes: number;
  quantization: {
    bits: 16;
    maxErrorAngstrom: number;
  };
  proteinAtoms: AtomMetadata[];
  ligandAtoms: AtomMetadata[];
  poses: PoseMetadata[];
}

export interface QuantizedOverview {
  cif: string;
  poseCount: number;
  totalPoseCount: number;
  coordinateBytes: number;
  maxErrorAngstrom: number;
}

interface QuantizedAsset {
  manifest: QuantizedOverviewManifest;
  coordinates: ArrayBuffer;
}

const HEADER_BYTES = 64;
const assetCache = new Map<string, Promise<QuantizedAsset>>();

function fetchAsset(root: string): Promise<QuantizedAsset> {
  const cached = assetCache.get(root);
  if (cached) return cached;
  const request = (async () => {
    const manifestResponse = await fetch(`${root}/manifest.json`);
    if (!manifestResponse.ok) {
      throw new Error(`Overview manifest: ${manifestResponse.status}`);
    }
    const manifest =
      (await manifestResponse.json()) as QuantizedOverviewManifest;
    if (manifest.format !== "cofold-q16-v1") {
      throw new Error(`Unsupported overview format: ${manifest.format}`);
    }
    const coordinateResponse = await fetch(
      `${root}/${manifest.coordinateFile}`,
    );
    if (!coordinateResponse.ok) {
      throw new Error(`Overview coordinates: ${coordinateResponse.status}`);
    }
    return {
      manifest,
      coordinates: await coordinateResponse.arrayBuffer(),
    };
  })();
  assetCache.set(root, request);
  request.catch(() => assetCache.delete(root));
  return request;
}

function readHeader(buffer: ArrayBuffer) {
  if (buffer.byteLength < HEADER_BYTES) {
    throw new Error("Quantized overview is truncated");
  }
  const header = new DataView(buffer);
  const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 8));
  if (magic !== "CFQ16LE\0" || header.getUint32(8, true) !== 1) {
    throw new Error("Invalid quantized overview header");
  }
  const coordinateCount = header.getUint32(12, true);
  const backboneAtomCount = header.getUint32(16, true);
  const poseCount = header.getUint32(20, true);
  const ligandAtomCount = header.getUint32(24, true);
  const minimum = [0, 1, 2].map((axis) =>
    header.getFloat32(32 + axis * 4, true),
  );
  const scale = [0, 1, 2].map((axis) =>
    header.getFloat32(44 + axis * 4, true),
  );
  const expectedBytes = HEADER_BYTES + coordinateCount * 3 * 2;
  if (buffer.byteLength !== expectedBytes) {
    throw new Error(
      `Quantized overview has ${buffer.byteLength} bytes; expected ${expectedBytes}`,
    );
  }
  return {
    coordinateCount,
    backboneAtomCount,
    poseCount,
    ligandAtomCount,
    minimum,
    scale,
  };
}

function coordinateReader(buffer: ArrayBuffer, minimum: number[], scale: number[]) {
  const values = new Uint16Array(buffer, HEADER_BYTES);
  return (atom: number): string =>
    [0, 1, 2]
      .map((axis) =>
        (minimum[axis] + values[atom * 3 + axis] * scale[axis]).toFixed(3),
      )
      .join(" ");
}

function methodEntity(manifest: QuantizedOverviewManifest, method: string) {
  const index = manifest.methods.indexOf(method);
  if (index < 0) throw new Error(`Unknown overview method: ${method}`);
  return index + 2;
}

export function buildQuantizedOverviewCif(
  manifest: QuantizedOverviewManifest,
  buffer: ArrayBuffer,
  requestedPoseCount: number,
): QuantizedOverview {
  const header = readHeader(buffer);
  if (
    header.coordinateCount !== manifest.coordinateCount ||
    header.backboneAtomCount !== manifest.backboneAtomCount ||
    header.poseCount !== manifest.poseCount ||
    header.ligandAtomCount !== manifest.ligandAtomCount
  ) {
    throw new Error("Quantized overview metadata does not match its coordinates");
  }
  const poseCount = Math.max(
    1,
    Math.min(Math.floor(requestedPoseCount), manifest.poseCount),
  );
  const coordinate = coordinateReader(buffer, header.minimum, header.scale);
  const usedProteinResidues = new Map<number, string>();
  for (const atom of manifest.proteinAtoms) {
    usedProteinResidues.set(atom[3], atom[2]);
  }

  const lines = [
    `data_${manifest.ligand}_overview`,
    `_entry.id '${manifest.ligand}_overview'`,
    "#",
    "loop_",
    "_entity.id",
    "_entity.type",
    "_entity.pdbx_description",
    "1 polymer 'representative protein backbone'",
    ...manifest.methods.map(
      (method, index) => `${index + 2} non-polymer '${method} ligand poses'`,
    ),
    "#",
    "loop_",
    "_entity_poly.entity_id",
    "_entity_poly.type",
    "1 'polypeptide(L)'",
    "#",
    "loop_",
    "_entity_poly_seq.entity_id",
    "_entity_poly_seq.num",
    "_entity_poly_seq.mon_id",
    "_entity_poly_seq.hetero",
    ...[...usedProteinResidues].map(
      ([number, name]) => `1 ${number} ${name} n`,
    ),
    "#",
    "loop_",
    "_struct_asym.id",
    "_struct_asym.entity_id",
    "A 1",
    ...manifest.poses
      .slice(0, poseCount)
      .map(([method], index) => `L${index + 1} ${methodEntity(manifest, method)}`),
    "#",
    "loop_",
    "_chem_comp.id",
    "_chem_comp.type",
    ...[...new Set(manifest.proteinAtoms.map((atom) => atom[2]))].map(
      (name) => `${name} 'L-peptide linking'`,
    ),
    `${manifest.ligandAtoms[0][2]} non-polymer`,
    "#",
    "loop_",
    "_atom_site.group_PDB",
    "_atom_site.id",
    "_atom_site.type_symbol",
    "_atom_site.label_atom_id",
    "_atom_site.label_alt_id",
    "_atom_site.label_comp_id",
    "_atom_site.label_asym_id",
    "_atom_site.label_entity_id",
    "_atom_site.label_seq_id",
    "_atom_site.pdbx_PDB_ins_code",
    "_atom_site.Cartn_x",
    "_atom_site.Cartn_y",
    "_atom_site.Cartn_z",
    "_atom_site.occupancy",
    "_atom_site.B_iso_or_equiv",
    "_atom_site.pdbx_formal_charge",
    "_atom_site.auth_seq_id",
    "_atom_site.auth_asym_id",
    "_atom_site.pdbx_PDB_model_num",
  ];

  let atomId = 1;
  for (let index = 0; index < manifest.proteinAtoms.length; index += 1) {
    const [element, atomName, residueName, residueNumber] =
      manifest.proteinAtoms[index];
    lines.push(
      `ATOM ${atomId} ${element} ${atomName} . ${residueName} A 1 ` +
        `${residueNumber} ? ${coordinate(index)} 1 100 ? ` +
        `${residueNumber} A 1`,
    );
    atomId += 1;
  }

  for (let pose = 0; pose < poseCount; pose += 1) {
    const [method] = manifest.poses[pose];
    const chain = `L${pose + 1}`;
    const entity = methodEntity(manifest, method);
    const coordinateOffset =
      manifest.backboneAtomCount + pose * manifest.ligandAtomCount;
    for (let atom = 0; atom < manifest.ligandAtoms.length; atom += 1) {
      const [element, atomName, residueName] = manifest.ligandAtoms[atom];
      lines.push(
        `HETATM ${atomId} ${element} ${atomName} . ${residueName} ` +
          `${chain} ${entity} . ? ${coordinate(coordinateOffset + atom)} ` +
          `1 100 ? 1 ${chain} 1`,
      );
      atomId += 1;
    }
  }
  lines.push("#", "");

  return {
    cif: lines.join("\n"),
    poseCount,
    totalPoseCount: manifest.poseCount,
    coordinateBytes: buffer.byteLength,
    maxErrorAngstrom: manifest.quantization.maxErrorAngstrom,
  };
}

export async function loadQuantizedOverview(
  root: string,
  poseCount: number,
): Promise<QuantizedOverview> {
  const { manifest, coordinates } = await fetchAsset(root);
  return buildQuantizedOverviewCif(manifest, coordinates, poseCount);
}
