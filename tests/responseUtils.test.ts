import { describe, it, expect } from 'vitest';
import {
  decodeBase64ToUint8Array,
  encodeUtf8ToBase64,
  extractContentDispositionFilename,
  extractResponseFilename,
  getExtensionFromMimeType,
  isBinaryResponse,
  parseContentType,
  sanitizeFilename,
} from '../src/common/responseUtils';

describe('responseUtils', () => {
  describe('parseContentType', () => {
    it('extracts lowercase mimeType and charset case-insensitively', () => {
      const parsed = parseContentType({
        'Content-Type': 'text/csv; charset="GBK"',
      });
      expect(parsed.mimeType).toBe('text/csv');
      expect(parsed.charset).toBe('GBK');
    });
  });

  describe('isBinaryResponse', () => {
    it('detects text and JSON responses as non-binary', () => {
      const jsonBytes = Buffer.from('{"hello":"世界"}', 'utf-8');
      expect(isBinaryResponse({ 'content-type': 'application/json; charset=utf-8' }, jsonBytes)).toBe(false);
      expect(isBinaryResponse({ 'content-type': 'text/plain' }, Buffer.from('plain text'))).toBe(false);
      expect(isBinaryResponse({ 'content-type': 'image/svg+xml' }, Buffer.from('<svg></svg>'))).toBe(false);
    });

    it('detects binary MIME types and raw non-UTF-8/NUL bytes as binary', () => {
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
      expect(isBinaryResponse({ 'content-type': 'image/png' }, pngBytes)).toBe(true);
      expect(isBinaryResponse({ 'content-type': 'application/pdf' }, Buffer.from('%PDF-1.7'))).toBe(true);
      expect(
        isBinaryResponse(
          { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
          Buffer.from([0x50, 0x4b, 0x03, 0x04])
        )
      ).toBe(true);
      expect(isBinaryResponse({}, pngBytes)).toBe(true);
    });

    it('treats valid multi-byte UTF-8 across 8KB boundary as text', () => {
      const text = '中'.repeat(3000); // 9000 bytes, crosses 8192 byte boundary
      const bytes = Buffer.from(text, 'utf-8');
      expect(isBinaryResponse({}, bytes)).toBe(false);
    });
  });

  describe('extractContentDispositionFilename & sanitizeFilename', () => {
    it('prefers RFC 5987 filename* over filename and decodes UTF-8', () => {
      const header = `attachment; filename="fallback.pdf"; filename*=UTF-8''%E6%B5%8B%E8%AF%95%E6%8A%A5%E5%91%8A.pdf`;
      expect(extractContentDispositionFilename(header)).toBe('测试报告.pdf');
    });

    it('supports quoted and unquoted filename parameters', () => {
      expect(extractContentDispositionFilename('attachment; filename="my report (1).xlsx"')).toBe('my report (1).xlsx');
      expect(extractContentDispositionFilename('inline; filename=avatar.png')).toBe('avatar.png');
    });

    it('sanitizes directory traversal and forbidden path characters', () => {
      expect(extractContentDispositionFilename('attachment; filename="../../etc/evil:name?.zip"')).toBe('evil_name_.zip');
      expect(sanitizeFilename('..\\..\\secret\\doc.pdf')).toBe('doc.pdf');
    });
  });

  describe('extractResponseFilename', () => {
    it('uses Content-Disposition filename first', () => {
      const name = extractResponseFilename({
        statusCode: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="invoice-2026.pdf"',
        },
        rawText: '',
        isBinary: true,
        actualRequest: {
          method: 'GET',
          url: 'https://api.example.com/download',
          fullUrl: 'https://api.example.com/download',
          headers: {},
          queryParams: {},
        },
      });
      expect(name).toBe('invoice-2026.pdf');
    });

    it('falls back to URL filename extension when Content-Disposition is absent', () => {
      const name = extractResponseFilename({
        statusCode: 200,
        headers: { 'content-type': 'application/octet-stream' },
        rawText: '',
        isBinary: true,
        actualRequest: {
          method: 'GET',
          url: 'https://cdn.example.com/assets/archive.tar.gz?token=123',
          fullUrl: 'https://cdn.example.com/assets/archive.tar.gz?token=123',
          headers: {},
          queryParams: {},
        },
      });
      expect(name).toBe('archive.tar.gz');
    });

    it('falls back to status code + MIME extension when URL has no file extension', () => {
      const name = extractResponseFilename({
        statusCode: 200,
        headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        rawText: '',
        isBinary: true,
        actualRequest: {
          method: 'POST',
          url: 'https://api.example.com/v1/export',
          fullUrl: 'https://api.example.com/v1/export',
          headers: {},
          queryParams: {},
        },
      });
      expect(name).toBe('response-200.xlsx');
      expect(getExtensionFromMimeType('application/pdf')).toBe('.pdf');
    });
  });

  describe('decodeBase64ToUint8Array', () => {
    it('round-trips arbitrary binary bytes cleanly', () => {
      const original = Uint8Array.from({ length: 256 }, (_, i) => i);
      const b64 = Buffer.from(original).toString('base64');
      const decoded = decodeBase64ToUint8Array(b64);
      expect(Buffer.from(decoded).equals(Buffer.from(original))).toBe(true);
    });
  });

  describe('encodeUtf8ToBase64', () => {
    it('encodes ASCII and UTF-8 strings identically to Buffer without Buffer', () => {
      const samples = ['', 'alice:s3cr3t', '用户:密码🔐'];
      for (const s of samples) {
        expect(encodeUtf8ToBase64(s)).toBe(Buffer.from(s, 'utf-8').toString('base64'));
      }
    });
  });
});
