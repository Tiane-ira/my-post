import { describe, it, expect } from 'vitest';
import { NetworkEngine } from '../src/main/network';
import { ApiDetail } from '../src/common/types';

describe('NetworkEngine Request Processor', () => {
  describe('Variable Interpolation', () => {
    it('should replace single and multiple variables correctly', () => {
      const vars = {
        host: 'api.example.com',
        version: 'v2',
        userId: '10086',
      };
      const template = 'https://{{host}}/{{version}}/users/{{userId}}';
      const result = NetworkEngine.interpolate(template, vars);
      expect(result).toBe('https://api.example.com/v2/users/10086');
    });

    it('should leave unknown variables untouched as {{var}}', () => {
      const vars = { known: 'value' };
      const template = 'https://example.com/{{known}}/{{unknown}}';
      const result = NetworkEngine.interpolate(template, vars);
      expect(result).toBe('https://example.com/value/{{unknown}}');
    });

    it('should handle spaces inside variable braces cleanly', () => {
      const vars = { token: 'secret' };
      const template = 'Bearer {{ token }}';
      const result = NetworkEngine.interpolate(template, vars);
      expect(result).toBe('Bearer secret');
    });

    it('should resolve nested and chained variable placeholders', () => {
      const vars = {
        protocol: 'https',
        domain: 'api.io',
        baseUrl: '{{protocol}}://{{domain}}',
        endpoint: '{{baseUrl}}/users',
      };
      const result = NetworkEngine.interpolate('{{endpoint}}/123', vars);
      expect(result).toBe('https://api.io/users/123');
    });
  });

  describe('Request Execution with PreUrl and Variable Verification', { timeout: 20000 }, () => {
    it('should handle preUrl prefixing when relative path is given', async () => {
      const api: ApiDetail = {
        target_id: 'test-1',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'Test Get',
        method: 'GET',
        url: '/get?test=1',
        sort: 1,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(api, {}, {}, 'https://httpbin.org');
      expect(res.statusCode).toBe(200);
      expect(res.data).toBeDefined();
      expect(res.data.args?.test).toBe('1');
    });

    it('should request literal URL bar value when no environment is selected (无环境)', async () => {
      const api: ApiDetail = {
        target_id: 'test-noenv',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'No Env Test',
        method: 'GET',
        url: 'https://httpbin.org/get?env=none',
        sort: 1,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };

      // No preUrl passed
      const res = await NetworkEngine.executeRequest(api);
      expect(res.statusCode).toBe(200);
      expect(res.data?.args?.env).toBe('none');
      expect(res.actualRequest?.url).toBe('https://httpbin.org/get?env=none');
    });

    it('should concatenate baseUrl with path without leading slash or with trailing slash on baseUrl', async () => {
      const api: ApiDetail = {
        target_id: 'test-concat',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'Concat Test',
        method: 'GET',
        url: 'get?test=concat',
        sort: 1,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(api, {}, {}, 'https://httpbin.org/');
      expect(res.statusCode).toBe(200);
      expect(res.data?.args?.test).toBe('concat');
      expect(res.actualRequest?.url).toBe('https://httpbin.org/get?test=concat');
    });

    it('should send headers and query parameters marked is_checked=1', async () => {
      const api: ApiDetail = {
        target_id: 'test-2',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'Headers Test',
        method: 'GET',
        url: 'https://httpbin.org/headers',
        sort: 1,
        status: 1,
        request: {
          query: { parameter: [] },
          header: {
            parameter: [
              { param_id: 'h1', key: 'X-Mypost-Test', value: 'Active-Header', is_checked: 1 },
              { param_id: 'h2', key: 'X-Disabled', value: 'Should-Not-Send', is_checked: -1 },
            ],
          },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(api);
      expect(res.statusCode).toBe(200);
      expect(res.data.headers['X-Mypost-Test']).toBe('Active-Header');
      expect(res.data.headers['X-Disabled']).toBeUndefined();
    });

    it('should inject Bearer token into Authorization header', async () => {
      const api: ApiDetail = {
        target_id: 'test-3',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'Auth Test',
        method: 'GET',
        url: 'https://httpbin.org/headers',
        sort: 1,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: { mode: 'none' },
          auth: {
            type: 'bearer',
            bearer: { token: 'my-bearer-token' },
          },
        },
      };

      const res = await NetworkEngine.executeRequest(api);
      expect(res.statusCode).toBe(200);
      expect(res.data.headers['Authorization']).toBe('Bearer my-bearer-token');
    });

    it('should send JSON body and execute post-response test assertions', async () => {
      const api: ApiDetail = {
        target_id: 'test-4',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'POST JSON Test',
        method: 'POST',
        url: 'https://httpbin.org/post',
        sort: 1,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: {
            mode: 'json',
            raw: JSON.stringify({ message: 'hello from mypost', count: 123 }),
          },
          auth: { type: 'none' },
          post_tasks: [
            {
              type: 'script',
              script: `
                pm.test("Status is 200", function () {
                  pm.response.to.have.status(200);
                });
                pm.test("Body parsed correctly", function () {
                  var json = pm.response.json();
                  pm.expect(json.json.count).to.equal(123);
                });
              `,
            },
          ],
        },
      };

      const res = await NetworkEngine.executeRequest(api);
      expect(res.statusCode).toBe(200);
      expect(res.tests).toBeDefined();
      expect(res.tests?.length).toBe(2);
      expect(res.tests?.[0].passed).toBe(true);
      expect(res.tests?.[1].passed).toBe(true);
    });

    it('should capture actualRequest details for actual request inspector', async () => {
      const api: ApiDetail = {
        target_id: 'test-5',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'Actual Request Inspector Test',
        method: 'POST',
        url: 'https://httpbin.org/post',
        sort: 1,
        status: 1,
        request: {
          query: {
            parameter: [{ param_id: 'q1', key: 'tab', value: 'actual', is_checked: 1 }],
          },
          path: {
            parameter: [{ param_id: 'p1', key: 'id', value: '42', is_checked: 1 }],
          },
          header: {
            parameter: [{ param_id: 'h1', key: 'X-App-Source', value: 'mypost', is_checked: 1 }],
          },
          cookie: {
            parameter: [{ param_id: 'c1', key: 'session_token', value: 'abc123xyz', is_checked: 1 }],
          },
          body: {
            mode: 'json',
            raw: JSON.stringify({ key: 'val' }),
          },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(api);
      expect(res.statusCode).toBe(200);
      expect(res.actualRequest).toBeDefined();
      expect(res.actualRequest?.method).toBe('POST');
      expect(res.actualRequest?.queryParams?.tab).toBe('actual');
      expect(res.actualRequest?.headers?.['X-App-Source']).toBe('mypost');
      expect(res.actualRequest?.headers?.['Cookie']).toContain('session_token=abc123xyz');
      expect(res.actualRequest?.fullUrl).toContain('tab=actual');
    });

    it('should not duplicate query parameters if api.url contains query and query.parameter has same key', async () => {
      const api: ApiDetail = {
        target_id: 'test-dedup-query',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'Deduplicate Query Test',
        method: 'GET',
        url: 'https://httpbin.org/get?q=first&extra=1',
        sort: 1,
        status: 1,
        request: {
          query: {
            parameter: [{ param_id: 'q1', key: 'q', value: 'override', is_checked: 1 }],
          },
          header: { parameter: [] },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(api);
      expect(res.statusCode).toBe(200);
      expect(res.actualRequest?.fullUrl).not.toContain('q=first&q=override');
      expect(res.actualRequest?.fullUrl).not.toContain('q=override&q=first');
      expect(res.data?.args?.q).toBe('override');
      expect(res.data?.args?.extra).toBe('1');
    });

    it('should support array query parameters with repeated keys without conflict with deduplication', async () => {
      const api: ApiDetail = {
        target_id: 'test-array-query',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'Array Query Test',
        method: 'GET',
        url: 'https://httpbin.org/get',
        sort: 1,
        status: 1,
        request: {
          query: {
            parameter: [
              { param_id: 'q1', key: 'tag', value: 'react', is_checked: 1 },
              { param_id: 'q2', key: 'tag', value: 'vue', is_checked: 1 },
              { param_id: 'q3', key: 'ids', value: '["10","20"]', type: 'array', is_checked: 1 },
            ],
          },
          header: { parameter: [] },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(api);
      expect(res.statusCode).toBe(200);
      expect(res.actualRequest?.fullUrl).toContain('tag=react');
      expect(res.actualRequest?.fullUrl).toContain('tag=vue');
      expect(res.actualRequest?.fullUrl).toContain('ids=10');
      expect(res.actualRequest?.fullUrl).toContain('ids=20');
      expect(Array.isArray(res.actualRequest?.queryParams?.tag)).toBe(true);
      expect(res.actualRequest?.queryParams?.tag).toEqual(['react', 'vue']);
      expect(res.actualRequest?.queryParams?.ids).toEqual(['10', '20']);
    });

    it('should parse Set-Cookie headers correctly', () => {
      const sample = [
        'sessionId=38afes7a8; Domain=example.com; Path=/; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Secure; HttpOnly',
        'theme=dark; Path=/',
      ];
      const parsed = NetworkEngine.parseSetCookie(sample);
      expect(parsed.length).toBe(2);
      expect(parsed[0].name).toBe('sessionId');
      expect(parsed[0].value).toBe('38afes7a8');
      expect(parsed[0].domain).toBe('example.com');
      expect(parsed[0].path).toBe('/');
      expect(parsed[0].httpOnly).toBe(true);
      expect(parsed[0].secure).toBe(true);

      expect(parsed[1].name).toBe('theme');
      expect(parsed[1].value).toBe('dark');
      expect(parsed[1].path).toBe('/');
    });

    it('should send raw body with proper Content-Type for xml and text', async () => {
      const apiXml: ApiDetail = {
        target_id: 'test-xml',
        parent_id: '0',
        project_id: 'proj-1',
        target_type: 'api',
        name: 'XML Raw Test',
        method: 'POST',
        url: 'https://httpbin.org/post',
        sort: 1,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: {
            mode: 'raw',
            raw_type: 'xml',
            raw: '<root><item>test</item></root>',
          },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(apiXml);
      expect(res.statusCode).toBe(200);
      expect(res.actualRequest?.headers?.['Content-Type']).toBe('application/xml');
      expect(res.actualRequest?.bodyData).toBe('<root><item>test</item></root>');
      expect(res.data.data).toContain('<root><item>test</item></root>');
    });

    it('should record actualRequest.bodyData when body mode is raw json', async () => {
      const apiJson: ApiDetail = {
        target_id: 'api-raw-json',
        project_id: 'proj-1',
        parent_id: '0',
        name: 'Raw JSON API',
        method: 'POST',
        url: 'https://httpbin.org/post',
        sort: 2,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: {
            mode: 'raw',
            raw_type: 'json',
            raw: '{"greeting":"hello world","count":42}',
          },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(apiJson);
      expect(res.statusCode).toBe(200);
      expect(res.actualRequest?.bodyData).toContain('"greeting": "hello world"');
      expect(res.actualRequest?.bodyData).toContain('"count": 42');
    });

    it('should handle manual cancellation via pre-aborted AbortSignal', async () => {
      const controller = new AbortController();
      controller.abort();

      const api: ApiDetail = {
        target_id: 'api-cancel-pre',
        project_id: 'proj-1',
        parent_id: '0',
        name: 'Cancel Pre',
        method: 'GET',
        url: 'https://httpbin.org/get',
        sort: 3,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };

      const res = await NetworkEngine.executeRequest(api, {}, {}, '', controller.signal);
      expect(res.statusCode).toBe(0);
      expect(res.statusText).toBe('Canceled');
      expect(res.error).toBe('请求已被手动取消');
    });

    it('should handle in-flight manual cancellation via AbortSignal', async () => {
      const controller = new AbortController();

      const api: ApiDetail = {
        target_id: 'api-cancel-inflight',
        project_id: 'proj-1',
        parent_id: '0',
        name: 'Cancel In-flight',
        method: 'GET',
        url: 'https://httpbin.org/delay/5',
        sort: 4,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };

      setTimeout(() => controller.abort(), 150);
      const res = await NetworkEngine.executeRequest(api, {}, {}, '', controller.signal);
      expect(res.statusCode).toBe(0);
      expect(res.statusText).toBe('Canceled');
      expect(res.error).toBe('请求已被手动取消');
    });

    it('should execute real HTTP/2 (h2c) requests and strip hop-by-hop headers', async () => {
      const http2 = await import('http2');
      let capturedHeaders: Record<string, any> = {};
      let capturedBody = '';

      const server = http2.createServer((req, res) => {
        capturedHeaders = { ...req.headers };
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(Buffer.from(c)));
        req.on('end', () => {
          capturedBody = Buffer.concat(chunks).toString('utf-8');
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true, proto: 'http/2' }));
        });
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const port = (server.address() as any).port;

      try {
        const api: ApiDetail = {
          target_id: 'api-h2-test',
          project_id: 'proj-1',
          parent_id: '0',
          target_type: 'api',
          name: 'HTTP/2 Test',
          method: 'POST',
          protocol: 'http/2',
          url: `http://127.0.0.1:${port}/h2-echo`,
          sort: 5,
          status: 1,
          request: {
            query: { parameter: [] },
            header: {
              parameter: [
                { param_id: 'h1', key: 'Connection', value: 'keep-alive', is_checked: 1 },
                { param_id: 'h2', key: 'X-Custom-H2', value: 'enabled', is_checked: 1 },
              ],
            },
            body: { mode: 'raw', raw_type: 'json', raw: '{"hello":"h2"}' },
            auth: { type: 'none' },
          },
        };

        const res = await NetworkEngine.executeRequest(api);
        expect(res.statusCode).toBe(200);
        expect(res.protocol).toBe('http/2');
        expect(res.data).toEqual({ ok: true, proto: 'http/2' });
        expect(capturedHeaders['connection']).toBeUndefined();
        expect(capturedHeaders['x-custom-h2']).toBe('enabled');
        expect(JSON.parse(capturedBody)).toEqual({ hello: 'h2' });
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('should resolve {{envVar}} placeholders inside GlobalParams during request execution', async () => {
      const http = await import('http');
      const { ParamUtils } = await import('../src/common/paramUtils');
      let capturedUrl = '';
      let capturedHeaders: Record<string, any> = {};
      let capturedBody = '';

      const server = http.createServer((req, res) => {
        capturedUrl = req.url || '';
        capturedHeaders = { ...req.headers };
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(Buffer.from(c)));
        req.on('end', () => {
          capturedBody = Buffer.concat(chunks).toString('utf-8');
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const port = (server.address() as any).port;

      try {
        const api: ApiDetail = {
          target_id: 'api-global-placeholder-exec',
          project_id: 'proj-1',
          parent_id: '0',
          target_type: 'api',
          name: 'Global Var Resolution Test',
          method: 'POST',
          url: '/submit',
          sort: 6,
          status: 1,
          request: {
            query: { parameter: [] },
            header: { parameter: [] },
            cookie: { parameter: [] },
            body: {
              mode: 'urlencoded',
              parameter: [{ param_id: 'p1', key: 'action', value: 'create', is_checked: 1 }],
            },
            auth: { type: 'inherit' },
          },
        };

        const globalParams = {
          header: [{ param_id: 'gh1', key: 'X-Tenant', value: '{{tenant_code}}', is_checked: 1 }],
          query: [{ param_id: 'gq1', key: 'region', value: '{{env_region}}', is_checked: 1 }],
          cookie: [{ param_id: 'gc1', key: 'session', value: '{{env_session}}', is_checked: 1 }],
          body: [{ param_id: 'gb1', key: 'env_name', value: '{{env_label}}', is_checked: 1 }],
          vars: [{ param_id: 'gv1', key: 'env_label', value: 'base-{{env_region}}', is_checked: 1 }],
          auth: { type: 'bearer' as const, bearer: { token: '{{env_bearer}}' } },
        };

        const mergedApi = ParamUtils.mergeApiWithFolderParams(api, [], {}, globalParams);
        const envVars = {
          tenant_code: 'acme-cn',
          env_region: 'shanghai',
          env_session: 'sess_xyz',
          env_bearer: 'tok_env_888',
        };
        const globalVars = {
          env_label: 'base-{{env_region}}',
        };

        const res = await NetworkEngine.executeRequest(
          mergedApi,
          envVars,
          globalVars,
          `http://127.0.0.1:${port}`
        );

        expect(res.statusCode).toBe(200);
        expect(capturedUrl).toBe('/submit?region=shanghai');
        expect(capturedHeaders['x-tenant']).toBe('acme-cn');
        expect(capturedHeaders['authorization']).toBe('Bearer tok_env_888');
        expect(capturedHeaders['cookie']).toContain('session=sess_xyz');
        expect(capturedBody).toBe('env_name=base-shanghai&action=create');

        // Verify disabled_inherited omits global/system/auth items on actual HTTP send
        capturedHeaders = {};
        capturedUrl = '';
        capturedBody = '';
        const disabledApi: ApiDetail = {
          ...api,
          request: {
            ...api.request,
            disabled_inherited: {
              header: ['global:global:x-tenant', 'global:global:authorization', 'system:system:user-agent'],
              query: ['global:global:region'],
              cookie: ['global:global:session'],
              body: ['global:global:env_name'],
            },
          },
        };
        const mergedDisabled = ParamUtils.mergeApiWithFolderParams(disabledApi, [], {}, globalParams);
        const resDisabled = await NetworkEngine.executeRequest(
          mergedDisabled,
          envVars,
          globalVars,
          `http://127.0.0.1:${port}`
        );
        expect(resDisabled.statusCode).toBe(200);
        expect(capturedUrl).toBe('/submit');
        expect(capturedHeaders['x-tenant']).toBeUndefined();
        expect(capturedHeaders['authorization']).toBeUndefined();
        expect(resDisabled.actualRequest?.headers['User-Agent']).toBeUndefined();
        expect(capturedHeaders['user-agent']).not.toBe('mypost/1.0 (Desktop; Offline)');
        expect(capturedHeaders['cookie']).toBeUndefined();
        expect(capturedBody).toBe('action=create');
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('should preserve exact raw bytes for binary file responses over HTTP/1.1 and HTTP/2', async () => {
      const http = await import('http');
      const http2 = await import('http2');
      // All byte values 0x00..0xFF plus PNG header bytes (would be corrupted by UTF-8 string decoding)
      const binaryPayload = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
      ]);
      const csvPayload = Buffer.from('id,name\n1,测试\n', 'utf-8');

      const h1Server = http.createServer((req, res) => {
        if (req.url === '/file.png') {
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Disposition': 'attachment; filename="logo.png"',
          });
          res.end(binaryPayload);
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="users.csv"',
        });
        res.end(csvPayload);
      });

      const h2Server = http2.createServer((_req, res) => {
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-disposition': 'attachment; filename="bundle.bin"',
        });
        res.end(binaryPayload);
      });

      await new Promise<void>((resolve) => h1Server.listen(0, '127.0.0.1', () => resolve()));
      await new Promise<void>((resolve) => h2Server.listen(0, '127.0.0.1', () => resolve()));

      const h1Port = (h1Server.address() as any).port;
      const h2Port = (h2Server.address() as any).port;

      try {
        const pngApi: ApiDetail = {
          target_id: 'bin-h1-png',
          parent_id: '0',
          project_id: 'proj-1',
          target_type: 'api',
          name: 'Binary PNG',
          method: 'GET',
          url: '/file.png',
          sort: 1,
          status: 1,
          request: {
            query: { parameter: [] },
            header: { parameter: [] },
            body: { mode: 'none' },
            auth: { type: 'none' },
          },
        };

        const pngRes = await NetworkEngine.executeRequest(pngApi, {}, {}, `http://127.0.0.1:${h1Port}`);
        expect(pngRes.statusCode).toBe(200);
        expect(pngRes.isBinary).toBe(true);
        expect(pngRes.sizeBytes).toBe(binaryPayload.byteLength);
        expect(pngRes.rawText).toBe('');
        expect(Buffer.from(pngRes.rawBase64 || '', 'base64').equals(binaryPayload)).toBe(true);

        const csvApi: ApiDetail = { ...pngApi, target_id: 'csv-h1', url: '/users.csv' };
        const csvRes = await NetworkEngine.executeRequest(csvApi, {}, {}, `http://127.0.0.1:${h1Port}`);
        expect(csvRes.statusCode).toBe(200);
        expect(csvRes.isBinary).toBe(false);
        expect(csvRes.rawText).toBe('id,name\n1,测试\n');
        expect(Buffer.from(csvRes.rawBase64 || '', 'base64').equals(csvPayload)).toBe(true);

        const h2Api: ApiDetail = {
          ...pngApi,
          target_id: 'bin-h2',
          protocol: 'http/2',
          url: '/bundle.bin',
        };
        const h2Res = await NetworkEngine.executeRequest(h2Api, {}, {}, `http://127.0.0.1:${h2Port}`);
        expect(h2Res.statusCode).toBe(200);
        expect(h2Res.isBinary).toBe(true);
        expect(h2Res.sizeBytes).toBe(binaryPayload.byteLength);
        expect(Buffer.from(h2Res.rawBase64 || '', 'base64').equals(binaryPayload)).toBe(true);
      } finally {
        await Promise.all([
          new Promise<void>((resolve) => h1Server.close(() => resolve())),
          new Promise<void>((resolve) => h2Server.close(() => resolve())),
        ]);
      }
    });
  });
});
