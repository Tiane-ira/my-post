import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Sparkles,
  Copy,
  Check,
  Search,
  ChevronUp,
  ChevronDown,
  Replace,
  X,
  WrapText,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import { Compartment, EditorState, RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  KeyBinding,
  ViewPlugin,
  ViewUpdate,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import {
  HighlightStyle,
  bracketMatching,
  codeFolding,
  foldAll,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  unfoldAll,
} from '@codemirror/language';
import {
  copyLineDown,
  defaultKeymap,
  deleteLine,
  history,
  historyKeymap,
  indentWithTab,
  redo,
} from '@codemirror/commands';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import {
  SearchQuery,
  findNext,
  findPrevious,
  highlightSelectionMatches,
  replaceAll,
  replaceNext,
  search,
  setSearchQuery as setCmSearchQuery,
} from '@codemirror/search';
import { json } from '@codemirror/lang-json';
import { xml, xmlLanguage } from '@codemirror/lang-xml';
import { html, htmlLanguage } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { yaml } from '@codemirror/lang-yaml';
import { tags } from '@lezer/highlight';
import {
  FormatValidationResult,
  RESPONSE_FORMAT_LABELS,
  ResponseFormat,
  formatResponseText,
  validateStructuredContent,
} from '../../../common/responseFormatter';

export interface JsonCodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  className?: string;
  readOnly?: boolean;
  format?: ResponseFormat;
  autoFormat?: boolean;
  showToolbar?: boolean;
  minHeight?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLElement>) => void;
}

interface SearchMatch {
  index: number;
  length: number;
  line: number;
  col: number;
}

export function canBeautifyFormat(format: ResponseFormat): boolean {
  return (
    format === 'json' ||
    format === 'ndjson' ||
    format === 'jsonp' ||
    format === 'xml' ||
    format === 'html' ||
    format === 'css' ||
    format === 'urlencoded'
  );
}

export function formatEditorDocument(view: EditorView, format: ResponseFormat): boolean {
  if (view.state.readOnly) return false;
  if (!canBeautifyFormat(format)) return true;
  const current = view.state.doc.toString();
  if (!current.trim()) return true;
  const formatted = formatResponseText(current, format);
  if (formatted !== current) {
    view.dispatch({
      changes: { from: 0, to: current.length, insert: formatted },
      userEvent: 'input.format',
    });
  }
  return true;
}

export function createEditorShortcutKeymap(getFormat: () => ResponseFormat): readonly KeyBinding[] {
  return [
    { key: 'Mod-d', run: copyLineDown },
    { key: 'Mod-y', run: deleteLine },
    // Keep redo accessible on Windows/Linux after Ctrl+Y is bound to deleteLine.
    { key: 'Mod-Shift-z', run: redo, preventDefault: true },
    {
      key: 'Mod-Alt-l',
      run: (view) => formatEditorDocument(view, getFormat()),
    },
  ];
}

export function getLanguageExtension(format: ResponseFormat) {
  switch (format) {
    case 'json':
    case 'ndjson':
      return [
        EditorState.languageData.of(() => [
          { closeBrackets: { brackets: ['[', '{', '"'], before: ')]}:;>,' } },
        ]),
        json(),
      ];
    case 'xml':
      return [
        xml(),
        xmlLanguage.data.of({
          closeBrackets: { brackets: ['<', '"', "'", '(', '[', '{'], before: ')]}:;><' },
        }),
      ];
    case 'html':
      return [
        html(),
        htmlLanguage.data.of({
          closeBrackets: { brackets: ['<', '"', "'", '(', '[', '{'], before: ')]}:;><' },
        }),
      ];
    case 'css':
      return css();
    case 'javascript':
    case 'jsonp':
      return javascript();
    case 'yaml':
      return yaml();
    case 'urlencoded':
    case 'text':
    default:
      return [];
  }
}

const mypostHighlightStyle = HighlightStyle.define([
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--cm-tok-property)' },
  { tag: [tags.string, tags.attributeValue], color: 'var(--cm-tok-string)' },
  { tag: [tags.number, tags.integer, tags.float], color: 'var(--cm-tok-number)' },
  { tag: [tags.bool, tags.null, tags.atom], color: 'var(--cm-tok-bool)' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.definitionKeyword], color: 'var(--cm-tok-keyword)' },
  { tag: [tags.tagName], color: 'var(--cm-tok-tag)' },
  { tag: [tags.comment], color: 'var(--cm-tok-comment)', fontStyle: 'italic' },
  { tag: [tags.brace, tags.squareBracket, tags.angleBracket, tags.punctuation, tags.separator], color: 'var(--cm-tok-punctuation)' },
]);

const mypostEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-card)',
    color: 'var(--text-primary)',
    fontSize: '12px',
    fontFamily: '"Cascadia Code", "Fira Code", "JetBrains Mono", Consolas, Monaco, "Courier New", monospace',
  },
  '.cm-scroller': {
    overflow: 'auto',
    lineHeight: '19px',
    fontFamily: 'inherit',
  },
  '.cm-content': {
    padding: '8px 0',
    caretColor: 'var(--accent)',
    userSelect: 'text',
    WebkitUserSelect: 'text',
  },
  '.cm-line': {
    padding: '0 10px 0 6px',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-card)',
    color: 'var(--text-muted)',
    borderRight: '1px solid var(--border-color)',
    userSelect: 'none',
    paddingLeft: '4px',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    minWidth: '28px',
    padding: '0 4px 0 6px',
    fontSize: '11px',
    lineHeight: '19px',
    opacity: '0.65',
  },
  '.cm-foldGutter .cm-gutterElement': {
    padding: '0 4px 0 0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    lineHeight: '19px',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--text-primary)',
    fontWeight: '600',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 26%, transparent) !important',
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--bg-secondary)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    borderRadius: '4px',
    padding: '0 6px',
    margin: '0 3px',
    fontSize: '11px',
    cursor: 'pointer',
  },
  '.cm-searchMatch': {
    backgroundColor: 'rgba(251, 191, 36, 0.28)',
    outline: '1px solid rgba(251, 191, 36, 0.55)',
    borderRadius: '2px',
  },
  '.cm-searchMatch-selected': {
    backgroundColor: 'rgba(245, 158, 11, 0.55)',
    outline: '1px solid rgba(245, 158, 11, 0.9)',
  },
  '.cm-matchingBracket': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent)',
    outline: '1px solid color-mix(in srgb, var(--accent) 55%, transparent)',
    borderRadius: '2px',
  },
});

const indentGuidesPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = this.buildDecorations(update.view);
      }
    }
    buildDecorations(view: EditorView): DecorationSet {
      const builder = new RangeSetBuilder<Decoration>();
      const guideDeco = Decoration.mark({ class: 'cm-indent-guide' });
      const seenLines = new Set<number>();

      for (const { from, to } of view.visibleRanges) {
        let pos = from;
        while (pos <= to) {
          const line = view.state.doc.lineAt(pos);
          if (!seenLines.has(line.number)) {
            seenLines.add(line.number);
            const text = line.text;
            let spaces = 0;
            while (spaces < text.length && text[spaces] === ' ') {
              spaces++;
            }
            for (let i = 0; i + 2 <= spaces; i += 2) {
              builder.add(line.from + i, line.from + i + 2, guideDeco);
            }
          }
          if (line.to >= to) break;
          pos = line.to + 1;
        }
      }
      return builder.finish();
    }
  },
  { decorations: (v) => v.decorations }
);

function createFoldMarker(open: boolean): HTMLElement {
  const span = document.createElement('span');
  span.className = 'cm-mypost-fold-marker';
  span.title = open ? '折叠代码块' : '展开代码块';
  span.innerHTML = open
    ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>'
    : '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>';
  return span;
}

export const JsonCodeEditor: React.FC<JsonCodeEditorProps> = ({
  value = '',
  onChange,
  placeholder = '{\n  "key": "value"\n}',
  className = '',
  readOnly = false,
  format = 'json',
  autoFormat = false,
  showToolbar = true,
  minHeight = '180px',
  onKeyDown,
}) => {
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const lastEmittedValueRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  const onKeyDownRef = useRef(onKeyDown);
  const readOnlyRef = useRef(readOnly);
  const formatRef = useRef(format);
  onChangeRef.current = onChange;
  onKeyDownRef.current = onKeyDown;
  readOnlyRef.current = readOnly;
  formatRef.current = format;

  const languageCompartment = useRef(new Compartment()).current;
  const readOnlyCompartment = useRef(new Compartment()).current;
  const wrapCompartment = useRef(new Compartment()).current;
  const placeholderCompartment = useRef(new Compartment()).current;

  const [docText, setDocText] = useState<string>(() =>
    autoFormat ? formatResponseText(value || '', format) : value || ''
  );
  const [isEditorMounted, setIsEditorMounted] = useState<boolean>(false);
  const [wrapLines, setWrapLines] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  // Search & Replace states
  const [showSearch, setShowSearch] = useState<boolean>(false);
  const [showReplace, setShowReplace] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [replaceQuery, setReplaceQuery] = useState<string>('');
  const [caseSensitive, setCaseSensitive] = useState<boolean>(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState<number>(0);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const lines = useMemo(() => (docText || '').split('\n'), [docText]);

  const validation: FormatValidationResult = useMemo(() => {
    return validateStructuredContent(docText || '', format);
  }, [docText, format]);

  // Calculate search matches count for badge display
  const searchMatches = useMemo<SearchMatch[]>(() => {
    if (!searchQuery.trim()) return [];
    const matches: SearchMatch[] = [];
    const text = docText || '';
    const query = caseSensitive ? searchQuery : searchQuery.toLowerCase();
    const target = caseSensitive ? text : text.toLowerCase();

    let pos = 0;
    while (pos < target.length) {
      const foundIdx = target.indexOf(query, pos);
      if (foundIdx === -1) break;
      const textBefore = text.substring(0, foundIdx);
      const lineArr = textBefore.split('\n');
      matches.push({
        index: foundIdx,
        length: query.length,
        line: lineArr.length,
        col: lineArr[lineArr.length - 1].length + 1,
      });
      pos = foundIdx + query.length;
    }
    return matches;
  }, [docText, searchQuery, caseSensitive]);

  useEffect(() => {
    if (searchMatches.length === 0 || activeMatchIndex >= searchMatches.length) {
      setActiveMatchIndex(0);
    }
  }, [searchMatches.length, activeMatchIndex]);

  // Mount CodeMirror 6 instance in browser/Electron
  useEffect(() => {
    if (!editorContainerRef.current) return;

    const hiddenSearchDom = document.createElement('div');
    hiddenSearchDom.style.display = 'none';

    const initialDoc = autoFormat ? formatResponseText(value || '', format) : value || '';
    const state = EditorState.create({
      doc: initialDoc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        foldGutter({ markerDOM: createFoldMarker }),
        codeFolding({ placeholderText: '...' }),
        indentGuidesPlugin,
        history(),
        drawSelection(),
        highlightActiveLine(),
        bracketMatching(),
        indentOnInput(),
        indentUnit.of('  '),
        syntaxHighlighting(mypostHighlightStyle),
        mypostEditorTheme,
        search({ createPanel: () => ({ dom: hiddenSearchDom }) }),
        highlightSelectionMatches(),
        keymap.of([
          ...createEditorShortcutKeymap(() => formatRef.current),
          ...closeBracketsKeymap,
          ...foldKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        // Language must come before closeBrackets so XML/HTML autoCloseTags handles `>` before bracket-skip.
        languageCompartment.of(getLanguageExtension(format)),
        closeBrackets(),
        readOnlyCompartment.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        wrapCompartment.of(wrapLines ? EditorView.lineWrapping : []),
        placeholderCompartment.of(cmPlaceholder(placeholder || '')),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isSyncingRef.current) {
            const nextText = update.state.doc.toString();
            lastEmittedValueRef.current = nextText;
            setDocText(nextText);
            onChangeRef.current?.(nextText);
          }
        }),
        EditorView.domEventHandlers({
          keydown: (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
              event.preventDefault();
              event.stopPropagation();
              setShowSearch(true);
              setTimeout(() => searchInputRef.current?.focus(), 50);
              return true;
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'h' && !readOnlyRef.current) {
              event.preventDefault();
              event.stopPropagation();
              setShowSearch(true);
              setShowReplace(true);
              setTimeout(() => searchInputRef.current?.focus(), 50);
              return true;
            }
            if (onKeyDownRef.current) {
              onKeyDownRef.current(event as unknown as React.KeyboardEvent<HTMLElement>);
            }
            return false;
          },
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: editorContainerRef.current,
    });

    editorViewRef.current = view;
    setIsEditorMounted(true);

    return () => {
      view.destroy();
      editorViewRef.current = null;
      setIsEditorMounted(false);
    };
  }, []);

  // Sync external value changes without disrupting user typing or folds when identical
  useEffect(() => {
    const rawNext = value || '';
    if (lastEmittedValueRef.current !== null && rawNext === lastEmittedValueRef.current) {
      return;
    }
    lastEmittedValueRef.current = null;
    const next = autoFormat ? formatResponseText(rawNext, format) : rawNext;
    setDocText(next);

    const view = editorViewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== next) {
      isSyncingRef.current = true;
      try {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: next },
        });
      } finally {
        isSyncingRef.current = false;
      }
    }
  }, [value, format, autoFormat]);

  // Sync language compartment
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view) return;
    view.dispatch({
      effects: languageCompartment.reconfigure(getLanguageExtension(format)),
    });
  }, [format, languageCompartment]);

  // Sync readOnly compartment
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartment.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly, readOnlyCompartment]);

  // Sync wrap compartment
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wrapCompartment.reconfigure(wrapLines ? EditorView.lineWrapping : []),
    });
  }, [wrapLines, wrapCompartment]);

  // Sync placeholder compartment
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view) return;
    view.dispatch({
      effects: placeholderCompartment.reconfigure(cmPlaceholder(placeholder || '')),
    });
  }, [placeholder, placeholderCompartment]);

  // Sync CodeMirror SearchQuery
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view) return;
    const query = new SearchQuery({
      search: showSearch ? searchQuery : '',
      replace: replaceQuery,
      caseSensitive,
    });
    view.dispatch({ effects: setCmSearchQuery.of(query) });
  }, [showSearch, searchQuery, replaceQuery, caseSensitive]);

  const handleNextMatch = useCallback(() => {
    if (searchMatches.length === 0 || !editorViewRef.current) return;
    findNext(editorViewRef.current);
    setActiveMatchIndex((prev) => (prev + 1) % searchMatches.length);
  }, [searchMatches.length]);

  const handlePrevMatch = useCallback(() => {
    if (searchMatches.length === 0 || !editorViewRef.current) return;
    findPrevious(editorViewRef.current);
    setActiveMatchIndex((prev) => (prev - 1 + searchMatches.length) % searchMatches.length);
  }, [searchMatches.length]);

  const handleReplaceCurrent = () => {
    if (readOnly || searchMatches.length === 0 || !editorViewRef.current) return;
    replaceNext(editorViewRef.current);
  };

  const handleReplaceAll = () => {
    if (readOnly || searchMatches.length === 0 || !searchQuery || !editorViewRef.current) return;
    replaceAll(editorViewRef.current);
  };

  const handleContainerKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      e.stopPropagation();
      setShowSearch(true);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h' && !readOnly) {
      e.preventDefault();
      e.stopPropagation();
      setShowSearch(true);
      setShowReplace(true);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else if (e.key === 'Escape' && showSearch) {
      setShowSearch(false);
      setShowReplace(false);
      editorViewRef.current?.focus();
    }
  };

  const isFoldableFormat =
    format === 'json' ||
    format === 'ndjson' ||
    format === 'jsonp' ||
    format === 'xml' ||
    format === 'html' ||
    format === 'css' ||
    format === 'javascript' ||
    format === 'yaml';

  const canBeautify = canBeautifyFormat(format);

  const handleFormat = () => {
    if (readOnly || !onChange || !canBeautify) return;
    const view = editorViewRef.current;
    if (view) {
      formatEditorDocument(view, format);
      return;
    }
    if (!(docText || '').trim()) return;
    const formatted = formatResponseText(docText, format);
    if (formatted !== docText) {
      lastEmittedValueRef.current = formatted;
      setDocText(formatted);
      onChange(formatted);
    }
  };

  const handleFoldAll = () => {
    if (editorViewRef.current) {
      foldAll(editorViewRef.current);
    }
  };

  const handleUnfoldAll = () => {
    if (editorViewRef.current) {
      unfoldAll(editorViewRef.current);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(docText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const jumpToErrorLine = () => {
    if (!validation.errorLine || !editorViewRef.current) return;
    const doc = editorViewRef.current.state.doc;
    const clampedLine = Math.min(Math.max(1, validation.errorLine), doc.lines);
    const lineInfo = doc.line(clampedLine);
    editorViewRef.current.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
    });
    editorViewRef.current.focus();
  };

  return (
    <div
      onKeyDown={handleContainerKeyDown}
      style={{ minHeight }}
      className={`flex flex-col bg-canvas border border-line rounded-lg overflow-hidden relative text-xs font-mono ${className}`}
    >
      {/* Sleek Top Toolbar */}
      {showToolbar && (
        <div className="h-8 px-2.5 bg-subtle/50 border-b border-line flex items-center justify-between shrink-0 select-none">
          {/* Left: Format Badge, Validation Indicator & Line Count */}
          <div className="flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded bg-surface border border-line text-[10px] font-mono font-semibold text-gray-300 uppercase select-none">
              {RESPONSE_FORMAT_LABELS[format]}
            </span>

            <div className="flex items-center text-[11px]">
              {validation.isValid ? (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-emerald-400/90 ml-0.5"
                  title={validation.message || '格式有效'}
                />
              ) : (
                <button
                  type="button"
                  onClick={jumpToErrorLine}
                  className="flex items-center gap-1 text-[11px] text-rose-400 font-sans ml-0.5 hover:underline cursor-pointer"
                  title={`${validation.message} (点击定位)`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                  <span>语法错误{validation.errorLine ? ` :${validation.errorLine}` : ''}</span>
                </button>
              )}
            </div>

            <span className="text-[10px] text-gray-500/80 font-mono ml-0.5 hidden sm:inline select-none">
              {lines.length} 行
            </span>
          </div>

          {/* Right: Consolidated Tools */}
          <div className="flex items-center gap-1">
            {isFoldableFormat && (
              <>
                <button
                  type="button"
                  onClick={handleFoldAll}
                  className="p-1.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition flex items-center justify-center"
                  title="全部折叠"
                  aria-label="全部折叠"
                >
                  <ChevronsDownUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleUnfoldAll}
                  className="p-1.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition flex items-center justify-center"
                  title="全部展开"
                  aria-label="全部展开"
                >
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {!readOnly && canBeautify && (
              <button
                type="button"
                onClick={handleFormat}
                className="p-1.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition flex items-center justify-center"
                title={`美化 ${RESPONSE_FORMAT_LABELS[format]} 结构 (Ctrl+Alt+L)`}
                aria-label={`美化 ${RESPONSE_FORMAT_LABELS[format]}`}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowSearch(!showSearch);
                if (!showSearch) {
                  setTimeout(() => searchInputRef.current?.focus(), 50);
                }
              }}
              className={`p-1.5 rounded hover:bg-hover transition flex items-center justify-center ${
                showSearch
                  ? 'bg-accent/15 text-accent'
                  : 'text-gray-400 hover:text-foreground'
              }`}
              title="搜索 (Ctrl+F)"
            >
              <Search className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setWrapLines(!wrapLines)}
              className={`p-1.5 rounded hover:bg-hover transition flex items-center justify-center ${
                wrapLines ? 'text-accent' : 'text-gray-400 hover:text-foreground'
              }`}
              title={wrapLines ? '关闭自动换行' : '开启自动换行'}
            >
              <WrapText className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleCopy}
              className="p-1.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition flex items-center justify-center"
              title="复制全部内容"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Floating Modern Search & Replace Card */}
      {showSearch && (
        <div className="absolute top-9 right-3 z-30 bg-surface/95 backdrop-blur-md border border-line shadow-2xl rounded-lg p-2 flex flex-col gap-1.5 min-w-[310px] max-w-[90%] text-xs font-sans">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 flex items-center">
              <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (e.shiftKey) handlePrevMatch();
                    else handleNextMatch();
                  } else if (e.key === 'Escape') {
                    setShowSearch(false);
                  }
                }}
                placeholder="搜索内容..."
                className="w-full bg-subtle border border-line rounded pl-7 pr-14 py-1 text-xs text-foreground placeholder:text-gray-500 focus:outline-none focus:border-accent font-mono"
              />
              <span className="absolute right-2 text-[10px] font-mono text-gray-400 select-none">
                {searchMatches.length > 0
                  ? `${activeMatchIndex + 1}/${searchMatches.length}`
                  : searchQuery
                  ? '0/0'
                  : ''}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setCaseSensitive(!caseSensitive)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                caseSensitive
                  ? 'bg-accent/20 border-accent/40 text-accent'
                  : 'bg-subtle border-line text-gray-400 hover:text-foreground'
              }`}
              title="区分大小写"
            >
              Aa
            </button>

            <button
              type="button"
              onClick={handlePrevMatch}
              disabled={searchMatches.length === 0}
              className="p-1 rounded hover:bg-hover text-gray-400 hover:text-foreground disabled:opacity-30"
              title="上一个匹配"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleNextMatch}
              disabled={searchMatches.length === 0}
              className="p-1 rounded hover:bg-hover text-gray-400 hover:text-foreground disabled:opacity-30"
              title="下一个匹配"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {!readOnly && (
              <button
                type="button"
                onClick={() => setShowReplace(!showReplace)}
                className={`p-1 rounded hover:bg-hover transition ${
                  showReplace ? 'text-accent bg-accent/15' : 'text-gray-400 hover:text-foreground'
                }`}
                title="展开/折叠替换"
              >
                <Replace className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowSearch(false);
                setShowReplace(false);
              }}
              className="p-1 rounded hover:bg-hover text-gray-400 hover:text-foreground"
              title="关闭搜索"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {showReplace && !readOnly && (
            <div className="flex items-center gap-1.5 pt-1 border-t border-line/50">
              <input
                type="text"
                value={replaceQuery}
                onChange={(e) => setReplaceQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleReplaceCurrent();
                }}
                placeholder="替换为..."
                className="flex-1 bg-subtle border border-line rounded px-2.5 py-1 text-xs text-foreground placeholder:text-gray-500 focus:outline-none focus:border-accent font-mono"
              />
              <button
                type="button"
                onClick={handleReplaceCurrent}
                disabled={searchMatches.length === 0}
                className="px-2 py-0.5 rounded bg-surface hover:bg-hover border border-line text-[11px] text-gray-200 disabled:opacity-30"
                title="替换当前匹配项"
              >
                替换
              </button>
              <button
                type="button"
                onClick={handleReplaceAll}
                disabled={searchMatches.length === 0}
                className="px-2 py-0.5 rounded bg-accent/20 hover:bg-accent/30 border border-accent/40 text-[11px] text-accent disabled:opacity-30"
                title="替换全部匹配项"
              >
                全部
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden relative min-h-0">
        {!isEditorMounted && (
          <textarea
            value={docText}
            onChange={(e) => onChange?.(e.target.value)}
            readOnly={readOnly}
            placeholder={placeholder}
            spellCheck={false}
            className="flex-1 bg-surface p-2.5 text-xs font-mono text-text-main focus:outline-none resize-none leading-[19px] select-text"
          />
        )}
        <div
          ref={editorContainerRef}
          className={`flex-1 min-w-0 h-full overflow-hidden select-text ${
            isEditorMounted ? '' : 'hidden'
          }`}
        />
      </div>
    </div>
  );
};
