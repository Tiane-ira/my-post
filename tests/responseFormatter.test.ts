import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { foldable } from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import {
  detectResponseFormat,
  formatCss,
  formatHtml,
  formatResponseText,
  formatXml,
  validateStructuredContent,
} from '../src/common/responseFormatter';

describe('responseFormatter', () => {
  describe('detectResponseFormat', () => {
    it('detects JSON from Content-Type, +json suffix, BOM, XSSI, and text/plain sniffing', () => {
      expect(detectResponseFormat('{"a":1}', { 'Content-Type': 'application/json; charset=utf-8' })).toBe('json');
      expect(detectResponseFormat('{"title":"Not Found"}', { 'content-type': 'application/problem+json' })).toBe('json');
      expect(detectResponseFormat('\uFEFF{"bom":true}', { 'content-type': 'text/plain' })).toBe('json');
      expect(detectResponseFormat(")]}',\n{\"xssi\":1}", { 'content-type': 'text/plain' })).toBe('json');
      expect(detectResponseFormat('[{"id":1}]')).toBe('json');
    });

    it('detects NDJSON and JSONP accurately', () => {
      const ndjson = '{"id":1}\n{"id":2}';
      expect(detectResponseFormat(ndjson, { 'content-type': 'application/x-ndjson' })).toBe('ndjson');
      expect(detectResponseFormat(ndjson, { 'content-type': 'application/json' })).toBe('ndjson');
      expect(detectResponseFormat(ndjson)).toBe('ndjson');

      expect(
        detectResponseFormat('cb({"ok":true});', { 'content-type': 'application/javascript' })
      ).toBe('jsonp');
      expect(
        detectResponseFormat('const x = 1;', { 'content-type': 'application/javascript' })
      ).toBe('javascript');
    });

    it('detects XML, SVG, SOAP, HTML, CSS, YAML, and form-urlencoded', () => {
      expect(detectResponseFormat('<root><a/></root>', { 'content-type': 'application/xml' })).toBe('xml');
      expect(detectResponseFormat('<svg><circle/></svg>', { 'content-type': 'image/svg+xml' })).toBe('xml');
      expect(detectResponseFormat('<?xml version="1.0"?><note><to>Bob</to></note>', { 'content-type': 'text/plain' })).toBe('xml');
      expect(detectResponseFormat('<soap:Envelope><soap:Body/></soap:Envelope>')).toBe('xml');

      expect(detectResponseFormat('<!DOCTYPE html><html><body>Hi</body></html>')).toBe('html');
      expect(detectResponseFormat('<div>hello</div>', { 'content-type': 'text/html; charset=utf-8' })).toBe('html');

      expect(detectResponseFormat('body{color:red}', { 'content-type': 'text/css' })).toBe('css');
      expect(detectResponseFormat('name: mypost\nversion: 1', { 'content-type': 'application/yaml' })).toBe('yaml');
      expect(
        detectResponseFormat('access_token=abc&expires_in=3600', {
          'content-type': 'application/x-www-form-urlencoded',
        })
      ).toBe('urlencoded');
      expect(detectResponseFormat('plain log line', { 'content-type': 'text/plain' })).toBe('text');
    });
  });

  describe('formatResponseText', () => {
    it('formats minified JSON, NDJSON, JSONP, and urlencoded bodies', () => {
      expect(formatResponseText('\uFEFF{"a":1,"b":[2,3]}', 'json')).toBe(
        '{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}'
      );
      expect(formatResponseText(")]}',\n{\"ok\":true}", 'json')).toBe(
        ")]}',\n{\n  \"ok\": true\n}"
      );
      expect(formatResponseText('{"a":1}\n{"b":2}', 'ndjson')).toBe(
        '{\n  "a": 1\n}\n{\n  "b": 2\n}'
      );
      expect(formatResponseText('cb({"ok":true});', 'jsonp')).toBe(
        'cb({\n  "ok": true\n});'
      );
      expect(formatResponseText('a=1&b=2&c=3', 'urlencoded')).toBe('a=1\nb=2\nc=3');
    });

    it('formats XML while preserving CDATA, comments, attributes with >, and inline text tags', () => {
      const rawXml =
        '<?xml version="1.0" encoding="UTF-8"?><root attr="1>0"><!-- comment --><user id="1"><name>Alice</name><empty></empty><self/><raw><![CDATA[<tag>keep</tag>]]></raw></user></root>';
      const formatted = formatXml(rawXml);
      expect(formatted).toBe(
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<root attr="1>0">',
          '  <!-- comment -->',
          '  <user id="1">',
          '    <name>Alice</name>',
          '    <empty></empty>',
          '    <self/>',
          '    <raw>',
          '      <![CDATA[<tag>keep</tag>]]>',
          '    </raw>',
          '  </user>',
          '</root>',
        ].join('\n')
      );
    });

    it('formats HTML cleanly with void elements and script content preserved', () => {
      const rawHtml =
        '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Demo</title></head><body><br><div class="box"><p>Hello</p></div><script>if(a<b){console.log("ok")}</script></body></html>';
      const formatted = formatHtml(rawHtml);
      expect(formatted).toContain('<meta charset="utf-8">');
      expect(formatted).toContain('  <title>Demo</title>');
      expect(formatted).toContain('  <p>Hello</p>');
      expect(formatted).toContain('if(a<b){console.log("ok")}');
    });

    it('formats minified CSS', () => {
      const css = 'body{margin:0;padding:0}.btn{color:"a;b";}';
      expect(formatCss(css)).toBe(
        ['body {', '  margin:0;', '  padding:0', '}', '', '.btn {', '  color:"a;b";', '}'].join('\n')
      );
    });
  });

  describe('validateStructuredContent', () => {
    it('validates JSON and XML and reports accurate error lines', () => {
      expect(validateStructuredContent('{"ok": true}', 'json').isValid).toBe(true);
      expect(validateStructuredContent('{"ok": }', 'json').isValid).toBe(false);

      expect(validateStructuredContent('<root><item>1</item></root>', 'xml').isValid).toBe(true);
      const mismatch = validateStructuredContent('<root>\n  <item>1</wrong>\n</root>', 'xml');
      expect(mismatch.isValid).toBe(false);
      expect(mismatch.errorLine).toBe(2);

      const unclosed = validateStructuredContent('<root>\n  <open>\n</root>', 'xml');
      expect(unclosed.isValid).toBe(false);

      expect(validateStructuredContent('<div>ok</div>', 'html').isValid).toBe(true);
      expect(validateStructuredContent('plain text', 'text').isValid).toBe(true);
    });
  });

  describe('CodeMirror structural folding recognition', () => {
    it('detects foldable ranges in formatted JSON, XML, HTML, and CSS', () => {
      const formattedJson = formatResponseText('{"compilerOptions":{"target":"ESNext","lib":["DOM"]}}', 'json');
      const jsonState = EditorState.create({ doc: formattedJson, extensions: [json()] });
      const jsonLine1 = jsonState.doc.line(1);
      const jsonLine2 = jsonState.doc.line(2);
      expect(foldable(jsonState, jsonLine1.from, jsonLine1.to)).not.toBeNull();
      expect(foldable(jsonState, jsonLine2.from, jsonLine2.to)).not.toBeNull();

      const formattedXml = formatResponseText('<root><user><name>Alice</name></user></root>', 'xml');
      const xmlState = EditorState.create({ doc: formattedXml, extensions: [xml()] });
      const xmlLine1 = xmlState.doc.line(1);
      const xmlLine2 = xmlState.doc.line(2);
      expect(foldable(xmlState, xmlLine1.from, xmlLine1.to)).not.toBeNull();
      expect(foldable(xmlState, xmlLine2.from, xmlLine2.to)).not.toBeNull();

      const formattedHtml = formatResponseText('<html><body><div><p>hi</p></div></body></html>', 'html');
      const htmlState = EditorState.create({ doc: formattedHtml, extensions: [html()] });
      expect(foldable(htmlState, htmlState.doc.line(1).from, htmlState.doc.line(1).to)).not.toBeNull();

      const formattedCss = formatResponseText('body{margin:0;padding:0}', 'css');
      const cssState = EditorState.create({ doc: formattedCss, extensions: [css()] });
      expect(foldable(cssState, cssState.doc.line(1).from, cssState.doc.line(1).to)).not.toBeNull();
    });

    it('expands single-line nested arrays/objects and preserves quoted/unquoted template variables for folding', () => {
      const compactReq = [
        '{',
        '  "name": "张三",',
        '  "age": {{user_age}},',
        '  "roles": ["{{role1}}", "tester"],',
        '  "meta": {"env": "dev"}',
        '}',
      ].join('\n');

      const formatted = formatResponseText(compactReq, 'json');
      expect(formatted).toContain('"age": {{user_age}}');
      expect(formatted).toContain('  "roles": [\n    "{{role1}}",\n    "tester"\n  ]');
      expect(formatted).toContain('  "meta": {\n    "env": "dev"\n  }');

      const foldableClean = formatted.replace('{{user_age}}', '28');
      const state = EditorState.create({ doc: foldableClean, extensions: [json()] });
      // Line 4 is `"roles": [` and line 8 is `"meta": {`
      expect(foldable(state, state.doc.line(4).from, state.doc.line(4).to)).not.toBeNull();
      expect(foldable(state, state.doc.line(8).from, state.doc.line(8).to)).not.toBeNull();
    });
  });
});
