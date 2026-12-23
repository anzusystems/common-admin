import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { AxiosError } from 'axios'
import { createMemoryHistory, createRouter } from 'vue-router'
import { trackNavigation } from '@/domains/system/composables/pageNavigation'
import { defineRecordLoader, defineRecordSave } from '@/domains/system/composables/recordActions'
import { AnzuApiAxiosError } from '@/shared/error/AnzuApiAxiosError'
import { AnzuApiCancelledError } from '@/shared/error/AnzuApiCancelledError'

vi.mock('@/domains/system/composables/alertsQueue', () => ({ pushAlert: vi.fn() }))

const alerts = async () => {
  const { pushAlert } = await import('@/domains/system/composables/alertsQueue')
  return vi.mocked(pushAlert)
}

const axiosError = (status: number) =>
  new AnzuApiAxiosError({ isAxiosError: true, response: { status } } as unknown as AxiosError)

beforeEach(async () => (await alerts()).mockClear())

describe('defineRecordLoader', () => {
  it('raises the flag while it loads, passes the id and the signal, and answers true', async () => {
    const loading = ref(false)
    const seen: Array<[number, AbortSignal | undefined, boolean]> = []
    const fetchData = defineRecordLoader(loading, async (id: number, signal) => {
      seen.push([id, signal, loading.value])
    })
    const controller = new AbortController()

    expect(await fetchData(7, { signal: controller.signal })).toBe(true)
    expect(seen).toEqual([[7, controller.signal, true]])
    expect(loading).toHaveProperty('value', false)
    expect(await alerts()).not.toHaveBeenCalled()
  })

  it('answers true for a bare return inside the load, unlike a hand-written loader', async () => {
    const fetchData = defineRecordLoader(ref(false), async () => {
      return
    })
    expect(await fetchData(1)).toBe(true)
  })

  it('shows why the record failed and answers false: the page leaves', async () => {
    const loading = ref(false)
    const fetchData = defineRecordLoader(loading, async () => {
      throw axiosError(404)
    })

    expect(await fetchData(1)).toBe(false)
    expect(await alerts()).toHaveBeenCalledTimes(1)
    expect(loading).toHaveProperty('value', false)
  })

  it('answers undefined and shows nothing for a stopped request: the page stays', async () => {
    const fetchData = defineRecordLoader(ref(false), async () => {
      throw new AnzuApiCancelledError()
    })

    expect(await fetchData(1)).toBeUndefined()
    expect(await alerts()).not.toHaveBeenCalled()
  })

  it('leaves the flag to the next page when the load was aborted', async () => {
    const loading = ref(false)
    const controller = new AbortController()
    const fetchData = defineRecordLoader(loading, async () => {
      controller.abort()
      throw new AnzuApiCancelledError()
    })

    await fetchData(1, { signal: controller.signal })
    expect(loading).toHaveProperty('value', true)
  })
})

describe('defineRecordSave', () => {
  const validator = (invalid: boolean) => {
    const touched = { count: 0 }
    const v$ = ref({ $touch: () => (touched.count += 1), $invalid: invalid })
    return { v$, touched }
  }

  it('touches the form, runs the save with its arguments under the flag, and lowers the flag', async () => {
    const loading = ref(false)
    const { v$, touched } = validator(false)
    const calls: Array<[string, boolean]> = []
    const onUpdate = defineRecordSave(loading, v$, async (close: string) => {
      calls.push([close, loading.value])
    })

    await onUpdate('close')
    expect(touched.count).toBe(1)
    expect(calls).toEqual([['close', true]])
    expect(loading).toHaveProperty('value', false)
    expect(await alerts()).not.toHaveBeenCalled()
  })

  it('stops with the validation alert when the form is invalid, without saving', async () => {
    const loading = ref(false)
    const save = vi.fn(async () => undefined)
    const onUpdate = defineRecordSave(loading, validator(true).v$, save)

    await onUpdate()
    expect(save).not.toHaveBeenCalled()
    expect(await alerts()).toHaveBeenCalledTimes(1)
    expect(loading).toHaveProperty('value', false)
  })

  it('shows a failed save and lowers the flag', async () => {
    const loading = ref(false)
    const onUpdate = defineRecordSave(loading, validator(false).v$, async () => {
      throw axiosError(500)
    })

    await onUpdate()
    expect(await alerts()).toHaveBeenCalledTimes(1)
    expect(loading).toHaveProperty('value', false)
  })
})

// A double click on Save used to create two records (#88245 R-08).
describe('defineRecordSave called again', () => {
  const v$ = ref({ $touch: () => undefined, $invalid: false })

  it('ignores the call while the first one runs, and saves again after it', async () => {
    let finish = () => {}
    const save = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    const onCreate = defineRecordSave(ref(false), v$, save)

    const first = onCreate()
    await onCreate()
    expect(save).toHaveBeenCalledTimes(1)
    finish()
    await first

    const second = onCreate()
    expect(save).toHaveBeenCalledTimes(2)
    finish()
    await second
  })

  it('ignores the call while the next page is still on its way', async () => {
    let arrive = () => {}
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        {
          path: '/next',
          component: () => new Promise((resolve) => (arrive = () => resolve({ template: '<div />' }))) as never,
        },
      ],
    })
    const stop = trackNavigation(router)
    await router.push('/')
    let left: Promise<unknown> = Promise.resolve()
    const save = vi.fn(async () => {
      left = router.push('/next')
    })
    const onCreate = defineRecordSave(ref(false), v$, save)

    await onCreate()
    await new Promise((resolve) => setTimeout(resolve))
    await onCreate()
    expect(save).toHaveBeenCalledTimes(1)

    arrive()
    await left
    stop()
  })
})
