import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxiosInstance } from 'axios'
import { useUserAdminConfigApi } from '@/domains/filters/bookmarks/api/userAdminConfigApi'
import { defaultApiErrorLogger, setApiErrorLogger } from '@/domains/api/utils/apiErrors'

// The endpoint answers 204, which axios delivers as `data: ''`.
// Read as a call that owes a body, every save of the manage
// dialog failed and was reported though the server had stored it.

beforeEach(() => {
  setApiErrorLogger(null)
})

afterEach(() => {
  setApiErrorLogger(defaultApiErrorLogger)
})

describe('updating bookmark positions', () => {
  it('resolves on a no-content answer, and nothing is reported', async () => {
    const logged = vi.fn()
    setApiErrorLogger(logged)
    const request = vi.fn().mockResolvedValue({ status: 204, data: '' })
    const { updateUserAdminConfigPositions } = useUserAdminConfigApi(
      () => ({ request }) as unknown as AxiosInstance,
      'cms'
    )

    await expect(updateUserAdminConfigPositions([2, 3, 1])).resolves.toBeUndefined()

    expect(request.mock.calls[0][0]).toMatchObject({
      method: 'PATCH',
      url: '/adm/v1/user-admin-config/update-positions',
      data: JSON.stringify({ userAdminConfigs: [2, 3, 1] }),
    })
    expect(logged).not.toHaveBeenCalled()
  })
})

describe('finding the own row', () => {
  const own = { user: 7, configType: 'seenRecords', layoutType: 'desktop', systemResource: 'blog_article' } as const
  const row = (id: number, customName: string, configType: string = own.configType) => ({
    ...own,
    id,
    configType,
    customName,
    data: {},
  })
  // Pages of 20, as the lookup asks for; the url says which.
  const serve = (rows: ReturnType<typeof row>[]) =>
    vi.fn(async (url: string) => {
      const query = new URLSearchParams(url.split('?')[1])
      const offset = Number(query.get('offset'))
      return { status: 200, data: { data: rows.slice(offset, offset + 20), totalCount: rows.length } }
    })

  it('asks for the user, type, layout and resource, and picks the row without a name from a later page', async () => {
    const named = Array.from({ length: 20 }, (_, i) => row(i + 1, `bookmark ${i + 1}`))
    const get = serve([...named, row(21, 'another'), row(22, '')])
    const { fetchOwnUserAdminConfig } = useUserAdminConfigApi(() => ({ get }) as unknown as AxiosInstance, 'cms')

    await expect(fetchOwnUserAdminConfig(own)).resolves.toMatchObject({ id: 22 })

    expect(get).toHaveBeenCalledTimes(2)
    const query = new URLSearchParams((get.mock.calls[0]![0] as string).split('?')[1])
    expect(Object.fromEntries(query)).toMatchObject({
      'filter_eq[user]': '7',
      'filter_eq[configType]': 'seenRecords',
      'filter_eq[layoutType]': 'desktop',
      'filter_eq[systemResource]': 'blog_article',
      limit: '20',
      offset: '0',
    })
    expect(query.has('filter_eq[customName]')).toBe(false)
  })

  it('answers null when the rows end, and never takes a row of another type', async () => {
    const get = serve([row(1, 'bookmark'), row(2, '', 'pinnedWidgets')])
    const { fetchOwnUserAdminConfig } = useUserAdminConfigApi(() => ({ get }) as unknown as AxiosInstance, 'cms')

    await expect(fetchOwnUserAdminConfig(own)).resolves.toBeNull()
    expect(get).toHaveBeenCalledTimes(1)
  })
})
