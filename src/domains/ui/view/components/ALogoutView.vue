<script lang="ts" setup>
import { onMounted } from 'vue'
import { broadcastSessionEnd } from '@/domains/auth/composables/sessionEnd'

const props = withDefaults(
  defineProps<{
    logoutUrl?: undefined | (() => string)
  }>(),
  {
    logoutUrl: undefined,
  }
)

// The sign-out address replaces the admin's `/logout` in browser history. Otherwise
// Back after the next sign-in reaches `/logout` and signs the user out at once.
// A sign-out that comes here tells the other tabs here.
// An empty address would reload `/logout`, and with it this view, forever.
onMounted(() => {
  const url = props.logoutUrl?.()
  if (!url) return
  broadcastSessionEnd()
  window.location.replace(url)
})
</script>

<template>
  <div />
</template>
