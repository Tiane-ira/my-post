import { describe, it, expect } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { closeBrackets, deleteBracketPair } from '@codemirror/autocomplete';
import { copyLineDown, deleteLine, history, insertNewlineAndIndent, redo, undo } from '@codemirror/commands';
import { ResponseFormat } from '../src/common/responseFormatter';
import {
  createEditorShortcutKeymap,
  formatEditorDocument,
  getLanguageExtension,
} from '../src/renderer/src/components/JsonCodeEditor';

/**
 * Lightweight CodeMirror harness that executes real inputHandler facets
 * (xml/html autoCloseTags + closeBrackets) in exact extension order.
 */
function createEditorHarness(format: ResponseFormat, doc = '', cursor?: number, readOnly = false) {
  let state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor ?? doc.length),
    extensions: [
      history(),
      getLanguageExtension(format),
      closeBrackets(),
      EditorState.readOnly.of(readOnly),
      keymap.of(createEditorShortcutKeymap(() => format)),
    ],
  });

  const view = {
    get state() {
      return state;
    },
    composing: false,
    compositionStarted: false,
    lineWrapping: false,
    dispatch(trOrSpec: any) {
      if (Array.isArray(trOrSpec)) {
        for (const tr of trOrSpec) {
          state = tr.state;
        }
      } else if (trOrSpec && typeof trOrSpec === 'object' && 'state' in trOrSpec) {
        state = trOrSpec.state;
      } else {
        state = state.update(trOrSpec).state;
      }
    },
    moveVertically(range: any, forward: boolean) {
      const line = state.doc.lineAt(range.head);
      const col = range.head - line.from;
      const targetNum = forward ? Math.min(state.doc.lines, line.number + 1) : Math.max(1, line.number - 1);
      const targetLine = state.doc.line(targetNum);
      return EditorSelection.cursor(Math.min(targetLine.from + col, targetLine.to));
    },
  } as unknown as EditorView;

  const typeChar = (ch: string) => {
    const sel = state.selection.main;
    const from = sel.from;
    const to = sel.to;
    const handlers = state.facet(EditorView.inputHandler);
    for (const handler of handlers) {
      const handled = handler(view, from, to, ch, () =>
        state.update({
          changes: { from, to, insert: ch },
          selection: EditorSelection.cursor(from + ch.length),
          userEvent: 'input.type',
        })
      );
      if (handled) return;
    }
    view.dispatch({
      changes: { from, to, insert: ch },
      selection: EditorSelection.cursor(from + ch.length),
      userEvent: 'input.type',
    });
  };

  const typeText = (text: string) => {
    for (const ch of text) {
      typeChar(ch);
    }
  };

  return {
    view,
    typeChar,
    typeText,
    doc: () => state.doc.toString(),
    cursor: () => state.selection.main.head,
    setSelection: (anchor: number, head = anchor) => {
      view.dispatch({ selection: EditorSelection.range(anchor, head) });
    },
    backspacePair: () => deleteBracketPair(view),
    enter: () => insertNewlineAndIndent(view),
    duplicateLine: () => copyLineDown(view),
    removeLine: () => deleteLine(view),
    format: () => formatEditorDocument(view, format),
    undo: () => undo(view),
    redo: () => redo(view),
  };
}

describe('JsonCodeEditor editing convenience & shortcuts', () => {
  describe('JSON auto-closing', () => {
    it('auto-closes quotes, braces, and brackets and skips closing quotes', () => {
      const ed = createEditorHarness('json');
      ed.typeChar('{');
      expect(ed.doc()).toBe('{}');
      expect(ed.cursor()).toBe(1);

      ed.typeChar('"');
      expect(ed.doc()).toBe('{""}');
      expect(ed.cursor()).toBe(2);

      ed.typeText('key');
      ed.typeChar('"');
      expect(ed.doc()).toBe('{"key"}');
      expect(ed.cursor()).toBe(6);

      ed.typeText(': ');
      ed.typeChar('"');
      expect(ed.doc()).toBe('{"key": ""}');
      ed.typeText('val');
      ed.typeChar('"');
      expect(ed.doc()).toBe('{"key": "val"}');
    });

    it('auto-closes braces and brackets before a trailing comma in JSON', () => {
      const ed = createEditorHarness('json', '{"a": , "b": 1}', 6);
      ed.typeChar('{');
      expect(ed.doc()).toBe('{"a": {}, "b": 1}');
      expect(ed.cursor()).toBe(7);

      const edArr = createEditorHarness('json', '{"a": , "b": 1}', 6);
      edArr.typeChar('[');
      expect(edArr.doc()).toBe('{"a": [], "b": 1}');
      expect(edArr.cursor()).toBe(7);
    });

    it('deletes empty quote pair on Backspace', () => {
      const ed = createEditorHarness('json');
      ed.typeChar('"');
      expect(ed.doc()).toBe('""');
      expect(ed.backspacePair()).toBe(true);
      expect(ed.doc()).toBe('');
    });
  });

  describe('XML & HTML auto-closing <> and paired tags', () => {
    it('auto-closes <> when typing < and completes paired </tag> when typing >', () => {
      const ed = createEditorHarness('xml');
      ed.typeChar('<');
      expect(ed.doc()).toBe('<>');
      expect(ed.cursor()).toBe(1);

      ed.typeText('user');
      expect(ed.doc()).toBe('<user>');
      expect(ed.cursor()).toBe(5);

      ed.typeChar('>');
      expect(ed.doc()).toBe('<user></user>');
      expect(ed.cursor()).toBe(6);
    });

    it('supports nested tags, attribute quotes, and Enter indentation between paired tags', () => {
      const ed = createEditorHarness('xml');
      ed.typeText('<root>');
      expect(ed.doc()).toBe('<root></root>');

      ed.typeChar('<');
      expect(ed.doc()).toBe('<root><></root>');
      ed.typeText('item id=');
      ed.typeChar('"');
      expect(ed.doc()).toBe('<root><item id=""></root>');
      ed.typeText('42"');
      ed.typeChar('>');
      expect(ed.doc()).toBe('<root><item id="42"></item></root>');
      expect(ed.cursor()).toBe('<root><item id="42">'.length);

      ed.enter();
      expect(ed.doc()).toContain('<item id="42">\n');
      expect(ed.doc()).toContain('\n</item>');
    });

    it('does not insert closing tag for self-closing tags, comments, or XML declarations', () => {
      const selfClose = createEditorHarness('xml');
      selfClose.typeText('<item/>');
      expect(selfClose.doc()).toBe('<item/>');

      const decl = createEditorHarness('xml');
      decl.typeText('<?xml version="1.0"?>');
      expect(decl.doc()).toBe('<?xml version="1.0"?>');

      const comment = createEditorHarness('xml');
      comment.typeText('<!-- note -->');
      expect(comment.doc()).toBe('<!-- note -->');
    });

    it('completes closing tag name when typing </ inside an unclosed element', () => {
      const ed = createEditorHarness('xml', '<root>hello');
      ed.typeText('</');
      expect(ed.doc()).toBe('<root>hello</root>');
    });

    it('auto-closes <> and paired tags in HTML', () => {
      const ed = createEditorHarness('html');
      ed.typeText('<div>');
      expect(ed.doc()).toBe('<div></div>');
      expect(ed.cursor()).toBe(5);
    });
  });

  describe('Line & format default shortcuts (Ctrl+D, Ctrl+Y, Ctrl+Alt+L)', () => {
    it('registers Mod-d, Mod-y, Mod-Shift-z, and Mod-Alt-l bindings', () => {
      const bindings = createEditorShortcutKeymap(() => 'json');
      expect(bindings.map((b) => b.key)).toEqual(['Mod-d', 'Mod-y', 'Mod-Shift-z', 'Mod-Alt-l']);
    });

    it('duplicates the current line to the next line (Ctrl+D)', () => {
      const ed = createEditorHarness('json', '{\n  "a": 1\n}', 5);
      expect(ed.duplicateLine()).toBe(true);
      expect(ed.doc()).toBe('{\n  "a": 1\n  "a": 1\n}');
      expect(ed.undo()).toBe(true);
      expect(ed.doc()).toBe('{\n  "a": 1\n}');
      expect(ed.redo()).toBe(true);
      expect(ed.doc()).toBe('{\n  "a": 1\n  "a": 1\n}');
    });

    it('deletes the current line (Ctrl+Y)', () => {
      const ed = createEditorHarness('json', 'line1\nline2\nline3', 8);
      expect(ed.removeLine()).toBe(true);
      expect(ed.doc()).toBe('line1\nline3');
    });

    it('formats JSON and XML documents (Ctrl+Alt+L) and respects readOnly', () => {
      const jsonEd = createEditorHarness('json', '{"a":1,"b":[2,3]}');
      expect(jsonEd.format()).toBe(true);
      expect(jsonEd.doc()).toBe('{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');

      const xmlEd = createEditorHarness('xml', '<root><a>1</a><b>2</b></root>');
      expect(xmlEd.format()).toBe(true);
      expect(xmlEd.doc()).toBe('<root>\n  <a>1</a>\n  <b>2</b>\n</root>');

      const roEd = createEditorHarness('json', '{"a":1}', 0, true);
      expect(roEd.duplicateLine()).toBe(false);
      expect(roEd.removeLine()).toBe(false);
      expect(roEd.format()).toBe(false);
      expect(roEd.doc()).toBe('{"a":1}');
    });
  });
});
