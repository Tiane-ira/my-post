import { parseContentType } from './responseUtils';

export type ResponseFormat =
  | 'json'
  | 'ndjson'
  | 'jsonp'
  | 'xml'
  | 'html'
  | 'css'
  | 'javascript'
  | 'yaml'
  | 'urlencoded'
  | 'text';

export const RESPONSE_FORMAT_LABELS: Record<ResponseFormat, string> = {
  json: 'JSON',
  ndjson: 'NDJSON',
  jsonp: 'JSONP',
  xml: 'XML',
  html: 'HTML',
  css: 'CSS',
  javascript: 'JS',
  yaml: 'YAML',
  urlencoded: 'Form',
  text: 'Text',
};

export interface FormatValidationResult {
  isValid: boolean;
  message: string;
  errorLine?: number;
  errorColumn?: number;
}

const HTML_VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const HTML_ROOT_HINTS = new Set([
  'html',
  'head',
  'body',
  'div',
  'span',
  'p',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'table',
  'ul',
  'ol',
  'form',
  'script',
  'style',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

const HTML_RAW_CONTENT_TAGS = new Set(['script', 'style', 'pre', 'textarea']);

const XSSI_PREFIXES = [")]}',", 'while(1);', 'for(;;);'];

function stripBom(text: string): string {
  return (text || '').replace(/^\uFEFF/, '');
}

function splitXssiPrefix(text: string): { prefix: string; body: string } | null {
  const trimmed = stripBom(text).trimStart();
  for (const prefix of XSSI_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      return { prefix, body: trimmed.slice(prefix.length).trimStart() };
    }
  }
  return null;
}

function maskTemplateVars(text: string): { masked: string; varMap: Map<string, string> } {
  const varMap = new Map<string, string>();
  let varIdx = 0;
  const masked = text.replace(/"(?:\\.|[^"\\])*"|\{\{\s*[\w.-]+\s*\}\}/g, (match) => {
    if (match.startsWith('"')) return match;
    const placeholder = `__VAR_TOKEN_${varIdx++}__`;
    varMap.set(placeholder, match);
    return `"${placeholder}"`;
  });
  return { masked, varMap };
}

function restoreTemplateVars(text: string, varMap: Map<string, string>): string {
  let result = text;
  varMap.forEach((orig, placeholder) => {
    result = result.replace(new RegExp(`"${placeholder}"`, 'g'), orig);
  });
  return result;
}

function isJsonLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return false;
  }
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

function isNdjsonText(text: string): boolean {
  const lines = stripBom(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return false;
  return lines.every(isJsonLine);
}

function matchJsonp(text: string): { callback: string; jsonBody: string; trailing: string } | null {
  const trimmed = stripBom(text).trim();
  const match = /^([a-zA-Z_$][\w$.]*)\s*\(\s*([\s\S]*)\s*\)\s*(;?)$/.exec(trimmed);
  if (!match) return null;
  const candidate = match[2].trim();
  if (!candidate.startsWith('{') && !candidate.startsWith('[')) return null;
  try {
    JSON.parse(candidate);
    return { callback: match[1], jsonBody: candidate, trailing: match[3] || '' };
  } catch {
    return null;
  }
}

/**
 * Automatically detects the HTTP response body format using Content-Type headers and content sniffing.
 */
export function detectResponseFormat(
  rawText: string,
  headers?: Record<string, string>
): ResponseFormat {
  const clean = stripBom(rawText || '').trim();
  const { mimeType } = parseContentType(headers);

  if (mimeType) {
    if (
      mimeType === 'application/x-ndjson' ||
      mimeType === 'application/ndjson' ||
      mimeType === 'application/jsonl' ||
      mimeType === 'application/stream+json'
    ) {
      return 'ndjson';
    }
    if (mimeType === 'application/json' || mimeType.endsWith('+json')) {
      if (clean && !clean.startsWith('{') && !clean.startsWith('[') && isNdjsonText(clean)) {
        return 'ndjson';
      }
      if (clean && isNdjsonText(clean)) {
        try {
          JSON.parse(clean);
          return 'json';
        } catch {
          return 'ndjson';
        }
      }
      return 'json';
    }
    if (mimeType === 'text/html' || mimeType === 'application/xhtml+xml') {
      return 'html';
    }
    if (
      mimeType === 'application/xml' ||
      mimeType === 'text/xml' ||
      mimeType === 'image/svg+xml' ||
      mimeType.endsWith('+xml')
    ) {
      return 'xml';
    }
    if (mimeType === 'text/css') {
      return 'css';
    }
    if (
      mimeType === 'application/javascript' ||
      mimeType === 'text/javascript' ||
      mimeType === 'application/x-javascript' ||
      mimeType === 'application/ecmascript'
    ) {
      return matchJsonp(clean) ? 'jsonp' : 'javascript';
    }
    if (
      mimeType === 'application/yaml' ||
      mimeType === 'application/x-yaml' ||
      mimeType === 'text/yaml' ||
      mimeType === 'text/x-yaml'
    ) {
      return 'yaml';
    }
    if (mimeType === 'application/x-www-form-urlencoded') {
      return 'urlencoded';
    }
  }

  if (!clean) return 'text';

  const xssi = splitXssiPrefix(clean);
  if (xssi) {
    try {
      JSON.parse(xssi.body);
      return 'json';
    } catch {
      // Fall through to normal sniffing
    }
  }

  if (clean.startsWith('{') || clean.startsWith('[')) {
    try {
      JSON.parse(clean);
      return 'json';
    } catch {
      if (isNdjsonText(clean)) {
        return 'ndjson';
      }
      if (
        (clean.startsWith('{') && clean.endsWith('}')) ||
        (clean.startsWith('[') && clean.endsWith(']'))
      ) {
        return 'json';
      }
    }
  }

  if (matchJsonp(clean)) {
    return 'jsonp';
  }

  if (/^<!doctype\s+html/i.test(clean) || /^<html[\s>]/i.test(clean)) {
    return 'html';
  }

  if (/^<\?xml[\s?]/i.test(clean) || /^<svg[\s>]/i.test(clean) || /^<soap(?:env)?:Envelope[\s>]/i.test(clean)) {
    return 'xml';
  }

  const rootTagMatch = /^<([a-zA-Z_][\w:.-]*)(?:[\s>/])/.exec(clean);
  if (rootTagMatch) {
    const tagLower = rootTagMatch[1].toLowerCase();
    if (HTML_ROOT_HINTS.has(tagLower)) {
      return 'html';
    }
    if (clean.endsWith('>')) {
      return 'xml';
    }
  }

  return 'text';
}

type MarkupToken =
  | { kind: 'comment' | 'cdata' | 'pi' | 'doctype' | 'text'; value: string }
  | { kind: 'open'; tagName: string; raw: string }
  | { kind: 'close'; tagName: string; raw: string }
  | { kind: 'self'; tagName: string; raw: string };

function findTagEnd(source: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function tokenizeMarkup(source: string, isHtml: boolean): MarkupToken[] {
  const tokens: MarkupToken[] = [];
  let i = 0;

  while (i < source.length) {
    if (source[i] !== '<') {
      const nextLt = source.indexOf('<', i);
      const text = nextLt === -1 ? source.slice(i) : source.slice(i, nextLt);
      tokens.push({ kind: 'text', value: text });
      i = nextLt === -1 ? source.length : nextLt;
      continue;
    }

    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      const closeIdx = end === -1 ? source.length : end + 3;
      tokens.push({ kind: 'comment', value: source.slice(i, closeIdx) });
      i = closeIdx;
      continue;
    }

    if (source.startsWith('<![CDATA[', i)) {
      const end = source.indexOf(']]>', i + 9);
      const closeIdx = end === -1 ? source.length : end + 3;
      tokens.push({ kind: 'cdata', value: source.slice(i, closeIdx) });
      i = closeIdx;
      continue;
    }

    if (source.startsWith('<?', i)) {
      const end = source.indexOf('?>', i + 2);
      const closeIdx = end === -1 ? source.length : end + 2;
      tokens.push({ kind: 'pi', value: source.slice(i, closeIdx) });
      i = closeIdx;
      continue;
    }

    if (source.startsWith('<!', i)) {
      const end = findTagEnd(source, i + 2);
      const closeIdx = end === -1 ? source.length : end + 1;
      tokens.push({ kind: 'doctype', value: source.slice(i, closeIdx) });
      i = closeIdx;
      continue;
    }

    const end = findTagEnd(source, i + 1);
    if (end === -1) {
      tokens.push({ kind: 'text', value: source.slice(i) });
      break;
    }

    const rawTag = source.slice(i, end + 1);
    i = end + 1;

    if (rawTag.startsWith('</')) {
      const nameMatch = /^<\/\s*([^\s>]+)/.exec(rawTag);
      tokens.push({ kind: 'close', tagName: nameMatch?.[1] || '', raw: rawTag });
      continue;
    }

    const nameMatch = /^<\s*([^\s/>]+)/.exec(rawTag);
    const tagName = nameMatch?.[1] || '';
    const isSelf = rawTag.endsWith('/>') || (isHtml && HTML_VOID_TAGS.has(tagName.toLowerCase()));

    if (isSelf) {
      tokens.push({ kind: 'self', tagName, raw: rawTag });
      continue;
    }

    tokens.push({ kind: 'open', tagName, raw: rawTag });

    if (isHtml && HTML_RAW_CONTENT_TAGS.has(tagName.toLowerCase())) {
      const closeRegex = new RegExp(`</\\s*${tagName}\\s*>`, 'i');
      const rest = source.slice(i);
      const closeMatch = closeRegex.exec(rest);
      if (closeMatch) {
        const inner = rest.slice(0, closeMatch.index);
        if (inner) {
          tokens.push({ kind: 'text', value: inner });
        }
        tokens.push({
          kind: 'close',
          tagName,
          raw: rest.slice(closeMatch.index, closeMatch.index + closeMatch[0].length),
        });
        i += closeMatch.index + closeMatch[0].length;
      }
    }
  }

  return tokens;
}

function formatMarkup(source: string, isHtml: boolean, indentSize = 2): string {
  const clean = stripBom(source).trim();
  if (!clean) return '';

  const tokens = tokenizeMarkup(clean, isHtml);
  if (!tokens.some((t) => t.kind === 'open' || t.kind === 'self' || t.kind === 'pi')) {
    return clean;
  }

  const lines: string[] = [];
  let depth = 0;
  const pad = (level: number) => ' '.repeat(Math.max(0, level) * indentSize);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];

    if (tok.kind === 'text') {
      const trimmed = tok.value.trim();
      if (trimmed) {
        lines.push(`${pad(depth)}${trimmed}`);
      }
      continue;
    }

    if (tok.kind === 'pi' || tok.kind === 'doctype' || tok.kind === 'comment' || tok.kind === 'cdata' || tok.kind === 'self') {
      lines.push(`${pad(depth)}${tok.kind === 'self' ? tok.raw : tok.value}`);
      continue;
    }

    if (tok.kind === 'open') {
      const next = tokens[i + 1];
      const afterNext = tokens[i + 2];

      // Keep empty element <tag></tag> on one line
      if (next?.kind === 'close' && next.tagName.toLowerCase() === tok.tagName.toLowerCase()) {
        lines.push(`${pad(depth)}${tok.raw}${next.raw}`);
        i += 1;
        continue;
      }

      // Keep single-line text element <tag>text</tag> on one line (unless text itself is multiline)
      if (
        next?.kind === 'text' &&
        afterNext?.kind === 'close' &&
        afterNext.tagName.toLowerCase() === tok.tagName.toLowerCase()
      ) {
        const textTrimmed = next.value.trim();
        if (!textTrimmed.includes('\n')) {
          lines.push(`${pad(depth)}${tok.raw}${textTrimmed}${afterNext.raw}`);
          i += 2;
          continue;
        }
      }

      lines.push(`${pad(depth)}${tok.raw}`);
      depth++;
      continue;
    }

    if (tok.kind === 'close') {
      depth = Math.max(0, depth - 1);
      lines.push(`${pad(depth)}${tok.raw}`);
    }
  }

  return lines.join('\n');
}

/**
 * Beautifies XML content with 2-space indentation while preserving CDATA, comments, and inline text tags.
 */
export function formatXml(xml: string, indentSize = 2): string {
  return formatMarkup(xml, false, indentSize);
}

/**
 * Beautifies HTML content with 2-space indentation while respecting void and raw-content tags.
 */
export function formatHtml(html: string, indentSize = 2): string {
  return formatMarkup(html, true, indentSize);
}

/**
 * Beautifies CSS stylesheets while preserving strings and comments.
 */
export function formatCss(css: string, indentSize = 2): string {
  const clean = stripBom(css).trim();
  if (!clean) return '';

  let out = '';
  let depth = 0;
  let quote: string | null = null;
  let inComment = false;
  const pad = () => ' '.repeat(Math.max(0, depth) * indentSize);

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        i++;
        inComment = false;
        out += '\n' + pad();
      }
      continue;
    }

    if (quote) {
      out += ch;
      if (ch === '\\' && next) {
        out += next;
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      inComment = true;
      out = out.trimEnd();
      if (out && !out.endsWith('\n')) out += '\n' + pad();
      out += '/*';
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }

    if (ch === '{') {
      out = out.replace(/[ \t]+$/, '');
      if (out && !out.endsWith(' ') && !out.endsWith('\n')) out += ' ';
      depth++;
      out += '{\n' + pad();
      continue;
    }

    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      out = out.trimEnd();
      if (out && !out.endsWith('\n')) out += '\n';
      out += pad() + '}\n' + (depth === 0 ? '\n' : '') + pad();
      continue;
    }

    if (ch === ';') {
      out = out.trimEnd() + ';\n' + pad();
      continue;
    }

    if (/\s/.test(ch)) {
      if (out.endsWith('\n') || out.endsWith(' ') || out.endsWith('\t')) {
        continue;
      }
      out += ' ';
      continue;
    }

    out += ch;
  }

  return out
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatJsonText(rawText: string): string {
  const clean = stripBom(rawText).trim();
  if (!clean) return '';

  const xssi = splitXssiPrefix(clean);
  if (xssi) {
    try {
      const parsed = JSON.parse(xssi.body);
      return `${xssi.prefix}\n${JSON.stringify(parsed, null, 2)}`;
    } catch {
      return clean;
    }
  }

  const { masked, varMap } = maskTemplateVars(clean);
  try {
    const parsed = JSON.parse(masked);
    const formatted = JSON.stringify(parsed, null, 2);
    return restoreTemplateVars(formatted, varMap);
  } catch {
    return stripBom(rawText);
  }
}

/**
 * Formats an HTTP response body according to the detected or specified format.
 */
export function formatResponseText(rawText: string, format: ResponseFormat): string {
  const clean = stripBom(rawText || '');
  if (!clean.trim()) return clean;

  switch (format) {
    case 'json':
      return formatJsonText(clean);
    case 'ndjson':
      return clean
        .split(/\r?\n/)
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return '';
          try {
            return JSON.stringify(JSON.parse(trimmed), null, 2);
          } catch {
            return trimmed;
          }
        })
        .filter(Boolean)
        .join('\n');
    case 'jsonp': {
      const matched = matchJsonp(clean);
      if (!matched) return clean;
      try {
        const formatted = JSON.stringify(JSON.parse(matched.jsonBody), null, 2);
        return `${matched.callback}(${formatted})${matched.trailing}`;
      } catch {
        return clean;
      }
    }
    case 'xml':
      return formatXml(clean);
    case 'html':
      return formatHtml(clean);
    case 'css':
      return formatCss(clean);
    case 'urlencoded': {
      const trimmed = clean.trim();
      if (!trimmed.includes('\n') && trimmed.includes('&')) {
        return trimmed.split('&').join('\n');
      }
      return trimmed;
    }
    case 'javascript':
    case 'yaml':
    case 'text':
    default:
      return clean;
  }
}

/**
 * Validates structured text content (JSON, NDJSON, XML, etc.) and locates syntax error lines.
 */
export function validateStructuredContent(
  value: string,
  format: ResponseFormat
): FormatValidationResult {
  const trimmed = stripBom(value || '').trim();
  if (!trimmed) {
    return { isValid: true, message: `${RESPONSE_FORMAT_LABELS[format]} 内容为空` };
  }

  if (format === 'json') {
    const xssi = splitXssiPrefix(trimmed);
    const candidate = xssi ? xssi.body : trimmed;
    const { masked } = maskTemplateVars(candidate);
    try {
      JSON.parse(masked);
      return { isValid: true, message: 'JSON 结构合法有效' };
    } catch (err: any) {
      const msg: string = err.message || 'JSON 语法错误';
      let errorLine: number | undefined;
      let errorColumn: number | undefined;

      const lineMatch = msg.match(/line\s+(\d+)/i) || msg.match(/position\s+(\d+)/i);
      const colMatch = msg.match(/column\s+(\d+)/i);

      if (lineMatch && msg.includes('line')) {
        errorLine = parseInt(lineMatch[1], 10);
      } else if (lineMatch && msg.includes('position')) {
        const pos = parseInt(lineMatch[1], 10);
        const textBeforePos = masked.slice(0, pos);
        errorLine = textBeforePos.split('\n').length;
        errorColumn = textBeforePos.split('\n').pop()?.length || 1;
      }

      if (colMatch) {
        errorColumn = parseInt(colMatch[1], 10);
      }

      return { isValid: false, message: msg, errorLine, errorColumn };
    }
  }

  if (format === 'ndjson') {
    const rawLines = stripBom(value || '').split(/\r?\n/);
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (!line) continue;
      try {
        JSON.parse(line);
      } catch {
        // Multi-line formatted NDJSON is valid if concatenated JSON values are valid;
        // only flag when whole text can't be parsed as sequential JSON blocks.
        const blocks = trimmed.split(/\n(?=\{|\[)/);
        for (let b = 0; b < blocks.length; b++) {
          try {
            JSON.parse(blocks[b]);
          } catch (err: any) {
            return {
              isValid: false,
              message: err?.message || 'NDJSON 语法错误',
              errorLine: i + 1,
            };
          }
        }
        break;
      }
    }
    return { isValid: true, message: 'NDJSON 结构合法有效' };
  }

  if (format === 'xml') {
    const stack: Array<{ tag: string; line: number }> = [];
    const tokens = tokenizeMarkup(stripBom(value || ''), false);
    let currentLine = 1;
    let hasRootTag = false;

    for (const tok of tokens) {
      if (tok.kind === 'open') {
        hasRootTag = true;
        stack.push({ tag: tok.tagName, line: currentLine });
      } else if (tok.kind === 'self') {
        hasRootTag = true;
      } else if (tok.kind === 'close') {
        hasRootTag = true;
        const last = stack.pop();
        if (!last) {
          return {
            isValid: false,
            message: `多余的结束标签 </${tok.tagName}>`,
            errorLine: currentLine,
          };
        }
        if (last.tag !== tok.tagName) {
          return {
            isValid: false,
            message: `XML 标签不匹配: 期望 </${last.tag}>，实际为 </${tok.tagName}>`,
            errorLine: currentLine,
          };
        }
      }
      const chunk = tok.kind === 'open' || tok.kind === 'close' || tok.kind === 'self' ? tok.raw : tok.value;
      const newlines = chunk.match(/\n/g);
      if (newlines) currentLine += newlines.length;
    }

    if (!hasRootTag) {
      return { isValid: false, message: '未检测到有效的 XML 标签', errorLine: 1 };
    }
    if (stack.length > 0) {
      const unclosed = stack[stack.length - 1];
      return {
        isValid: false,
        message: `未闭合的 XML 标签 <${unclosed.tag}>`,
        errorLine: unclosed.line,
      };
    }
    return { isValid: true, message: 'XML 结构合法有效' };
  }

  return { isValid: true, message: `${RESPONSE_FORMAT_LABELS[format]} 格式` };
}
