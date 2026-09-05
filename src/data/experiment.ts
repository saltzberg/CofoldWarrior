import type {
  ColumnConfig,
  ExperimentArtifact,
  ExperimentManifest,
  ExperimentPackage,
  ResolvedStructure,
  StructureRecord,
} from "../domain/types";

const SHA256 = /^sha256:[0-9a-f]{64}$/;
const FILTERS = new Set(["auto", "range", "category", "boolean", "time", "search", "none"]);

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value;
}

function integer(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  return value as number;
}

function artifact(value: unknown, label: string): ExperimentArtifact {
  const input = object(value, label);
  const sha256 = text(input.sha256, `${label}.sha256`);
  if (!SHA256.test(sha256)) throw new Error(`${label}.sha256 is not a SHA-256 value.`);
  return {
    uri: text(input.uri, `${label}.uri`),
    rows: integer(input.rows, `${label}.rows`),
    bytes: integer(input.bytes, `${label}.bytes`),
    sha256,
  };
}

function columnConfig(value: unknown): Record<string, ColumnConfig> | undefined {
  if (value === undefined) return undefined;
  const input = object(value, "column_config");
  return Object.fromEntries(
    Object.entries(input).map(([name, raw]) => {
      const config = object(raw, `column_config.${name}`);
      if (config.filter !== undefined && !FILTERS.has(String(config.filter))) {
        throw new Error(`column_config.${name}.filter is invalid.`);
      }
      return [name, config as ColumnConfig];
    }),
  );
}

export function validateExperimentManifest(value: unknown): ExperimentManifest {
  const input = object(value, "Manifest");
  if (input.schema_version !== "1.0.0") {
    throw new Error("Unsupported experiment schema. Expected 1.0.0.");
  }
  const revision = text(input.revision, "revision");
  if (!SHA256.test(revision)) throw new Error("revision is not a SHA-256 value.");
  if (input.coordinate_units !== "angstrom") {
    throw new Error("coordinate_units must be angstrom.");
  }
  const provenance = object(input.provenance, "provenance");
  return {
    schema_version: "1.0.0",
    experiment_id: text(input.experiment_id, "experiment_id"),
    revision,
    title: text(input.title, "title"),
    ...(typeof input.description === "string" ? { description: input.description } : {}),
    models: artifact(input.models, "models"),
    structures: artifact(input.structures, "structures"),
    coordinate_units: "angstrom",
    column_config: columnConfig(input.column_config),
    provenance: {
      license: text(provenance.license, "provenance.license"),
      ...(typeof provenance.source_uri === "string" ? { source_uri: provenance.source_uri } : {}),
      ...(typeof provenance.source_revision === "string"
        ? { source_revision: provenance.source_revision }
        : {}),
      ...(typeof provenance.citation === "string" ? { citation: provenance.citation } : {}),
      ...(typeof provenance.created === "string" ? { created: provenance.created } : {}),
      ...(typeof provenance.preparation_tool === "string"
        ? { preparation_tool: provenance.preparation_tool }
        : {}),
      ...(typeof provenance.preparation_version === "string"
        ? { preparation_version: provenance.preparation_version }
        : {}),
    },
  };
}

function portablePath(uri: string): string {
  if (uri.includes("\\") || uri.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(uri)) {
    throw new Error(`Local package URI must be relative: ${uri}`);
  }
  const output: string[] = [];
  for (const segment of uri.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") throw new Error(`Package URI escapes its root: ${uri}`);
    output.push(segment);
  }
  if (output.length === 0) throw new Error(`Package URI is empty: ${uri}`);
  return output.join("/");
}

function remoteUrl(uri: string, manifestUrl: string): string {
  const absolute = /^[a-z][a-z0-9+.-]*:/i.test(uri);
  if (absolute && !uri.startsWith("https:")) throw new Error(`Remote URI must use HTTPS: ${uri}`);
  const resolved = new URL(absolute ? uri : portablePath(uri), manifestUrl);
  if (!new Set(["http:", "https:"]).has(resolved.protocol)) {
    throw new Error(`Unsupported remote URI: ${uri}`);
  }
  return resolved.href;
}

export async function openRemoteExperiment(inputUrl: string): Promise<ExperimentPackage> {
  const parsedManifestUrl = new URL(inputUrl, window.location.href);
  const localDevelopment = new Set(["localhost", "127.0.0.1", "[::1]"]).has(
    parsedManifestUrl.hostname,
  );
  if (parsedManifestUrl.protocol !== "https:" && !localDevelopment) {
    throw new Error("Remote experiment manifests must use HTTPS.");
  }
  const manifestUrl = parsedManifestUrl.href;
  const response = await fetch(manifestUrl);
  if (!response.ok) throw new Error(`Manifest request failed: HTTP ${response.status}`);
  const manifest = validateExperimentManifest(await response.json());
  return {
    kind: "remote",
    manifest,
    manifestLabel: manifestUrl,
    models: { kind: "url", url: remoteUrl(manifest.models.uri, manifestUrl) },
    structures: { kind: "url", url: remoteUrl(manifest.structures.uri, manifestUrl) },
    resolveStructureUri: (uri) => remoteUrl(uri, manifestUrl),
    dispose: () => undefined,
  };
}

function relativeName(file: File): string {
  return (file.webkitRelativePath || file.name).replaceAll("\\", "/");
}

export async function openLocalExperiment(files: FileList | File[]): Promise<ExperimentPackage> {
  const selected = Array.from(files);
  const manifests = selected.filter((file) => relativeName(file).endsWith("cofold-experiment.json"));
  if (manifests.length !== 1) {
    throw new Error(`Select one experiment directory; found ${manifests.length} manifests.`);
  }
  const manifestFile = manifests[0];
  const manifestPath = relativeName(manifestFile);
  const root = manifestPath.slice(0, -"cofold-experiment.json".length);
  const byPath = new Map(selected.map((file) => [relativeName(file), file]));
  const manifest = validateExperimentManifest(JSON.parse(await manifestFile.text()));
  const find = (uri: string): File => {
    const path = `${root}${portablePath(uri)}`;
    const file = byPath.get(path);
    if (!file) throw new Error(`Package file is missing: ${uri}`);
    return file;
  };
  const models = find(manifest.models.uri);
  const structures = find(manifest.structures.uri);
  if (models.size !== manifest.models.bytes) throw new Error("models byte count differs from manifest.");
  if (structures.size !== manifest.structures.bytes) {
    throw new Error("structures byte count differs from manifest.");
  }
  const objectUrls = new Map<string, string>();
  return {
    kind: "local",
    manifest,
    manifestLabel: manifestPath,
    models: { kind: "file", file: models },
    structures: { kind: "file", file: structures },
    resolveStructureUri: (uri) => {
      const path = `${root}${portablePath(uri)}`;
      const file = byPath.get(path);
      if (!file) throw new Error(`Indexed structure is missing: ${uri}`);
      let url = objectUrls.get(path);
      if (!url) {
        url = URL.createObjectURL(file);
        objectUrls.set(path, url);
      }
      return url;
    },
    dispose: () => {
      for (const url of objectUrls.values()) URL.revokeObjectURL(url);
      objectUrls.clear();
    },
  };
}

export function resolveStructure(
  record: StructureRecord,
  resolveUri: (uri: string) => string,
): ResolvedStructure {
  if (record.storageKind === "object") {
    if (!record.structureUri || !record.structureFormat) {
      throw new Error(`Incomplete object structure record for ${record.modelId}.`);
    }
    const structureUrl = resolveUri(record.structureUri);
    return {
      key: `${record.modelId}\0${structureUrl}`,
      modelId: record.modelId,
      storageKind: "object",
      structureUrl,
      structureFormat: record.structureFormat,
    };
  }
  if (record.storageKind === "trajectory_frame") {
    if (
      !record.topologyUri ||
      !record.topologyFormat ||
      !record.coordinatesUri ||
      !record.coordinatesFormat ||
      record.frameIndex === null
    ) {
      throw new Error(`Incomplete trajectory structure record for ${record.modelId}.`);
    }
    const topologyUrl = resolveUri(record.topologyUri);
    const coordinatesUrl = resolveUri(record.coordinatesUri);
    return {
      key: `${record.modelId}\0${topologyUrl}\0${coordinatesUrl}\0${record.frameIndex}`,
      modelId: record.modelId,
      storageKind: "trajectory_frame",
      topologyUrl,
      topologyFormat: record.topologyFormat,
      coordinatesUrl,
      coordinatesFormat: record.coordinatesFormat,
      frameIndex: record.frameIndex,
    };
  }
  return {
    key: `${record.modelId}\0byte-range`,
    modelId: record.modelId,
    storageKind: "byte_range",
    message: "Byte-range structure records are specified but not yet rendered.",
  };
}
