<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { EditorState, Compartment, Prec } from '@codemirror/state'
import {
  EditorView,
  keymap,
  highlightActiveLine,
  drawSelection,
  dropCursor,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import {
  syntaxHighlighting,
  HighlightStyle,
  bracketMatching,
  indentOnInput,
} from '@codemirror/language'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { autocompletion, completionKeymap, type CompletionContext } from '@codemirror/autocomplete'
import { tags } from '@lezer/highlight'
import { livePreview } from '../editor/preview'
import { ReadingPositions, selectionAt, trackReadingPosition } from '../editor/positions'
import type { DocumentSnapshot } from '../../../shared/types'
import { headingAnchors, type HeadingAnchor } from '../../../shared/anchors'
import Icon from './Icon.vue'
import 'katex/dist/katex.min.css'
const props = defineProps<{
  document: DocumentSnapshot
  files?: string[]
  positions: ReadingPositions
  blocked?: boolean
  actionsDisabled?: boolean
  handoff?: Promise<void>
}>()
const emit = defineEmits<{
  saved: [doc: DocumentSnapshot]
  change: [path: string, dirty: boolean]
  link: [path: string, href: string, newWindow: boolean]
  relocate: [path: string]
}>()
const host = ref<HTMLElement>()
const error = ref('')
const status = ref(props.document.recovered ? '已恢复草稿，请检查后保存' : '')
const position = props.positions.get(props.document.path)
const preview = ref(position?.preview ?? true)
let positionTracker: ReturnType<typeof trackReadingPosition> | undefined
let indexedDocument: EditorState['doc'] | undefined
let headings: HeadingAnchor[] = []
const dirty = ref(props.document.dirty)
const initialHandoff = props.handoff
const handoffPending = ref(!!initialHandoff)
const interactionBlocked = computed(() => !!props.blocked || handoffPending.value)
const source = new Compartment()
const access = new Compartment()
let view: EditorView
let pending = initialHandoff ?? Promise.resolve()
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0
let destroyed = false
let uploading = 0
let applying = false
let revision = props.document.revision
if (initialHandoff)
  void initialHandoff.then(
    () => {
      handoffPending.value = false
      if (!destroyed) timer = setTimeout(() => void save(), 1000)
    },
    (e) => {
      handoffPending.value = false
      if (!destroyed) error.value = '位置已更新，但编辑暂未保存：' + (e as Error).message
    },
  )
const text = () => view?.state.doc.toString() ?? props.document.text
function jumpToAnchor(anchor: string) {
  if (!view) return false
  let from = 0
  if (anchor) {
    if (indexedDocument !== view.state.doc) {
      indexedDocument = view.state.doc
      headings = headingAnchors(text())
    }
    const heading = headings.find((h) => h.slug === anchor.normalize('NFC').toLowerCase())
    if (!heading) return false
    from = heading.from
  }
  positionTracker?.stopRestoring()
  const container = host.value!.closest<HTMLElement>('.primary-document, .related-pane')!
  view.dispatch({
    selection: { anchor: from },
    effects: anchor ? EditorView.scrollIntoView(from, { y: 'start' }) : [],
  })
  view.focus()
  if (!anchor) container.scrollTop = 0
  positionTracker?.jumpTo(from, !anchor)
  return true
}
function stage() {
  generation++
  dirty.value = true
  emit('change', props.document.path, true)
  const value = text()
  pending = pending
    .catch(() => {})
    .then(() => window.slipsmd.stageDocument(props.document.path, value, revision))
    .catch((e) => {
      error.value = e.message
      throw e
    })
  // Observe the rejection here while save() still receives it through pending.
  void pending.catch(() => {})
  clearTimeout(timer)
  timer = setTimeout(() => {
    void save()
  }, 1000)
}
async function save(): Promise<boolean> {
  clearTimeout(timer)
  if (!dirty.value || props.document.readOnly) return true
  const version = generation
  if (initialHandoff)
    pending = pending.catch(() =>
      window.slipsmd.stageDocument(props.document.path, text(), revision),
    )
  const operation = pending.then(async () => {
    const result = await window.slipsmd.saveDocument(props.document.path)
    revision = result.revision
    if (generation === version) {
      dirty.value = false
      emit('change', props.document.path, false)
    }
    error.value = ''
    status.value = '已保存'
    emit('saved', result)
  })
  pending = operation
  try {
    await operation
    return true
  } catch (e) {
    error.value = (e as Error).message
    return false
  }
}
async function reload() {
  if (!confirm('放弃当前编辑并载入磁盘版本？恢复草稿也会被清除。')) return
  try {
    const doc = await window.slipsmd.reloadDocument(props.document.path)
    pending = Promise.resolve()
    apply(doc)
    error.value = ''
    status.value = '已载入磁盘版本'
    emit('saved', doc)
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function copy() {
  try {
    await pending
    const path = await window.slipsmd.saveCopy(props.document.path)
    if (path) status.value = '副本已保存：' + path
  } catch (e) {
    error.value = (e as Error).message
  }
}
function apply(doc: DocumentSnapshot) {
  revision = doc.revision
  if (!view) return
  if (doc.text === text()) {
    dirty.value = doc.dirty
    emit('change', doc.path, doc.dirty)
    return
  }
  applying = true
  const selection = Math.min(view.state.selection.main.head, doc.text.length)
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: doc.text },
    selection: { anchor: selection },
  })
  applying = false
  dirty.value = doc.dirty
  emit('change', doc.path, doc.dirty)
}
function wrap(before: string, after = before) {
  if (props.document.readOnly || interactionBlocked.value) return false
  const range = view.state.selection.main
  const selected = view.state.sliceDoc(range.from, range.to)
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: before + selected + after },
    selection: {
      anchor: range.from + before.length,
      head: range.from + before.length + selected.length,
    },
  })
  return true
}
function completeLink(context: CompletionContext) {
  const match = context.matchBefore(/\[[^\]\n]*/)
  if (!match || match.from === match.to) return null
  const query = match.text.slice(1).toLowerCase()
  const options = (props.files ?? [])
    .filter((file) => file !== props.document.path && file.toLowerCase().includes(query))
    .slice(0, 50)
    .map((file) => {
      const label = file
        .split(/[\\/]/)
        .pop()!
        .replace(/\.(md|markdown)$/i, '')
      const source = props.document.path.replace(/\\/g, '/').split('/').slice(0, -1)
      const target = file.replace(/\\/g, '/').split('/')
      let common = 0
      while (common < source.length && common < target.length && source[common] === target[common])
        common++
      const relative = [...source.slice(common).map(() => '..'), ...target.slice(common)]
        .map((part) => encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29'))
        .join('/')
      const insert = '[' + label.replace(/[\[\]]/g, '') + '](' + relative + ')'
      return {
        label,
        detail: '链接到笔记',
        type: 'text',
        apply: (editor: EditorView, _completion: unknown, from: number, to: number) =>
          editor.dispatch({
            changes: { from, to, insert },
            selection: { anchor: from + insert.length },
          }),
      }
    })
  return { from: match.from, to: context.pos, options, filter: false }
}
function toggleSource() {
  preview.value = !preview.value
  view.dispatch({
    effects: source.reconfigure(preview.value ? livePreview(props.document.path) : []),
  })
  view.focus()
}
async function pasteImage(event: ClipboardEvent) {
  const item = [...(event.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))
  if (!item || props.document.readOnly || interactionBlocked.value) return
  event.preventDefault()
  const file = item.getAsFile()
  if (!file) return
  const operation = crypto.randomUUID()
  const placeholder = `![正在处理图片](slipsmd-pending:${operation})`
  uploading++
  status.value = '正在处理图片…'
  let lease: string | undefined
  let inserted = false
  let committed = false
  try {
    lease = await window.slipsmd.beginImage(props.document.path)
    if (destroyed) return
    view.dispatch(view.state.replaceSelection(placeholder))
    inserted = true
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = reject
      r.readAsDataURL(file)
    })
    const url = await window.slipsmd.uploadImage(lease, dataUrl)
    if (destroyed) return
    const index = text().indexOf(placeholder)
    if (index >= 0) {
      view.dispatch({
        changes: { from: index, to: index + placeholder.length, insert: `![图片](${url})` },
      })
      await pending
      committed = true
    }
    status.value = '图片已插入'
  } catch (e) {
    if (!destroyed && inserted) {
      const index = text().indexOf(placeholder)
      if (index >= 0)
        view.dispatch({
          changes: {
            from: index,
            to: index + placeholder.length,
            insert: '![图片上传失败，请重试粘贴]()',
          },
        })
      error.value = (e as Error).message
    }
    if (!destroyed && !inserted) error.value = (e as Error).message
  } finally {
    if (lease) {
      try {
        await pending
      } catch {
        /* Keep the local text/error and the pending image on staging failure. */
      }
      try {
        await window.slipsmd.endImage(lease, committed)
      } catch (e) {
        if (!destroyed) error.value = (e as Error).message
      }
    }
    uploading--
  }
}
onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    state: EditorState.create({
      doc: props.document.text,
      selection: selectionAt(position, props.document.text.length),
      extensions: [
        history(),
        drawSelection(),
        dropCursor(),
        highlightActiveLine(),
        bracketMatching(),
        indentOnInput(),
        highlightSelectionMatches(),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        syntaxHighlighting(
          HighlightStyle.define([
            { tag: tags.heading, color: 'var(--text)', fontWeight: '600' },
            { tag: tags.strong, fontWeight: '700' },
            { tag: tags.emphasis, fontStyle: 'italic' },
            { tag: [tags.url, tags.link], color: 'var(--accent)' },
            { tag: tags.comment, color: 'var(--muted)' },
            { tag: [tags.keyword, tags.operator], color: 'var(--syntax-keyword)' },
            { tag: tags.string, color: 'var(--syntax-string)' },
            { tag: tags.number, color: 'var(--syntax-number)' },
            { tag: tags.meta, color: 'var(--muted)' },
          ]),
        ),
        autocompletion({ override: [completeLink], interactionDelay: 0 }),
        Prec.highest(keymap.of(completionKeymap)),
        EditorView.lineWrapping,
        access.of([
          EditorState.readOnly.of(props.document.readOnly || interactionBlocked.value),
          EditorView.editable.of(!props.document.readOnly && !interactionBlocked.value),
        ]),
        EditorView.contentAttributes.of({ 'aria-label': 'Markdown 编辑器', spellcheck: 'false' }),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              void save()
              return true
            },
          },
          { key: 'Mod-b', run: () => wrap('**') },
          { key: 'Mod-i', run: () => wrap('*') },
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          indentWithTab,
        ]),
        source.of(preview.value ? livePreview(props.document.path) : []),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !applying) stage()
        }),
        EditorView.domEventHandlers({
          paste: (event) => {
            const image = [...(event.clipboardData?.items ?? [])].some((i) =>
              i.type.startsWith('image/'),
            )
            if (image) {
              void pasteImage(event)
              return true
            }
            return false
          },
          mousedown: (event) => {
            const el = (event.target as HTMLElement).closest<HTMLElement>('[data-href],a[href]')
            if (!el) return false
            const href = el.dataset.href || el.getAttribute('href')
            if (!href) return false
            event.preventDefault()
            emit('link', props.document.path, href, event.ctrlKey || event.metaKey)
            return true
          },
        }),
      ],
    }),
  })
  const container = host.value!.closest<HTMLElement>('.primary-document, .related-pane')!
  positionTracker = trackReadingPosition(
    view,
    container,
    props.positions,
    props.document.path,
    () => preview.value,
    position,
  )
})
watch(
  () => props.document,
  (doc) => {
    if (!dirty.value) apply(doc)
  },
)
watch(
  () => props.document.readOnly || interactionBlocked.value,
  (readOnly) => {
    view?.dispatch({
      effects: access.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    })
  },
)
onBeforeUnmount(() => {
  destroyed = true
  clearTimeout(timer)
  positionTracker?.remember()
  view?.destroy()
})
defineExpose({
  save,
  apply,
  get dirty() {
    return dirty.value
  },
  get uploading() {
    return uploading
  },
  focus: () => view?.focus(),
  getText: text,
  rememberPosition: () => positionTracker?.remember(),
  jumpToAnchor,
})
</script>
<template>
  <section class="editor-pane">
    <div class="document-tools">
      <span class="document-name">{{ document.path.split(/[\\/]/).pop() }}</span><span
        v-if="document.readOnly"
        class="muted"
        >另一个窗口正在编辑 · 只读</span
      ><span v-else class="save-status" aria-live="polite">{{ dirty ? '未保存' : status }}</span>
      <div class="document-actions">
        <button
          class="icon-button"
          aria-label="重命名或移动笔记"
          :title="document.readOnly ? '请回原编辑窗口重命名或移动' : '重命名或移动笔记'"
          :disabled="document.readOnly || interactionBlocked || actionsDisabled"
          @click="emit('relocate', document.path)"
        >
          <Icon name="rename" :size="16" /></button
        ><button
          class="icon-button"
          :title="preview ? '切换源码模式' : '切换实时预览'"
          :aria-label="preview ? '切换源码模式' : '切换实时预览'"
          @click="toggleSource"
        >
          <Icon :name="preview ? 'code' : 'eye'" />
        </button>
      </div>
    </div>
    <div v-if="error" class="error-banner" role="alert">
      <span>{{ error }}</span><button @click="copy">另存副本</button
      ><button @click="reload">载入磁盘版本</button>
    </div>
    <div ref="host" class="live-editor" :class="{ 'source-mode': !preview }" />
  </section>
</template>
