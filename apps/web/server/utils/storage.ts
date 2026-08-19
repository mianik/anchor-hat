/**
 * Uploaded CMS images (featured images, in-content pictures). This is the first thing in the
 * repo that needs the `Storage` interface docs/ARCHITECTURE.md §9 describes — everything else
 * so far has been rows in Postgres. Two adapters, picked per-request since a Cloudflare binding
 * only exists on `event.context`, never at module load like `usePg()`'s pool:
 *
 *   - Cloudflare Pages (prod): an R2 bucket bound as `CMS_UPLOADS` in the Pages project
 *     settings, reached via `event.context.cloudflare.env.CMS_UPLOADS`.
 *   - Local dev / the VPS worker's own filesystem: plain files under `apps/web/.data/uploads`,
 *     which is why this only ever runs from a Nitro request handler, never from `workers/`.
 *
 * Swapping to S3 later means adding a third branch here — nothing calling `putUpload`/
 * `getUpload` needs to change.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { H3Event } from 'h3';

const LOCAL_DIR = join(process.cwd(), '.data', 'uploads');

const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

/** Inbound uploads only, never trust the browser-supplied content-type for storage decisions. */
const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function extensionForMime(mime: string): string | null {
  return EXT_BY_MIME[mime] ?? null;
}

function contentTypeForKey(key: string): string {
  const ext = key.split('.').pop()?.toLowerCase() ?? '';
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

interface CloudflareBucket {
  put(key: string, data: Buffer, opts: { httpMetadata: { contentType: string } }): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; httpMetadata?: { contentType?: string } } | null>;
}

function r2Bucket(event: H3Event): CloudflareBucket | null {
  const cf = (event.context as { cloudflare?: { env?: Record<string, unknown> } }).cloudflare;
  return (cf?.env?.CMS_UPLOADS as CloudflareBucket | undefined) ?? null;
}

/** Generates the storage key and writes the file; returns the public URL to store on the row. */
export async function putUpload(event: H3Event, data: Buffer, mime: string): Promise<{ url: string }> {
  const ext = extensionForMime(mime);
  if (!ext) throw createError({ statusCode: 400, statusMessage: 'Only PNG, JPEG, WebP or GIF images are allowed.' });
  if (data.byteLength > MAX_UPLOAD_BYTES) {
    throw createError({ statusCode: 400, statusMessage: 'Image must be 5MB or smaller.' });
  }
  const key = `cms/${randomUUID()}.${ext}`;

  const bucket = r2Bucket(event);
  if (bucket) {
    await bucket.put(key, data, { httpMetadata: { contentType: mime } });
  } else {
    await mkdir(LOCAL_DIR, { recursive: true });
    await writeFile(join(LOCAL_DIR, key.replace('cms/', '')), data);
  }
  return { url: `/api/v1/uploads/${key}` };
}

export async function getUpload(event: H3Event, key: string): Promise<{ data: Buffer; contentType: string } | null> {
  const bucket = r2Bucket(event);
  if (bucket) {
    const obj = await bucket.get(key);
    if (!obj) return null;
    return {
      data: Buffer.from(await obj.arrayBuffer()),
      contentType: obj.httpMetadata?.contentType ?? contentTypeForKey(key),
    };
  }
  try {
    const data = await readFile(join(LOCAL_DIR, key.replace('cms/', '')));
    return { data, contentType: contentTypeForKey(key) };
  } catch {
    return null;
  }
}
