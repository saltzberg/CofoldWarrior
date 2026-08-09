import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { createZstdDecompress } from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const commit = "bb298599b1def36437d5aa1c6adcab6aabe27d84";
const dataset = "dargason/structure184-five-method-cofolding";
const ligand = "x00011-1";
const methods = ["boltz2", "chai1", "esmfold2", "openfold3", "protenix"];
const rangeEnd = 64 * 1024 * 1024 - 1;

function parseString(bytes) {
  const zero = bytes.indexOf(0);
  return bytes
    .subarray(0, zero === -1 ? bytes.length : zero)
    .toString("utf8")
    .trim();
}

function parseOctal(bytes) {
  const value = parseString(bytes).replace(/\0/g, "").trim();
  return value ? Number.parseInt(value, 8) : 0;
}

class TarPrefixReader {
  buffer = Buffer.alloc(0);
  current = null;

  async push(chunk, onEntry) {
    this.buffer =
      this.buffer.length === 0
        ? Buffer.from(chunk)
        : Buffer.concat([this.buffer, chunk]);

    while (true) {
      if (!this.current) {
        if (this.buffer.length < 512) return;
        const header = this.buffer.subarray(0, 512);
        this.buffer = this.buffer.subarray(512);
        if (header.every((value) => value === 0)) return;

        const name = parseString(header.subarray(0, 100));
        const prefix = parseString(header.subarray(345, 500));
        const size = parseOctal(header.subarray(124, 136));
        this.current = {
          name: prefix ? `${prefix}/${name}` : name,
          size,
          paddedSize: Math.ceil(size / 512) * 512,
          type: String.fromCharCode(header[156] || 48),
        };
      }

      if (this.buffer.length < this.current.paddedSize) return;
      const data = Buffer.from(this.buffer.subarray(0, this.current.size));
      this.buffer = this.buffer.subarray(this.current.paddedSize);
      const entry = this.current;
      this.current = null;
      await onEntry(entry, data);
    }
  }
}

async function sourceCount(directory) {
  try {
    return (await readdir(directory)).filter((name) => name.endsWith(".cif"))
      .length;
  } catch {
    return 0;
  }
}

async function fetchMethod(method) {
  const outputDir = path.join(
    root,
    "data",
    "structure-sources",
    `${method}-${ligand}`,
  );
  await mkdir(outputDir, { recursive: true });
  const existing = await sourceCount(outputDir);
  if (existing === 100) {
    console.log(`${method}: 100 CIFs already present`);
    return;
  }
  if (existing !== 0) {
    throw new Error(`${method}: found an incomplete ${existing}-file cohort`);
  }

  const url =
    `https://huggingface.co/datasets/${dataset}/resolve/${commit}` +
    `/structures/${method}.tar.zst?download=true`;
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${rangeEnd}` },
  });
  if (!response.ok || !response.body) {
    throw new Error(`${method}: HTTP ${response.status}`);
  }

  let compressedBytes = 0;
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      compressedBytes += chunk.length;
      callback(null, chunk);
    },
  });
  const source = Readable.fromWeb(response.body);
  const decompressor = createZstdDecompress();
  const stream = source.pipe(meter).pipe(decompressor);
  const tar = new TarPrefixReader();
  const written = new Set();

  try {
    for await (const chunk of stream) {
      await tar.push(chunk, async (entry, data) => {
        if (entry.type !== "0" && entry.type !== "\0") return;
        const filename = path.posix.basename(entry.name);
        if (
          !filename.startsWith(`${ligand}__${method}__`) ||
          !filename.endsWith(".cif")
        ) {
          return;
        }
        if (written.has(filename)) {
          throw new Error(`${method}: duplicate archive member ${filename}`);
        }
        written.add(filename);
        await writeFile(path.join(outputDir, filename), data);
      });
      if (written.size === 100) {
        break;
      }
    }
  } catch (error) {
    if (written.size !== 100) throw error;
  } finally {
    source.destroy();
    meter.destroy();
    decompressor.destroy();
  }

  if (written.size !== 100) {
    throw new Error(
      `${method}: found ${written.size} matching structures in the archive prefix`,
    );
  }
  console.log(
    `${method}: extracted 100 CIFs from ${(compressedBytes / 1048576).toFixed(1)} MiB`,
  );
}

for (const method of methods) {
  await fetchMethod(method);
}
