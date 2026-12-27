// Standalone editor entry point. Keep executable page content, site APIs and
// remote language servers out of both the editor and its workers.
import { editor, KeyMod, KeyCode } from 'monaco-editor/editor'
import 'monaco-editor/features/bracketMatching/register'
import 'monaco-editor/features/clipboard/register'
import 'monaco-editor/features/codicon/register'
import 'monaco-editor/features/colorPicker/register'
import 'monaco-editor/features/comment/register'
import 'monaco-editor/features/contextmenu/register'
import 'monaco-editor/features/hover/register'
import 'monaco-editor/features/indentation/register'
import 'monaco-editor/features/linesOperations/register'
import 'monaco-editor/features/snippet/register'
// In Monaco 0.58 the public suggest feature registers inline completions.
// Register the popup before create(), ahead of the lazy CSS worker.
import 'monaco-editor/editor/contrib/suggest/browser/suggestController'
import 'monaco-editor/features/tokenization/register'
import 'monaco-editor/features/wordOperations/register'
import 'monaco-editor/languages/definitions/css/register'
import 'monaco-editor/languages/definitions/javascript/register'
import 'monaco-editor/languages/features/css/register'

globalThis.MonacoEnvironment = {
  getWorker: (_, language) =>
    new Worker(language === 'css' ? './css.worker.js' : './editor.worker.js', { type: 'module' }),
}

// The host owns navigation. In particular a link in a CSS completion or
// comment should never replace the local interface.
editor.registerLinkOpener({ open: () => true })
editor.defineTheme('boost-light', {
  base: 'vs',
  inherit: true,
  rules: [{ token: 'tag.css', foreground: 'f53714' }],
  colors: {
    'editor.background': '#fcfcfc',
    'scrollbarSlider.background': '#00000028',
    'editor.foreground': '#1e1e1e',
    'editorLineNumber.foreground': '#6f6f6f',
    'editorLineNumber.activeForeground': '#3438b2',
    'editorSuggestWidget.foreground': '#1e1e1e',
    'editorSuggestWidget.highlightForeground': '#0066bf',
    'editorSuggestWidget.focusHighlightForeground': '#ffffff',
    'widget.shadow': '#00000000',
    'editor.lineHighlightBorder': '#eeeeee',
    'editorSuggestWidget.selectedBackground': '#0060c0',
    'editorSuggestWidget.background': '#f3f3f3',
    'editorSuggestWidget.border': '#cccccc',
  },
})
editor.defineTheme('boost-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [],
  colors: { 'editor.background': '#202124' },
})

type Options = {
  js: boolean
  dark: boolean
  value: string
  change: (text: string) => void
  save: () => void
}

type DocumentState = {
  model: editor.ITextModel
  view: editor.ICodeEditorViewState | null
}

export function start(node: HTMLElement, initial: Options) {
  const buffers = new Map<boolean, DocumentState>()
  const theme = (dark: boolean) => (dark ? 'boost-dark' : 'boost-light')
  const code = editor.create(node, {
    model: null,
    automaticLayout: true,
    // A docked editor can sit anywhere in its much wider browser window.
    allowOverflow: !!node.closest('.boost-utility'),
    theme: theme(initial.dark),
    // Use the native textarea input also for assistive technology and IMEs.
    editContext: false,
    fontFamily: 'Menlo, Monaco, Consolas, monospace',
    fontSize: 14,
    lineHeight: 21,
    padding: { top: 12, bottom: 12 },
    letterSpacing: 0,
    tabSize: 2,
    detectIndentation: false,
    insertSpaces: true,
    minimap: { enabled: false },
    stickyScroll: { enabled: false },
    folding: false,
    lineDecorationsWidth: 26,
    links: false,
    colorDecoratorsActivatedOn: 'clickAndHover',
    suggestLineHeight: 21,
    suggestFontSize: 14,
    quickSuggestions: { other: true, comments: false, strings: false },
    wordBasedSuggestions: 'off',
    scrollBeyondLastLine: false,
    renderLineHighlight: 'line',
    bracketPairColorization: { enabled: false },
    overviewRulerBorder: false,
    scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
  })
  let current = initial
  let changing = false
  let active: DocumentState | undefined
  function update(options: Options) {
    if (options.dark !== current.dark) editor.setTheme(theme(options.dark))
    current = options
    const { js, value } = options
    let doc = buffers.get(js)
    if (!doc) {
      const model = editor.createModel(value, js ? 'javascript' : 'css')
      model.updateOptions({
        tabSize: 2,
        insertSpaces: true,
        bracketColorizationOptions: { enabled: false, independentColorPoolPerBracketType: false },
      })
      doc = { model, view: null }
      buffers.set(js, doc)
    }
    const switchDocument = doc !== active
    if (switchDocument) {
      if (active) active.view = code.saveViewState()
      active = doc
      code.updateOptions({ ariaLabel: js ? 'Boost JavaScript' : 'Boost CSS' })
      code.setModel(doc.model)
      if (doc.view) code.restoreViewState(doc.view)
    }
    // Acknowledgements for live CSS must not reset selection or undo.
    if (value !== doc.model.getValue()) {
      changing = true
      try {
        doc.model.setValue(value)
      } finally {
        changing = false
      }
    }
    if (switchDocument) code.focus()
  }
  // A cold CSS worker can finish its ':' request after the value word
  // has already been typed. Monaco can then discard the stale list
  // without requesting completions for the current column. Ask again
  // once at the end of the word if no suggestions have appeared.
  let pending: ReturnType<typeof setTimeout> | undefined
  function cancelCompletion() {
    clearTimeout(pending)
    pending = undefined
  }
  function completeValue(event: editor.IModelContentChangedEvent) {
    cancelCompletion()
    if (changing || current.js || code.inComposition || event.isUndoing || event.isRedoing) return
    const model = code.getModel()
    const [change] = event.changes
    if (!model || event.changes.length !== 1 || change.rangeLength || !/^[a-z-]$/i.test(change.text))
      return
    const lineNumber = change.range.startLineNumber
    const column = change.range.startColumn + 1
    pending = setTimeout(() => {
      pending = undefined
      const position = code.getPosition()
      if (
        code.getModel() !== model ||
        model.getVersionId() !== event.versionId ||
        !code.hasTextFocus() ||
        code.inComposition ||
        code.getSelections()?.length !== 1 ||
        !code.getSelection()?.isEmpty() ||
        position?.lineNumber !== lineNumber ||
        position.column !== column ||
        node.querySelector('.suggest-widget.visible')
      )
        return
      const line = model.getLineContent(lineNumber)
      if (/^[\w-]/.test(line.slice(column - 1))) return
      if (/(?:^|[;{])\s*[\w-]+\s*:\s*[a-z-][\w-]*$/i.test(line.slice(0, column - 1)))
        code.trigger('keyboard', 'editor.action.triggerSuggest', { auto: true })
    }, 140)
  }
  code.onDidChangeModelContent(completeValue)
  code.onDidChangeModel(cancelCompletion)
  code.onDidBlurEditorText(cancelCompletion)
  code.onDidCompositionStart(cancelCompletion)
  code.onMouseDown(cancelCompletion)
  // A focused color picker routes Escape outside Monaco's text input.
  // Never let the same key dismiss its owning Boost window.
  function dismissWidget(event: KeyboardEvent) {
    cancelCompletion()
    if (event.key !== 'Escape' || event.isComposing) return
    const action = node.querySelector('.suggest-widget.visible')
      ? 'hideSuggestWidget'
      : node.querySelector('.monaco-hover')
        ? 'editor.action.hideHover'
        : undefined
    if (!action) return
    event.preventDefault()
    event.stopPropagation()
    code.trigger('keyboard', action, null)
    code.focus()
  }
  node.addEventListener('keydown', dismissWidget, true)
  code.addCommand(KeyMod.CtrlCmd | KeyCode.KeyS, () => current.save())
  code.onDidChangeModelContent(() => {
    if (changing || !active) return
    if (active.model.getValueLength() > 2_000_000) {
      update(current)
      return
    }
    current.change(active.model.getValue())
  })
  update(initial)
  return {
    update,
    dispose() {
      cancelCompletion()
      node.removeEventListener('keydown', dismissWidget, true)
      code.dispose()
      for (const { model } of buffers.values()) model.dispose()
    },
  }
}
