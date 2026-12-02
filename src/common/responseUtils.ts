import { HttpResponseResult } from './types';

const TEXT_EXACT_MIMES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/x-javascript',
  'application/ecmascript',
  'application/x-www-form-urlencoded',
  'application/graphql',
  'application/sql',
  'application/yaml',
  'application/x-yaml',
  'application/toml',
  'application/xhtml+xml',
  'image/svg+xml',
]);

const BINARY_EXACT_MIMES = new Set([
  'application/octet-stream',
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'application/x-7z-compressed',
  'application/gzip',
  'application/x-gzip',
  'application/x-tar',
  'application/x-bzip2',
  'application/msword',
  'application/rtf',
  'application/epub+zip',
  'application/wasm',
  'application/msgpack',
  'application/x-msgpack',
  'application/protobuf',
  'application/x-protobuf',
  'application/x-msdownload',
  'application/x-executable',
]);

const MIME_EXTENSION_MAP: Record<string, string> = {
  'application/json': '.json',
  'application/ld+json': '.json',
  'application/problem+json': '.json',
  'text/plain': '.txt',
  'text/html': '.html',
  'text/css': '.css',
  'text/csv': '.csv',
  'text/markdown': '.md',
  'text/xml': '.xml',
  'application/xml': '.xml',
  'application/xhtml+xml': '.xhtml',
  'application/javascript': '.js',
  'text/javascript': '.js',
  'application/yaml': '.yaml',
  'application/x-yaml': '.yaml',
  'text/yaml': '.yaml',
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/gzip': '.gz',
  'application/x-gzip': '.gz',
  'application/x-tar': '.tar',
  'application/x-rar-compressed': '.rar',
  'application/vnd.rar': '.rar',
  'application/x-7z-compressed': '.7z',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/rtf': '.rtf',
  'application/epub+zip': '.epub',
  'application/wasm': '.wasm',
  'application/octet-stream': '.bin',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'image/tiff': '.tiff',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/ogg': '.ogg',
  'audio/flac': '.flac',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/ogg': '.ogv',
  'font/woff2': '.woff2',
  'font/woff': '.woff',
  'font/ttf': '.ttf',
  'font/otf': '.otf',
};

/**
 * Case-insensitive header lookup.
 */
export function getHeaderIgnoreCase(
  headers: Record<string, string> | undefined,
  targetKey: string
): string | undefined {
  if (!headers) return undefined;
  const lowerTarget = targetKey.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lowerTarget) {
      return v;
    }
  }
  return undefined;
}

/**
 * Parses Content-Type header into normalized mimeType and optional charset.
 */
export function parseContentType(headers?: Record<string, string>): {
  mimeType: string;
  charset?: string;
} {
  const raw = getHeaderIgnoreCase(headers, 'content-type');
  if (!raw) return { mimeType: '' };
  const parts = raw.split(';').map((p) => p.trim());
  const mimeType = (parts[0] || '').toLowerCase();
  let charset: string | undefined;
  for (let i = 1; i < parts.length; i++) {
    const match = /^charset\s*=\s*"?([^";]+)"?/i.exec(parts[i]);
    if (match && match[1]) {
      charset = match[1].trim();
      break;
    }
  }
  return { mimeType, charset };
}

function hasNullByte(bytes: Uint8Array, limit: number): boolean {
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

function isValidUtf8Sample(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 8192);
  let end = sampleLen;
  // Avoid cutting a multi-byte UTF-8 sequence in half at the 8KB boundary (max 4 bytes per char).
  if (end < bytes.length) {
    let stripped = 0;
    while (end > 0 && stripped < 3 && (bytes[end - 1] & 0xc0) === 0x80) {
      end--;
      stripped++;
    }
    if (end > 0 && (bytes[end - 1] & 0x80) !== 0 && (bytes[end - 1] & 0xc0) !== 0x80) {
      end--;
    }
  }
  if (end === 0) return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end));
    return true;
  } catch {
    return false;
  }
}

/**
 * Determines whether a response payload should be treated as binary/file data.
 */
export function isBinaryResponse(
  headers: Record<string, string> | undefined,
  bytes: Uint8Array
): boolean {
  const { mimeType, charset } = parseContentType(headers);
  const sampleLimit = Math.min(bytes.length, 8192);

  if (mimeType) {
    if (
      mimeType.startsWith('text/') ||
      TEXT_EXACT_MIMES.has(mimeType) ||
      mimeType.endsWith('+json') ||
      mimeType.endsWith('+xml')
    ) {
      return bytes.length > 0 && hasNullByte(bytes, sampleLimit);
    }

    if (
      mimeType.startsWith('image/') ||
      mimeType.startsWith('audio/') ||
      mimeType.startsWith('video/') ||
      mimeType.startsWith('font/') ||
      mimeType.startsWith('application/vnd.') ||
      BINARY_EXACT_MIMES.has(mimeType)
    ) {
      return true;
    }
  }

  if (bytes.length === 0) return false;
  if (hasNullByte(bytes, sampleLimit)) return true;

  // Non-UTF-8 text charsets (e.g. gbk/iso-8859-1) declared explicitly are still text.
  if (charset && charset.toLowerCase() !== 'utf-8' && charset.toLowerCase() !== 'utf8') {
    return false;
  }

  if (!isValidUtf8Sample(bytes)) return true;

  let controlCount = 0;
  for (let i = 0; i < sampleLimit; i++) {
    const b = bytes[i];
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c && b !== 0x08) {
      controlCount++;
    }
  }
  return controlCount / sampleLimit > 0.05;
}

/**
 * Sanitizes a filename by stripping directory components and OS-forbidden characters.
 */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() || '';
  const cleaned = base
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, '_')
    .trim()
    .replace(/^\.+$/, '');
  return cleaned;
}

/**
 * Extracts filename from Content-Disposition header (supporting RFC 5987 filename* and filename).
 */
export function extractContentDispositionFilename(disposition?: string): string | null {
  if (!disposition) return null;

  // Prefer RFC 5987 filename* when present
  const starMatch = /filename\*\s*=\s*(?:([^']*)'[^']*')?([^;]+)/i.exec(disposition);
  if (starMatch && starMatch[2]) {
    let rawValue = starMatch[2].trim();
    if (rawValue.startsWith('"') && rawValue.endsWith('"')) {
      rawValue = rawValue.slice(1, -1);
    }
    try {
      rawValue = decodeURIComponent(rawValue);
    } catch {
      // Keep raw value if percent-decoding fails
    }
    const sanitized = sanitizeFilename(rawValue);
    if (sanitized) return sanitized;
  }

  const quotedMatch = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(disposition);
  if (quotedMatch && quotedMatch[1]) {
    const unescaped = quotedMatch[1].replace(/\\(.)/g, '$1');
    const sanitized = sanitizeFilename(unescaped);
    if (sanitized) return sanitized;
  }

  const unquotedMatch = /filename\s*=\s*([^;\s]+)/i.exec(disposition);
  if (unquotedMatch && unquotedMatch[1]) {
    const sanitized = sanitizeFilename(unquotedMatch[1]);
    if (sanitized) return sanitized;
  }

  return null;
}

/**
 * Maps a MIME type to a file extension (including leading dot).
 */
export function getExtensionFromMimeType(mimeType: string): string {
  const normalized = (mimeType || '').toLowerCase().trim();
  if (!normalized) return '';
  if (MIME_EXTENSION_MAP[normalized]) return MIME_EXTENSION_MAP[normalized];
  if (normalized.endsWith('+json')) return '.json';
  if (normalized.endsWith('+xml')) return '.xml';
  if (normalized.startsWith('text/')) return '.txt';
  return '';
}

/**
 * Determines the best default filename for saving a response body.
 */
export function extractResponseFilename(
  response: Pick<HttpResponseResult, 'statusCode' | 'headers' | 'actualRequest' | 'isBinary' | 'rawText'>,
  fallbackUrl?: string
): string {
  const disposition = getHeaderIgnoreCase(response.headers, 'content-disposition');
  const cdFilename = extractContentDispositionFilename(disposition);
  if (cdFilename) return cdFilename;

  const { mimeType } = parseContentType(response.headers);
  let ext = getExtensionFromMimeType(mimeType);
  if (!ext) {
    if (response.isBinary) {
      ext = '.bin';
    } else {
      const trimmed = (response.rawText || '').trim();
      ext = trimmed.startsWith('{') || trimmed.startsWith('[') ? '.json' : '.txt';
    }
  }

  const candidateUrl = response.actualRequest?.fullUrl || response.actualRequest?.url || fallbackUrl;
  if (candidateUrl) {
    try {
      const parsed = new URL(candidateUrl, 'http://localhost');
      const lastSeg = parsed.pathname.split('/').filter(Boolean).pop();
      if (lastSeg) {
        let decoded = lastSeg;
        try {
          decoded = decodeURIComponent(lastSeg);
        } catch {
          // Ignore malformed URI components
        }
        const sanitized = sanitizeFilename(decoded);
        if (sanitized && /\.[a-zA-Z0-9]{1,10}$/.test(sanitized)) {
          return sanitized;
        }
      }
    } catch {
      // Ignore invalid URL
    }
  }

  return `response-${response.statusCode || 200}${ext}`;
}

/**
 * Decodes a base64 string into a Uint8Array in both browser and Node environments.
 */
export function decodeBase64ToUint8Array(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0);
  const NodeBuffer = (globalThis as any).Buffer;
  if (typeof NodeBuffer !== 'undefined') {
    return new Uint8Array(NodeBuffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes a UTF-8 string into base64 in both browser and Node environments.
 */
export function encodeUtf8ToBase64(input: string): string {
  if (!input) return '';
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
