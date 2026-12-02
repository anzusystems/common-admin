import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import type { ListEditorKey } from '@/domains/listEditor/types/listEditorTypes'

export interface KeyboardNavViewItem {
  key: ListEditorKey
  expanded?: boolean
  canExpand?: boolean
  canIndent?: boolean
  canOutdent?: boolean
}

export type KeyboardNavVariant = 'flat' | 'sortable' | 'nested'

export interface KeyboardNavOptions {
  viewItems: ComputedRef<KeyboardNavViewItem[]>
  variant: KeyboardNavVariant
  isReorderMode: Ref<boolean> | ComputedRef<boolean>
  disabled?: Ref<boolean> | ComputedRef<boolean>

  isEditing: (key: ListEditorKey) => boolean

  onToggleEdit?: (key: ListEditorKey) => void
  onCancelEdit?: (key: ListEditorKey) => void

  onMoveUp?: (key: ListEditorKey) => void
  onMoveDown?: (key: ListEditorKey) => void
  onMoveTop?: (key: ListEditorKey) => void
  onMoveBottom?: (key: ListEditorKey) => void

  onIndent?: (key: ListEditorKey) => void
  onOutdent?: (key: ListEditorKey) => void
  onToggleChildren?: (key: ListEditorKey, expand: boolean) => void

  /** A row was picked up with Enter/Space in reorder mode. */
  onGrab?: (key: ListEditorKey) => void
  /** Escape dropped the grab: put the row back where `onGrab` found it. */
  onGrabCancel?: (key: ListEditorKey) => void

  onCancelReorder?: () => void
}

export interface KeyboardNavApi {
  focusedKey: Ref<ListEditorKey | null>
  grabbedKey: Ref<ListEditorKey | null>
  /** 0-based index of the grabbed row in the current ordering, or -1 if no grab. */
  grabbedIndex: ComputedRef<number>
  /** Total count of rows currently in the editor. */
  totalCount: ComputedRef<number>
  isFocused: (key: ListEditorKey) => boolean
  isGrabbed: (key: ListEditorKey) => boolean
  rowTabindex: (key: ListEditorKey) => number
  setFocus: (key: ListEditorKey | null) => void
  releaseGrab: () => void
  handleKeydown: (key: ListEditorKey, e: KeyboardEvent) => void
}

// Roving tabindex + keyboard navigation for list-editor rows. Single tabstop
// per editor; arrow keys move an internal pointer; reorder mode adds a "grab"
// state where Enter/Space picks up the focused row and arrows move it.
export function useKeyboardNav(options: KeyboardNavOptions): KeyboardNavApi {
  const focusedKey = ref<ListEditorKey | null>(null)
  const grabbedKey = ref<ListEditorKey | null>(null)

  const orderedKeys = computed<ListEditorKey[]>(() => options.viewItems.value.map((v) => v.key))

  const isFocused = (key: ListEditorKey): boolean => focusedKey.value === key
  const isGrabbed = (key: ListEditorKey): boolean => grabbedKey.value === key

  const grabbedIndex = computed<number>(() => {
    if (grabbedKey.value === null) return -1
    return orderedKeys.value.indexOf(grabbedKey.value)
  })

  const totalCount = computed<number>(() => orderedKeys.value.length)

  function rowTabindex(key: ListEditorKey): number {
    const ordered = orderedKeys.value
    if (ordered.length === 0) return -1
    if (focusedKey.value === null) return ordered[0] === key ? 0 : -1
    return focusedKey.value === key ? 0 : -1
  }

  function focusRowElement(key: ListEditorKey | null) {
    if (key === null || typeof document === 'undefined') return
    void Promise.resolve().then(() => {
      const el = document.querySelector<HTMLElement>(`[data-id="${CSS.escape(String(key))}"]`)
      el?.focus()
    })
  }

  function setFocus(key: ListEditorKey | null) {
    focusedKey.value = key
    focusRowElement(key)
  }

  // A move can re-create the grabbed row's element (indent/outdent puts it under another parent),
  // which drops focus to <body> and every further key with it.
  function refocusIfLost(key: ListEditorKey) {
    if (typeof document === 'undefined') return
    void Promise.resolve().then(() => {
      const active = document.activeElement
      if (!active || active === document.body) setFocus(key)
    })
  }

  // When the focused row is removed (e.g. via delete), fall to the row that
  // took its slot, or to the new last row if it was at the end. Without this,
  // focus vanishes to <body> after a delete and the user has to Tab back in.
  // We snapshot the previous ordering so we can look up where the focused key
  // *was* — by the time the watcher fires, the key is already gone from `now`.
  // eslint-disable-next-line vue/no-ref-object-reactivity-loss
  let prevOrderedKeys: ListEditorKey[] = [...orderedKeys.value]
  watch(orderedKeys, (now) => {
    if (focusedKey.value === null) {
      prevOrderedKeys = [...now]
      return
    }
    if (now.includes(focusedKey.value)) {
      prevOrderedKeys = [...now]
      return
    }
    if (now.length === 0) {
      focusedKey.value = null
      prevOrderedKeys = []
      return
    }
    const oldIndex = prevOrderedKeys.indexOf(focusedKey.value)
    const fallbackIndex = Math.min(Math.max(oldIndex, 0), now.length - 1)
    setFocus(now[fallbackIndex]!)
    prevOrderedKeys = [...now]
  })

  // Releasing a grab when the grabbed row is no longer in the list — keeps the
  // grab state consistent if the row gets removed externally.
  watch(orderedKeys, (now) => {
    if (grabbedKey.value !== null && !now.includes(grabbedKey.value)) {
      grabbedKey.value = null
    }
  })

  watch(options.isReorderMode, (inReorder) => {
    if (!inReorder) grabbedKey.value = null
  })

  function releaseGrab() {
    grabbedKey.value = null
  }

  function isFormField(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null
    return !!el?.matches?.('input, textarea, select, [contenteditable], [contenteditable="true"]')
  }

  // A row's own buttons and links (move up/down, edit, delete, menus) activate on Enter/Space themselves.
  function isOwnControl(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null
    return !!el?.matches?.(
      'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="checkbox"], [role="switch"], [role="tab"], [role="option"]'
    )
  }

  function handleKeydown(key: ListEditorKey, e: KeyboardEvent) {
    // A nested row's keydown bubbles into its ancestor rows; every key handled below calls
    // `preventDefault`, so an ancestor does not act on it a second time for its own row.
    if (e.defaultPrevented) return
    if (options.disabled?.value) return

    const ordered = orderedKeys.value
    const i = ordered.indexOf(key)
    if (i < 0) return

    // `ordered` is these view items' keys, so `i` indexes them too.
    const focusedItem = options.viewItems.value[i]!
    const inReorder = options.isReorderMode.value
    const isGrabbedNow = grabbedKey.value === key
    const grabbedSomewhere = grabbedKey.value !== null

    // Form fields keep native key behavior (cursor, newlines, selection) for
    // every key except Escape. Esc still closes the edit panel even mid-typing.
    const onFormField = isFormField(e.target)

    switch (e.key) {
      case 'ArrowUp':
        if (onFormField) return
        e.preventDefault()
        if (inReorder && isGrabbedNow) {
          options.onMoveUp?.(key)
          refocusIfLost(key)
        } else if (i > 0) {
          setFocus(ordered[i - 1]!)
        }
        return

      case 'ArrowDown':
        if (onFormField) return
        e.preventDefault()
        if (inReorder && isGrabbedNow) {
          options.onMoveDown?.(key)
          refocusIfLost(key)
        } else if (i < ordered.length - 1) {
          setFocus(ordered[i + 1]!)
        }
        return

      case 'Home':
        if (onFormField) return
        e.preventDefault()
        if (inReorder && isGrabbedNow) {
          options.onMoveTop?.(key)
          refocusIfLost(key)
        } else if (ordered.length > 0) {
          setFocus(ordered[0]!)
        }
        return

      case 'End':
        if (onFormField) return
        e.preventDefault()
        if (inReorder && isGrabbedNow) {
          options.onMoveBottom?.(key)
          refocusIfLost(key)
        } else if (ordered.length > 0) {
          setFocus(ordered[ordered.length - 1]!)
        }
        return

      case 'ArrowLeft':
        if (options.variant !== 'nested' || onFormField) return
        e.preventDefault()
        if (inReorder && isGrabbedNow && focusedItem.canOutdent) {
          options.onOutdent?.(key)
          refocusIfLost(key)
        } else if (focusedItem.expanded) {
          options.onToggleChildren?.(key, false)
        }
        return

      case 'ArrowRight':
        if (options.variant !== 'nested' || onFormField) return
        e.preventDefault()
        if (inReorder && isGrabbedNow && focusedItem.canIndent) {
          options.onIndent?.(key)
          refocusIfLost(key)
        } else if (focusedItem.canExpand && !focusedItem.expanded) {
          options.onToggleChildren?.(key, true)
        }
        return

      case 'Enter':
      case ' ': // Space
        if (onFormField || isOwnControl(e.target)) return
        e.preventDefault()
        if (inReorder) {
          if (isGrabbedNow) {
            grabbedKey.value = null
          } else {
            grabbedKey.value = key
            options.onGrab?.(key)
          }
        } else {
          options.onToggleEdit?.(key)
        }
        return

      // A handled Escape stops here: a Vuetify dialog around the editor closes on any Escape that reaches `window`.
      case 'Escape':
        if (grabbedSomewhere) {
          e.preventDefault()
          e.stopPropagation()
          const grabbed = grabbedKey.value!
          grabbedKey.value = null
          options.onGrabCancel?.(grabbed)
          refocusIfLost(grabbed)
          return
        }
        if (inReorder) {
          e.preventDefault()
          e.stopPropagation()
          options.onCancelReorder?.()
          return
        }
        if (options.isEditing(key)) {
          e.preventDefault()
          e.stopPropagation()
          options.onCancelEdit?.(key)
          return
        }
        return

      default:
        return
    }
  }

  return {
    focusedKey,
    grabbedKey,
    grabbedIndex,
    totalCount,
    isFocused,
    isGrabbed,
    rowTabindex,
    setFocus,
    releaseGrab,
    handleKeydown,
  }
}
