<script lang="ts" setup>
import { useI18n } from 'vue-i18n'

/**
 * `returnUrl` navigates the document instead of the router, for apps whose sticky module state
 * would survive an in-app navigation and send the user straight back here.
 */
withDefaults(
  defineProps<{
    returnRouteName?: string
    returnUrl?: string
  }>(),
  {
    returnRouteName: undefined,
    returnUrl: undefined,
  }
)

const { t } = useI18n()

// vue-router keeps the address of the previous page in the history state. A page opened directly has none.
const hasPreviousPage = typeof window.history.state?.back === 'string'
const goBack = () => window.history.back()
</script>

<template>
  <div class="d-flex justify-center align-center fill-height">
    <div class="d-flex flex-column align-center">
      <h1 class="d-flex justify-center align-center text-primary">
        <VIcon
          size="x-large"
          icon="mdi-emoticon-cry"
        />
        <span>{{ t('common.system.unauthorized.title') }}</span>
      </h1>

      <p class="pa-4">
        {{ t('common.system.unauthorized.text') }}
      </p>

      <div class="d-flex flex-wrap justify-center ga-2">
        <VBtn
          v-if="hasPreviousPage"
          color="primary"
          variant="outlined"
          size="large"
          data-cy="button-previous-page"
          @click="goBack"
        >
          {{ t('common.system.unauthorized.previousButton') }}
        </VBtn>
        <VBtn
          v-if="returnUrl || returnRouteName"
          v-bind="returnUrl ? { href: returnUrl } : { to: { name: returnRouteName } }"
          color="primary"
          size="large"
        >
          {{ t('common.system.unauthorized.backButton') }}
        </VBtn>
      </div>
    </div>
  </div>
</template>
