import { describe, expect, it } from 'vitest'

// #88055: `commonDefaults()` makes every `VDialog` persistent, so Vuetify closes none on Esc and says nothing.
// Each dialog handles Esc or binds `persistent` itself; its own tests say what Esc does.
const sources = import.meta.glob(['/src/**/*.vue', '!/src/playground/**', '!/src/**/__tests__/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

// Dialogs Esc leaves open, by file and a part of their tag.
const KEPT_OPEN_BY_ESC: Array<{ file: string; tag: string; why: string }> = [
  {
    file: '/src/domains/collab/components/ACollabManagement.vue',
    tag: 'v-if="approveRequestsToCollab.length"',
    why: 'Join requests of other users: no cancel, its X does nothing, its countdown accepts.',
  },
  {
    file: '/src/domains/collab/components/ACollabManagement.vue',
    tag: 'v-model="approveRequestTakeModerationDialog"',
    why: 'A request to moderate: no cancel, its X does nothing, only reject answers it.',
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
