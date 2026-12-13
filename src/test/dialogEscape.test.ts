import { describe, expect, it } from 'vitest'

// The admins build Vuetify with `commonDefaults()`, which makes every `VDialog` persistent. Vuetify then closes none on
// Esc and gives no sign of it, so each dialog of the library says what Esc does: what its close or cancel button does.
// A dialog whose `persistent` is bound follows Vuetify while it is not persistent.
// What each one does on Esc is tested by its own component.
const sources = import.meta.glob(['/src/**/*.vue', '!/src/playground/**', '!/src/**/__tests__/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

// Dialogs Esc leaves open, by their file and a part of their tag, and why.
const KEPT_OPEN_BY_ESC: Array<{ file: string; tag: string; why: string }> = [
  {
    file: '/src/domains/collab/components/ACollabManagement.vue',
    tag: 'v-if="approveRequestsToCollab.length"',
    why: 'Requests of other users to join. It has no cancel: its X does nothing, and its countdown accepts them.',
  },
  {
    file: '/src/domains/collab/components/ACollabManagement.vue',
    tag: 'v-model="approveRequestTakeModerationDialog"',
    why: 'A request of another user to moderate. It has no cancel: its X does nothing, and only reject answers it.',
  },
]

const dialogTags = () =>
  Object.entries(sources).flatMap(([file, source]) =>
    // An attribute value may hold a `>`, as an arrow function does.
    [...source.matchAll(/<VDialog\b(?:[^>"]|"[^"]*")*>/g)].map((match) => ({
      file,
      line: source.slice(0, match.index).split('\n').length,
      tag: match[0].replace(/\s+/g, ' '),
    }))
  )

const keptOpen = (dialog: { file: string; tag: string }) =>
  KEPT_OPEN_BY_ESC.some((kept) => kept.file === dialog.file && dialog.tag.includes(kept.tag))

describe('a dialog of the library, persistent through the defaults of the admins', () => {
  it('says what Esc does', () => {
    const silent = dialogTags()
      .filter((dialog) => !/\s@keydown\.esc[.=]/.test(dialog.tag) && !/\s:persistent="/.test(dialog.tag))
      .filter((dialog) => !keptOpen(dialog))
      .map((dialog) => `${dialog.file}:${dialog.line}`)

    expect(silent).toEqual([])
  })

  it('is kept open by Esc only where listed, and each one listed is still there', () => {
    const tags = dialogTags()

    for (const kept of KEPT_OPEN_BY_ESC) {
      expect(tags.filter((dialog) => dialog.file === kept.file && dialog.tag.includes(kept.tag))).toHaveLength(1)
    }
  })
})
