import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { type Component, type DefineComponent, defineComponent, h, onMounted, provide, ref } from 'vue'
import AFilterWrapper from '@/domains/filters/components/AFilterWrapper.vue'
import AFilterWrapperSidebar from '@/domains/filters/components/AFilterWrapperSidebar.vue'
import AFilterBooleanSelect from '@/domains/filters/components/AFilterBooleanSelect.vue'
import AFilterDatetimePicker from '@/domains/filters/components/AFilterDatetimePicker.vue'
import AFilterString from '@/domains/filters/components/AFilterString.vue'
import AFilterValueObjectOptionsSelect from '@/domains/filters/components/AFilterValueObjectOptionsSelect.vue'
import FiltersSelected from '@/domains/filters/components/FiltersSelected.vue'
import AFilterRemoteAutocomplete from '@/domains/remoteAutocomplete/components/AFilterRemoteAutocomplete.vue'
import AFilterRemoteAutocompleteWithMinimal from '@/domains/remoteAutocomplete/components/AFilterRemoteAutocompleteWithMinimal.vue'
import ADatetimePicker from '@/domains/ui/datetime/components/ADatetimePicker.vue'
import {
  createFilter,
  createFilterStore,
  type FilterData,
  type MakeFilterOption,
  useDatatableList,
  useFilterHelpers,
} from '@/domains/filters/composables/filterFactory'
import {
  FilterConfigKey,
  FilterDataKey,
  FilterInnerConfigKey,
  FilterInnerDataKey,
} from '@/domains/filters/utils/filterInjectionKeys'
import type { ValueObjectOption } from '@/shared/types/ValueObject'
import { usePagination } from '@/domains/api/composables/pagination'
import { dateTimePretty } from '@/shared/utils/datetime'
import type { UserAdminConfig } from '@/domains/filters/bookmarks/types/UserAdminConfig'

// A filter applied from outside its field (a URL hash on F5 or a link, local storage, the filter store kept from
// the last visit, a bookmark) showed no chip for a boolean or a datetime field, which set it only when picked.
// Every field now derives its chip from its value, the default included, which shows without a close button.

const bookmarks = vi.hoisted(() => ({ items: [] as unknown[] }))
vi.mock('@/domains/filters/bookmarks/api/userAdminConfigApi', () => ({
  useUserAdminConfigApi: () => ({
    useFetchUserAdminConfigList: () => ({ execute: async () => bookmarks.items }),
  }),
}))

const SINCE = '2020-01-01T09:15:00.000000Z'
const PUBLISHED = '2023-02-08T08:17:29.000000Z'
const OTHER_DAY = '2024-05-05T10:00:00.000000Z'

const STATUS = [
  { value: 'draft', title: 'Draft' },
  { value: 'published', title: 'Published' },
]
const KIND = [
  { value: 'a', title: 'Kind A' },
  { value: 'b', title: 'Kind B' },
]

const fields = [
  { name: 'text', type: 'string', variant: 'search', default: null, titleT: 'Text' },
  { name: 'ids', type: 'string', variant: 'in', default: [] as string[], titleT: 'Ids' },
  { name: 'count', type: 'integer', default: null, titleT: 'Count' },
  { name: 'status', default: null, titleT: 'Status' },
  { name: 'kind', default: 'a', titleT: 'Kind' },
  { name: 'enabled', type: 'boolean', default: null, titleT: 'Enabled' },
  { name: 'visible', type: 'boolean', default: true, titleT: 'Visible' },
  { name: 'publishedAt', type: 'datetime', default: null, titleT: 'Published' },
  { name: 'since', type: 'datetime', default: SINCE, titleT: 'Since' },
] as const satisfies readonly MakeFilterOption[]

// The chip bar of a list at its defaults: a default other than empty is a chip without a close button.
const DEFAULT_CHIPS = { Kind: ['Kind A'], Visible: ['Yes'], Since: [dateTimePretty(SINCE)] }

let wrapper: VueWrapper | undefined
let host: HTMLElement | undefined
let subjects = 0

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  host?.remove()
  host = undefined
  bookmarks.items = []
  localStorage.clear()
  setHash('')
})

const setHash = (hash: string) =>
  window.history.replaceState(window.history.state, '', location.pathname + location.search + hash)

const nextSubject = () => `list${++subjects}`

/** A list wired as the admins wire theirs: the filter is restored in the list's `onMounted`, after the bar mounted. */
const mountList = (options: { subject?: string; prepare?: (data: FilterData) => void; bookmarks?: boolean } = {}) => {
  const subject = options.subject ?? nextSubject()
  const { filterConfig, filterData } = createFilter(fields, createFilterStore(fields), { system: 'chips', subject })
  options.prepare?.(filterData)
  const Root = defineComponent({
    setup() {
      const { pagination } = usePagination('id')
      useDatatableList(filterData, filterConfig, pagination, () => undefined)
      return () =>
        h(AFilterWrapper, options.bookmarks ? { userId: 1, client: () => ({}) as never } : {}, {
          'item.status': () => h(AFilterValueObjectOptionsSelect, { name: 'status', items: STATUS }),
          'item.kind': () => h(AFilterValueObjectOptionsSelect, { name: 'kind', items: KIND }),
        })
    },
  })
  // The bookmark bar fits as many bookmarks as its width allows: it needs a width.
  host = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'width: 1200px' }))
  wrapper = mount(Root, { attachTo: host })
  return { filterConfig, filterData, subject }
}

/** The chip bar: label to chip titles, ` ×` marking a chip that has a close button. */
const chips = () =>
  Object.fromEntries(
    wrapper!
      .findAll('.a-selected-filters')
      .map((group) => [
        group.find('.a-selected-filters__label').text().replace(/:$/, ''),
        group
          .findAll('.a-selected-filters__chip')
          .map((chip) => chip.text() + (chip.find('.mdi-close-circle').exists() ? ' ×' : '')),
      ])
  )

const closeChip = async (label: string) => {
  const group = wrapper!
    .findAll('.a-selected-filters')
    .find((g) => g.find('.a-selected-filters__label').text() === `${label}:`)
  await group!.find('.v-chip__close').trigger('click')
  await flushPromises()
}

const field = (component: Component, name: string) =>
  (wrapper!.findAllComponents(component as DefineComponent) as VueWrapper<any>[]).find((c) => c.props('name') === name)!

const HASH =
  '#text=abc&count=5&status=draft&kind=b&enabled=true&visible=false&publishedAt=' +
  PUBLISHED +
  '&since=' +
  OTHER_DAY +
  '~'

const HASH_CHIPS = {
  Text: ['abc ×'],
  Count: ['5 ×'],
  Status: ['Draft ×'],
  Kind: ['Kind B ×'],
  Enabled: ['Yes ×'],
  Visible: ['No ×'],
  Published: [dateTimePretty(PUBLISHED) + ' ×'],
  Since: [dateTimePretty(OTHER_DAY) + ' ×'],
}

describe('filter chips follow the value of every field', () => {
  it('shows the defaults other than empty, without a close button', async () => {
    mountList()
    await flushPromises()

    expect(chips()).toEqual(DEFAULT_CHIPS)
  })

  it('shows a chip for every value a URL hash restores after the bar mounted (F5, a link)', async () => {
    setHash(HASH)
    const { filterData } = mountList()
    await flushPromises()

    expect(filterData.enabled).toBe(true)
    expect(chips()).toEqual(HASH_CHIPS)
  })

  it('shows a chip per value of a text field with an array default, which the hash restores as an array', async () => {
    setHash('#ids=5,7~')
    const { filterData } = mountList()
    await flushPromises()

    expect(filterData.ids).toEqual([5, 7])
    expect(chips()).toEqual({ ...DEFAULT_CHIPS, Ids: ['5 ×', '7 ×'] })

    await closeChip('Ids')

    expect(filterData.ids).toEqual([7])
    expect(chips()).toEqual({ ...DEFAULT_CHIPS, Ids: ['7 ×'] })
  })

  it('drops the chip of a text and a number field the hash turns into a boolean, not keeping the value before', async () => {
    // The loader gives 'true' and 'false' back as booleans whatever the field, and the store kept the last visit's values.
    setHash('#text=true&count=false~')
    const { filterData } = mountList({
      prepare: (data) => {
        data.text = 'abc'
        data.count = 5
      },
    })
    await flushPromises()

    expect(filterData).toMatchObject({ text: true, count: false })
    expect(chips()).toEqual(DEFAULT_CHIPS)
  })

  it('shows a chip for a false boolean from the hash', async () => {
    setHash('#enabled=false~')
    mountList()
    await flushPromises()

    expect(chips()).toEqual({ ...DEFAULT_CHIPS, Enabled: ['No ×'] })
  })

  it('shows a chip for every value local storage restores', async () => {
    const subject = nextSubject()
    localStorage.setItem(`tableFilter_chips_${subject}`, `enabled=false&publishedAt=${PUBLISHED}&kind=b~`)
    mountList({ subject })
    await flushPromises()

    expect(chips()).toEqual({
      ...DEFAULT_CHIPS,
      Kind: ['Kind B ×'],
      Enabled: ['No ×'],
      Published: [dateTimePretty(PUBLISHED) + ' ×'],
    })
  })

  it('shows a chip for values the filter store kept from the last visit, which the hash only repeats', async () => {
    setHash(`#enabled=true&publishedAt=${PUBLISHED}&count=5~`)
    mountList({
      prepare: (data) => {
        data.enabled = true
        data.publishedAt = PUBLISHED
        data.count = 5
      },
    })
    await flushPromises()

    expect(chips()).toEqual({
      ...DEFAULT_CHIPS,
      Count: ['5 ×'],
      Enabled: ['Yes ×'],
      Published: [dateTimePretty(PUBLISHED) + ' ×'],
    })
  })

  it('resets to the chips of the defaults, also of a default the value did not leave', async () => {
    setHash('#text=abc&enabled=true&visible=false&publishedAt=' + PUBLISHED + '~')
    const { filterData } = mountList()
    await flushPromises()
    expect(chips()).toMatchObject({ Kind: ['Kind A'], Since: [dateTimePretty(SINCE)], Visible: ['No ×'] })

    await wrapper!.find('[data-cy="filter-reset"]').trigger('click')
    await flushPromises()

    expect(filterData.enabled).toBeNull()
    expect(filterData.visible).toBe(true)
    expect(chips()).toEqual(DEFAULT_CHIPS)
  })

  it('puts the field and its chip back to the default with the close of the chip', async () => {
    setHash(HASH)
    const { filterData } = mountList()
    await flushPromises()

    for (const label of ['Text', 'Count', 'Status', 'Kind', 'Enabled', 'Visible', 'Published', 'Since']) {
      await closeChip(label)
    }

    expect(filterData).toMatchObject({ text: null, count: null, status: null, kind: 'a', enabled: null })
    expect(filterData).toMatchObject({ visible: true, publishedAt: null, since: SINCE })
    expect(chips()).toEqual(DEFAULT_CHIPS)
  })

  it('follows a value picked in a field, and its clear back to the default', async () => {
    mountList()
    await flushPromises()

    field(AFilterBooleanSelect, 'enabled').findComponent({ name: 'VSelect' }).vm.$emit('update:modelValue', {
      value: 0,
      title: 'No',
    })
    field(AFilterBooleanSelect, 'visible').findComponent({ name: 'VSelect' }).vm.$emit('update:modelValue', {
      value: 0,
      title: 'No',
    })
    field(AFilterDatetimePicker, 'publishedAt').findComponent(ADatetimePicker).vm.$emit('update:modelValue', PUBLISHED)
    field(AFilterDatetimePicker, 'since').findComponent(ADatetimePicker).vm.$emit('update:modelValue', OTHER_DAY)
    await flushPromises()
    expect(chips()).toEqual({
      Kind: ['Kind A'],
      Enabled: ['No ×'],
      Visible: ['No ×'],
      Published: [dateTimePretty(PUBLISHED) + ' ×'],
      Since: [dateTimePretty(OTHER_DAY) + ' ×'],
    })

    await field(AFilterBooleanSelect, 'enabled').find('.v-field__clearable .v-icon').trigger('click')
    await field(AFilterBooleanSelect, 'visible').find('.v-field__clearable .v-icon').trigger('click')
    field(AFilterDatetimePicker, 'publishedAt').find<HTMLElement>('.a-datetime-picker__clearable-icon').element.click()
    field(AFilterDatetimePicker, 'since').find<HTMLElement>('.a-datetime-picker__clearable-icon').element.click()
    await flushPromises()

    expect(chips()).toEqual(DEFAULT_CHIPS)
  })

  it('keeps the chip of a default when the field at it is cleared', async () => {
    mountList()
    await flushPromises()

    // A boolean at a default other than empty still offers its clear.
    await field(AFilterBooleanSelect, 'visible').find('.v-field__clearable .v-icon').trigger('click')
    await flushPromises()

    expect(chips()).toEqual(DEFAULT_CHIPS)
  })

  it('follows a bookmark: its values get chips, the fields it leaves out go back to their default with theirs', async () => {
    const subject = nextSubject()
    setHash('#enabled=true&visible=false&count=5~')
    const { filterConfig, filterData } = createFilter(fields, createFilterStore(fields), { system: 'chips', subject })
    const { pagination } = usePagination('id')
    const filter = useFilterHelpers(filterData, filterConfig).serializeFilters(
      { enabled: 'false', publishedAt: PUBLISHED, status: 'published' },
      pagination,
      false
    )
    bookmarks.items = [{ id: 1, customName: 'Saved', data: { filter }, position: 1 } as unknown as UserAdminConfig]
    const list = mountList({ subject, bookmarks: true })
    await flushPromises()
    await vi.waitFor(() => expect(wrapper!.text()).toContain('Saved'))
    expect(chips()).toMatchObject({ Count: ['5 ×'], Enabled: ['Yes ×'], Visible: ['No ×'] })

    await wrapper!
      .findAll('.v-btn')
      .find((b) => b.text().includes('Saved'))!
      .trigger('click')
    await flushPromises()

    expect(list.filterData).toMatchObject({ enabled: false, visible: true, count: null, kind: 'a', since: SINCE })
    expect(chips()).toEqual({
      ...DEFAULT_CHIPS,
      Status: ['Published ×'],
      Enabled: ['No ×'],
      Published: [dateTimePretty(PUBLISHED) + ' ×'],
    })
  })
})

describe('AFilterWrapperSidebar', () => {
  const mountSidebar = () => {
    const { filterConfig, filterData } = createFilter(fields, createFilterStore(fields), {
      system: 'chips',
      subject: nextSubject(),
    })
    const Root = defineComponent({
      setup() {
        return () =>
          h(AFilterWrapperSidebar, null, () => [
            h(AFilterString, { name: 'text' }),
            h(AFilterValueObjectOptionsSelect, { name: 'kind', items: KIND }),
            h(AFilterBooleanSelect, { name: 'enabled' }),
            h(AFilterBooleanSelect, { name: 'visible' }),
            h(AFilterDatetimePicker, { name: 'since' }),
            h(FiltersSelected),
          ])
      },
    })
    wrapper = mount(Root, {
      attachTo: document.body,
      global: { provide: { [FilterConfigKey as symbol]: filterConfig, [FilterDataKey as symbol]: filterData } },
    })
    const sidebar = wrapper.findComponent(AFilterWrapperSidebar) as VueWrapper<any>
    return { filterData, reset: () => sidebar.vm.resetFilter() }
  }

  it('resets to the chips of the defaults, also of a default the value did not leave', async () => {
    const { filterData, reset } = mountSidebar()
    filterData.text = 'abc'
    filterData.enabled = true
    filterData.visible = false
    await flushPromises()
    expect(chips()).toEqual({
      Text: ['abc ×'],
      Kind: ['Kind A'],
      Enabled: ['Yes ×'],
      Visible: ['No ×'],
      Since: [dateTimePretty(SINCE)],
    })

    reset()
    await flushPromises()

    expect(chips()).toEqual(DEFAULT_CHIPS)
  })
})

describe('chips of fields whose options or labels arrive after the value', () => {
  // Options the select loads from the API after it mounted, as admin-forum's `FilterCodexSelect` does.
  let resolveCodexes: (items: ValueObjectOption<number>[]) => void = () => {}
  const AsyncCodexSelect = defineComponent({
    props: { name: { type: String, required: true } },
    setup(props) {
      const items = ref<ValueObjectOption<number>[]>([])
      onMounted(async () => {
        items.value = await new Promise((resolve) => {
          resolveCodexes = resolve
        })
      })
      return () => h(AFilterValueObjectOptionsSelect, { name: props.name, items: items.value })
    },
  })

  const lateFields = [
    { name: 'codex', default: null, titleT: 'Codex' },
    { name: 'status', default: null, titleT: 'Status' },
    { name: 'level', default: null, titleT: 'Level' },
    { name: 'flag', default: null, titleT: 'Flag' },
    { name: 'author', default: 7, titleT: 'Author' },
    { name: 'editor', default: 3, titleT: 'Editor' },
    { name: 'ids', type: 'integer', variant: 'in', default: [] as number[], titleT: 'Ids' },
  ] as const satisfies readonly MakeFilterOption[]

  // A read by ids can be held, to see what the chip bar shows while it runs.
  let held: (() => void) | undefined
  let holdNext = false
  const authorsByIds = vi.fn((ids: (string | number)[]) => {
    const items = ids.map((id) => ({ value: id, title: `Author ${id}` }))
    if (!holdNext) return Promise.resolve(items)
    holdNext = false
    return new Promise<typeof items>((resolve) => {
      held = () => resolve(items)
    })
  })
  const editorsByIds = vi.fn(async (ids: number[]) => ids.map((id) => ({ value: id, title: `Editor ${id}` })))

  const settled = async () => {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await flushPromises()
  }

  const mountLate = (prepare: (data: FilterData) => void = () => {}) => {
    const { filterConfig, filterData } = createFilter(lateFields, createFilterStore(lateFields), {
      system: 'chips',
      subject: nextSubject(),
    })
    prepare(filterData)
    const innerFields = [{ name: 'name' as const, default: '' }]
    const inner = createFilter(innerFields, createFilterStore(innerFields), { system: 'chips', subject: 'inner' })
    const Root = defineComponent({
      setup() {
        const { pagination } = usePagination('id')
        useDatatableList(filterData, filterConfig, pagination, () => undefined)
        provide(FilterInnerConfigKey, inner.filterConfig)
        provide(FilterInnerDataKey, inner.filterData)
        return () =>
          h(AFilterWrapper, null, {
            'item.codex': () => h(AsyncCodexSelect, { name: 'codex' }),
            'item.status': () =>
              h(AFilterValueObjectOptionsSelect, { name: 'status', items: [{ value: 'draft', title: 'Draft' }] }),
            'item.level': () =>
              h(AFilterValueObjectOptionsSelect, { name: 'level', items: [{ value: '2', title: 'Second' }] }),
            'item.flag': () =>
              h(AFilterValueObjectOptionsSelect, {
                name: 'flag',
                items: [
                  { value: true, title: 'Flagged' },
                  { value: false, title: 'Not flagged' },
                ],
              }),
            'item.author': () =>
              h(AFilterRemoteAutocomplete, {
                name: 'author',
                filterByField: 'name',
                fetchItems: async () => [],
                fetchItemsByIds: authorsByIds,
              }),
            'item.editor': () =>
              h(AFilterRemoteAutocompleteWithMinimal, {
                name: 'editor',
                filterByField: 'name',
                fetchItemsMinimal: async () => [],
                fetchItemsMinimalByIds: editorsByIds,
              }),
          })
      },
    })
    wrapper = mount(Root, { attachTo: document.body })
    return { filterData }
  }

  afterEach(() => {
    held = undefined
    holdNext = false
  })

  it('shows a value restored before the options arrived as it is, then by the title of its option', async () => {
    setHash('#codex=3~')
    const { filterData } = mountLate()
    await settled()

    expect(filterData.codex).toBe(3)
    expect(chips().Codex).toEqual(['3 ×'])

    resolveCodexes([{ value: 3, title: 'Codex C' }])
    await settled()

    expect(chips().Codex).toEqual(['Codex C ×'])
  })

  it('replaces the chip of an option with a value the options do not have', async () => {
    const { filterData } = mountLate()
    await settled()
    filterData.status = 'draft'
    await settled()
    expect(chips().Status).toEqual(['Draft ×'])

    filterData.status = 'gone'
    await settled()

    expect(chips().Status).toEqual(['gone ×'])
  })

  it('names a boolean the hash gives back by its option', async () => {
    setHash('#flag=true~')
    const { filterData } = mountLate()
    await settled()

    expect(filterData.flag).toBe(true)
    expect(chips().Flag).toEqual(['Flagged ×'])

    filterData.flag = false
    await settled()

    expect(chips().Flag).toEqual(['Not flagged ×'])
  })

  it('drops the chip of a select for a boolean none of its options has, rather than show it as it is', async () => {
    setHash('#status=true~')
    const { filterData } = mountLate((data) => (data.status = 'draft'))
    await settled()

    expect(filterData.status).toBe(true)
    expect(chips().Status).toBeUndefined()
  })

  it('finds the option of a numeric code the hash gives back as a number', async () => {
    setHash('#level=2~')
    const { filterData } = mountLate()
    await settled()

    expect(filterData.level).toBe(2)
    expect(chips().Level).toEqual(['Second ×'])
  })

  it('shows a chip per value of an integer field with an array default, which the hash restores as an array', async () => {
    setHash('#ids=5,7~')
    const { filterData } = mountLate()
    await settled()

    expect(filterData.ids).toEqual([5, 7])
    expect(chips().Ids).toEqual(['5 ×', '7 ×'])

    await closeChip('Ids')

    expect(filterData.ids).toEqual([7])
    expect(chips().Ids).toEqual(['7 ×'])
  })

  it('puts back the chip of a remote field left at its default by a reset, without reading it again', async () => {
    mountLate()
    await settled()
    expect(chips()).toMatchObject({ Author: ['Author 7'], Editor: ['Editor 3'] })
    const reads = authorsByIds.mock.calls.length + editorsByIds.mock.calls.length

    await wrapper!.find('[data-cy="filter-reset"]').trigger('click')
    await settled()

    expect(chips()).toMatchObject({ Author: ['Author 7'], Editor: ['Editor 3'] })
    expect(authorsByIds.mock.calls.length + editorsByIds.mock.calls.length).toBe(reads)
  })

  it('does not put back the label of the value before while the value after a reset is still read', async () => {
    const { filterData } = mountLate()
    await settled()
    filterData.author = 9
    await settled()
    expect(chips().Author).toEqual(['Author 9 ×'])

    holdNext = true
    await wrapper!.find('[data-cy="filter-reset"]').trigger('click')
    await settled()

    expect(chips().Author).toBeUndefined()

    held!()
    await settled()

    expect(chips().Author).toEqual(['Author 7'])
  })
})
