<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useIntervalFn } from '@vueuse/core'
import ASystemBarNewVersion from '@/domains/system/systemBar/components/ASystemBarNewVersion.vue'
import ASystemBarSessionEnded from '@/domains/system/systemBar/components/ASystemBarSessionEnded.vue'
import { isUndefined } from '@/shared/utils/common'
import { AnzuNewVersionFetchError, isAnzuNewVersionFetchError } from '@/shared/error/AnzuNewVersionFetchError'
import { useUserActivity } from '@/domains/system/composables/useUserActivity'
import { useSystemBar } from '@/domains/system/systemBar/composables/systemBar'
import { errorText } from '@/shared/error/errorText'

const props = withDefaults(
  defineProps<{
    currentVersion: string
    checkInterval?: number
    jsonRelativePath?: string
    minInactiveTime?: number
  }>(),
  {
    checkInterval: 60000,
    jsonRelativePath: 'config.json',
    minInactiveTime: 5000,
  }
)

const showSystemBar = ref<boolean>(false)
const abortController = ref<AbortController | null>(null)
const lastInactiveTime = ref<number>(0)

const CONSECUTIVE_FAILURE_ALERT_THRESHOLD = 5
let consecutiveFailures = 0
let alertedForCurrentOutage = false

const { newVersion } = useSystemBar()

const checkNewVersion = async (): Promise<void> => {
  if (abortController.value) {
    abortController.value.abort()
  }

  abortController.value = new AbortController()

  const isAbortError = (error: unknown): error is Error => {
    return error instanceof Error && error.name === 'AbortError'
  }

  try {
    const res = await fetch(`/${props.jsonRelativePath}?random=${Date.now()}`, {
      signal: abortController.value.signal,
    })
    if (res.ok) {
      const contentType = res.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        throw new AnzuNewVersionFetchError('Unable to load env config. Incorrect content type.')
      }
      const json = await res.json()
      if (Object.keys(json).length < 1) {
        throw new AnzuNewVersionFetchError('Unable to load env config. Incorrect response body.')
      }
      showSystemBar.value = !isUndefined(json.appVersion) && json.appVersion !== props.currentVersion
      newVersion.value = showSystemBar.value
      consecutiveFailures = 0
      alertedForCurrentOutage = false

      return
    }
    throw new AnzuNewVersionFetchError('Unable to load env config. Incorrect response code.')
  } catch (error) {
    if (isAbortError(error)) {
      return
    }
    if (isAnzuNewVersionFetchError(error)) {
      throw error
    }
    if (error instanceof SyntaxError) {
      throw new AnzuNewVersionFetchError('Unable to load env config. Syntax error.', error)
    }
    if (error instanceof Error) {
      throw new AnzuNewVersionFetchError('Unable to load env config. ' + error.message, error)
    }
    throw new AnzuNewVersionFetchError('Unable to load env config. Unknown error.', error as any)
  }
}

const systemBarComponent = computed(() => {
  return ASystemBarNewVersion
})

// eslint-disable-next-line vue/no-setup-props-reactivity-loss
const { pause, resume } = useIntervalFn(() => {
  checkNewVersion().catch((error) => {
    if (isAnzuNewVersionFetchError(error)) {
      consecutiveFailures++
      if (consecutiveFailures >= CONSECUTIVE_FAILURE_ALERT_THRESHOLD && !alertedForCurrentOutage) {
        alertedForCurrentOutage = true
        // One signal per outage — ops can alert on this; resets on the next successful poll.
        console.error(`[ASystemBar] Version check failed ${consecutiveFailures} consecutive times:`, errorText(error))
      }
      return
    }
    console.warn(errorText(error))
  })
}, props.checkInterval)

const { isWindowActive } = useUserActivity()

// Only one retry is pending at a time. Untracked, a retry left
// scheduled after unmount starts a fetch that cannot be aborted.
// A new check also replaces a pending retry, since returning to
// the window starts one while a previous retry may be pending.
let retryTimer: ReturnType<typeof setTimeout> | undefined = undefined

const checkNewVersionWithRetry = (attempt = 1, maxAttempts = 3) => {
  const delay = Math.min(1000 * attempt, 3000) // 1000ms, 2000ms, 3000ms

  clearTimeout(retryTimer)
  retryTimer = setTimeout(async () => {
    try {
      await checkNewVersion()
    } catch (error) {
      if (
        error instanceof AnzuNewVersionFetchError &&
        (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) &&
        attempt < maxAttempts
      ) {
        checkNewVersionWithRetry(attempt + 1, maxAttempts)
      } else {
        console.error('Version check failed:', errorText(error))
      }
    }
  }, delay)
}

watch(
  isWindowActive,
  (newValue: boolean) => {
    const now: number = Date.now()

    if (newValue) {
      const inactiveDuration: number = now - lastInactiveTime.value
      resume()
      if (inactiveDuration > props.minInactiveTime) {
        checkNewVersionWithRetry()
      }
    } else {
      lastInactiveTime.value = now
      pause()
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  clearTimeout(retryTimer)
  if (abortController.value) {
    abortController.value.abort()
  }
})
</script>

<template>
  <ASystemBarSessionEnded />
  <VAppBar
    v-if="showSystemBar"
    height="48"
    color="orange-accent-3"
    elevation="0"
    :order="-1"
  >
    <div class="text-center w-100 text-body-small pb-1">
      <component :is="systemBarComponent" />
    </div>
  </VAppBar>
</template>
