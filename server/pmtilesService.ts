import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import {
  Compression,
  PMTiles,
  ResolvedValueCache,
  TileType,
  type Header,
  type RangeResponse,
  type Source,
} from 'pmtiles';

const gunzip = promisify(zlib.gunzip);
const brotliDecompress = promisify(zlib.brotliDecompress);

async function nodeDecompress(
  buf: ArrayBuffer,
  compression: Compression,
): Promise<ArrayBuffer> {
  if (compression === Compression.None || compression === Compression.Unknown) {
    return buf;
  }
  const input = Buffer.from(buf);
  let output: Buffer;
  if (compression === Compression.Gzip) {
    output = await gunzip(input);
  } else if (compression === Compression.Brotli) {
    output = await brotliDecompress(input);
  } else {
    throw new Error(`Unsupported PMTiles compression: ${compression}`);
  }
  return output.buffer.slice(
    output.byteOffset,
    output.byteOffset + output.byteLength,
  ) as ArrayBuffer;
}

class NodeFileSource implements Source {
  private readonly filePath: string;
  private handlePromise: Promise<fs.FileHandle> | null = null;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  getKey(): string {
    return this.filePath;
  }

  private async getHandle(): Promise<fs.FileHandle> {
    if (!this.handlePromise) {
      this.handlePromise = fs.open(this.filePath, 'r');
    }
    return this.handlePromise;
  }

  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const handle = await this.getHandle();
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);
    const sliced = buffer.subarray(0, bytesRead);
    return {
      data: sliced.buffer.slice(
        sliced.byteOffset,
        sliced.byteOffset + sliced.byteLength,
      ) as ArrayBuffer,
    };
  }

  async close(): Promise<void> {
    if (this.handlePromise) {
      const handle = await this.handlePromise;
      await handle.close();
      this.handlePromise = null;
    }
  }
}

export interface TilesetSummary {
  id: string;
  fileName: string;
  sizeBytes: number;
  minZoom: number;
  maxZoom: number;
  bounds: [number, number, number, number];
  center: [number, number, number];
  tileType: string;
  name: string;
  description: string;
  attribution: string;
  version: string;
}

interface LoadedArchive {
  id: string;
  filePath: string;
  fileName: string;
  mtimeMs: number;
  sizeBytes: number;
  source: NodeFileSource;
  pmtiles: PMTiles;
}

function tileTypeLabel(t: TileType): string {
  switch (t) {
    case TileType.Mvt:
      return 'mvt';
    case TileType.Png:
      return 'png';
    case TileType.Jpeg:
      return 'jpg';
    case TileType.Webp:
      return 'webp';
    case TileType.Avif:
      return 'avif';
    default:
      return 'unknown';
  }
}

export class LocalProtomapsService {
  private readonly tilesDir: string;
  private readonly archives = new Map<string, LoadedArchive>();

  constructor(tilesDir: string) {
    this.tilesDir = tilesDir;
  }

  getTilesDir(): string {
    return this.tilesDir;
  }

  async syncArchives(): Promise<void> {
    await fs.mkdir(this.tilesDir, { recursive: true });
    const entries = await fs.readdir(this.tilesDir);
    const seen = new Set<string>();

    for (const fileName of entries) {
      if (!fileName.endsWith('.pmtiles')) continue;
      const id = fileName.slice(0, -'.pmtiles'.length);
      if (!/^[a-zA-Z0-9._-]+$/.test(id)) continue;

      const filePath = path.join(this.tilesDir, fileName);
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;

      seen.add(id);
      const existing = this.archives.get(id);
      if (existing && existing.mtimeMs === stat.mtimeMs && existing.sizeBytes === stat.size) {
        continue;
      }

      if (existing) {
        await existing.source.close().catch(() => {});
      }

      const source = new NodeFileSource(filePath);
      const cache = new ResolvedValueCache(64, undefined, nodeDecompress);
      const pmtiles = new PMTiles(source, cache, nodeDecompress);
      this.archives.set(id, {
        id,
        filePath,
        fileName,
        mtimeMs: stat.mtimeMs,
        sizeBytes: stat.size,
        source,
        pmtiles,
      });
    }

    for (const [id, archive] of this.archives.entries()) {
      if (!seen.has(id)) {
        await archive.source.close().catch(() => {});
        this.archives.delete(id);
      }
    }
  }

  async getArchive(id: string): Promise<LoadedArchive | undefined> {
    await this.syncArchives();
    return this.archives.get(id);
  }

  async listTilesets(): Promise<TilesetSummary[]> {
    await this.syncArchives();
    const results: TilesetSummary[] = [];

    for (const archive of this.archives.values()) {
      try {
        const header: Header = await archive.pmtiles.getHeader();
        const metadata = (await archive.pmtiles.getMetadata().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        results.push({
          id: archive.id,
          fileName: archive.fileName,
          sizeBytes: archive.sizeBytes,
          minZoom: header.minZoom,
          maxZoom: header.maxZoom,
          bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
          center: [header.centerLon, header.centerLat, header.centerZoom],
          tileType: tileTypeLabel(header.tileType),
          name: typeof metadata.name === 'string' ? metadata.name : archive.id,
          description:
            typeof metadata.description === 'string'
              ? metadata.description
              : 'Local Protomaps PMTiles archive',
          attribution:
            typeof metadata.attribution === 'string'
              ? metadata.attribution
              : '© OpenStreetMap contributors',
          version: typeof metadata.version === 'string' ? metadata.version : '4',
        });
      } catch (err) {
        console.warn(`[protomaps] Skipping invalid archive ${archive.fileName}:`, err);
      }
    }

    // Prefer world-z6 or larger global basemaps first, then alphabetical
    results.sort((a, b) => {
      if (a.id === 'world-z6') return -1;
      if (b.id === 'world-z6') return 1;
      return b.maxZoom - a.maxZoom || a.id.localeCompare(b.id);
    });

    return results;
  }

  async getTileJson(id: string, baseTilesUrl: string): Promise<unknown | null> {
    const archive = await this.getArchive(id);
    if (!archive) return null;
    return archive.pmtiles.getTileJson(baseTilesUrl);
  }

  async getTile(
    id: string,
    z: number,
    x: number,
    y: number,
  ): Promise<{ data: Buffer; contentType: string } | null> {
    const archive = await this.getArchive(id);
    if (!archive) return null;

    const header = await archive.pmtiles.getHeader();
    const res = await archive.pmtiles.getZxy(z, x, y);
    if (!res) return null;

    let contentType = 'application/octet-stream';
    if (header.tileType === TileType.Mvt) {
      contentType = 'application/vnd.mapbox-vector-tile';
    } else if (header.tileType === TileType.Png) {
      contentType = 'image/png';
    } else if (header.tileType === TileType.Jpeg) {
      contentType = 'image/jpeg';
    } else if (header.tileType === TileType.Webp) {
      contentType = 'image/webp';
    }

    return {
      data: Buffer.from(res.data),
      contentType,
    };
  }
}
