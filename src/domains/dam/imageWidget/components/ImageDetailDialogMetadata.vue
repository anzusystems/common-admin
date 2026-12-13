<script lang="ts" setup>
import ADialogToolbar from '@/domains/ui/components/ADialogToolbar.vue'
import { useI18n } from 'vue-i18n'
import AImageWidgetSimple from '@/domains/dam/imageWidget/components/AImageWidgetSimple.vue'
import AFormTextarea from '@/domains/form/components/AFormTextarea.vue'
import { storeToRefs } from 'pinia'
import type { DocId } from '@/shared/types/common'
import { AImageMetadataValidationScopeSymbol, useImageValidation } from '@/domains/dam/composables/uploadValidations'
import { useAlerts } from '@/domains/system/composables/alerts'
import DamSourcesAuthorsFields from '@/domains/dam/author/components/DamSourcesAuthorsFields.vue'
import { isDamSourceEnabled } from '@/domains/dam/author/composables/damSourceConfig'
import { isDamAuthorEnabled } from '@/domains/dam/author/composables/damAuthorConfig'
import { useDamConfigState } from '@/domains/dam/config/composables/damConfigState'
import { useAssetDetailStore } from '@/domains/dam/assetDetail/store/assetDetailStore'
import { useExtSystemIdForCached } from '@/domains/dam/composables/extSystemIdForCached'
import { computed } from 'vue'
import { useDisplay } from 'vuetify'
import {
  isImageCreateUpdateAware,
  isMediaAware,
  useImageMediaWidgetStore,
} from '@/domains/dam/imageWidget/store/imageMediaWidgetStore'
import { DamAssetType, type DamAssetTypeType } from '@/domains/dam/types/Asset'
import type { ImageCreateUpdateAware } from '@/domains/dam/types/ImageAware'
import ARow from '@/domains/ui/components/ARow.vue'
import DamAdminAssetLink from '@/domains/dam/components/DamAdminAssetLink.vue'
import { isArray, isNull } from '@/shared/utils/common'
import { DamMediaType } from '@/domains/dam/types/MediaAware'
import { createDamImage } from '@/domains/dam/imageWidget/utils/damImage'
import { useDamConfigName } from '@/domains/dam/composables/damConfigName'
import type { SingleUseUsageCheck } from '@/domains/dam/assetSelect/composables/assetSelectSingleUseUsage'
import ImageDetailSingleUseWarning from '@/domains/dam/imageWidget/components/ImageDetailSingleUseWarning.vue'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    saving: boolean
    loading: boolean
    expand?: boolean
    /**
     * Offers DAM sources and authors instead of the source, those the ext system has.
     * They are those of the asset the widget holds for the image.
     */
    showDamAuthors?: boolean
    /** Authors picked so far, used while `showDamAuthors` is on. */
    damAuthors?: DocId[]
    /** Sources picked so far, used while `showDamAuthors` is on. */
    damSources?: DocId[]
    showSourceEnabled?: boolean
    sourceLabel?: string
    editAssetLabel?: string
    /** Asset type the dialog is opened for, known before loading. Used for the title. */
    type?: DamAssetTypeType
    /**
     * The usage of the single use photo the image was picked from (`useSingleUseUsageCheck`): a warning, and no
     * confirm while the photo is blocked for the record or its usage could not be read.
     */
    singleUseCheck?: SingleUseUsageCheck | null
  }>(),
  {
    expand: false,
    showDamAuthors: false,
    damAuthors: () => [],
    damSources: () => [],
    showSourceEnabled: true,
    sourceLabel: undefined,
    editAssetLabel: undefined,
    type: undefined,
    singleUseCheck: null,
  }
)

const emit = defineEmits<{
  (e: 'editAsset', data: DocId): void
  (e: 'update:damAuthors', data: DocId[]): void
  (e: 'update:damSources', data: DocId[]): void
  (e: 'confirm'): void
  (e: 'close'): void
}>()

const { t } = useI18n()
const { mdAndDown } = useDisplay()
const imageMediaWidgetStore = useImageMediaWidgetStore()
const { detail } = storeToRefs(imageMediaWidgetStore)
const assetDetailStore = useAssetDetailStore()
const { authorConflicts } = storeToRefs(assetDetailStore)
const damConfigName = useDamConfigName()
const { cachedExtSystemId } = useExtSystemIdForCached(damConfigName)

const detailType = computed<DamAssetTypeType | null>(() => {
  if (isMediaAware(detail.value)) {
    return detail.value.damMedia.assetType === DamMediaType.Video ? DamAssetType.Video : DamAssetType.Audio
  } else if (isImageCreateUpdateAware(detail.value)) {
    return DamAssetType.Image
  }
  return null
})
// The title must stay the same while loading, waiting and saving.
// The detail is empty until loaded, so taking the type from it showed "edit medium" while an image loaded.
const titleType = computed(() => props.type ?? detailType.value)

const sourceEnabled = computed(() => isDamSourceEnabled(DamAssetType.Image, cachedExtSystemId.value, damConfigName))
const authorEnabled = computed(() => isDamAuthorEnabled(DamAssetType.Image, cachedExtSystemId.value, damConfigName))

const { getDamConfigExtSystem } = useDamConfigState(undefined, damConfigName)
const imageConfig = computed(() => getDamConfigExtSystem(cachedExtSystemId.value)?.[DamAssetType.Image])

// The fields show only if the ext system has sources or authors. Otherwise the source stays.
const showDamSelection = computed(() => props.showDamAuthors && (sourceEnabled.value || authorEnabled.value))

const imageSourceRequired = computed(() => !showDamSelection.value)

const imageMedia = computed<ImageCreateUpdateAware | undefined>(() => {
  if (!isMediaAware(detail.value) || isNull(detail.value.damMedia.imageFileId)) return undefined

  return createDamImage(
    { fileId: detail.value.damMedia.imageFileId, licenceId: detail.value.damMedia.licenceId! },
    {},
    { showSource: false }
  )
})

const { v$ } = useImageValidation(detail, imageSourceRequired, damConfigName)

const { showValidationError } = useAlerts()

// A blocked photo, or one whose usage could not be read, is not confirmed: core-cms would refuse the save.
const singleUseBlocked = computed(
  () => (props.singleUseCheck?.failed || props.singleUseCheck?.asset.singleUseUsage?.blocked) ?? false
)

const onConfirm = () => {
  v$.value.$touch()
  if (singleUseBlocked.value || v$.value.$invalid) {
    showValidationError()
    return
  }
  emit('confirm')
}

const onDialogModelUpdate = (newValue: boolean) => {
  if (newValue) return
  emit('close')
}

const onEditAsset = () => {
  if (!isImageCreateUpdateAware(detail.value)) return
  emit('editAsset', detail.value.dam.damId)
}

const onDamAuthorsUpdate = (authors: DocId | null | DocId[]) => {
  emit('update:damAuthors', isArray(authors) ? authors : [])
}

const onDamSourcesUpdate = (sources: DocId[]) => {
  emit('update:damSources', sources)
}

defineExpose({
  confirm: onConfirm,
})
</script>

<template>
  <div v-if="expand">
    <VRow v-if="loading">
      <VCol>
        <div class="d-flex align-center justify-center">
          <VProgressCircular indeterminate />
        </div>
      </VCol>
    </VRow>
    <template v-if="isImageCreateUpdateAware(detail)">
      <ImageDetailSingleUseWarning
        v-if="singleUseCheck"
        :single-use-check="singleUseCheck"
        :config-name="damConfigName"
      />
      <VRow>
        <VCol>
          <VBtn @click.stop="onEditAsset">
            {{ editAssetLabel }}
          </VBtn>
        </VCol>
      </VRow>
      <VRow>
        <VCol>
          <AFormTextarea
            v-model="detail.texts.description"
            :label="t('common.damImage.image.model.texts.description')"
            :help="t('common.damImage.image.help.texts.description')"
            :v="v$.image?.texts.description"
          />
        </VCol>
      </VRow>
      <DamSourcesAuthorsFields
        v-if="showDamSelection"
        :sources="damSources"
        :authors="damAuthors"
        :ext-system="cachedExtSystemId"
        :source-enabled="sourceEnabled"
        :author-enabled="authorEnabled"
        :source-required="!!imageConfig?.sources?.required"
        :author-required="!!imageConfig?.authors?.required"
        :validation-scope="AImageMetadataValidationScopeSymbol"
        :author-conflicts="authorConflicts"
        show-credit
        :credit-label="sourceLabel"
        @update:sources="onDamSourcesUpdate"
        @update:authors="onDamAuthorsUpdate"
      />
      <VRow v-else>
        <VCol>
          <AFormTextarea
            v-model="detail.texts.source"
            :label="sourceLabel"
            :v="v$.image?.texts.source"
          />
        </VCol>
      </VRow>
      <VRow v-if="showSourceEnabled">
        <VCol>
          <VSwitch
            v-model="detail.flags.showSource"
            :label="t('common.damImage.image.model.flags.showSource')"
            density="compact"
            hide-details
          />
        </VCol>
      </VRow>
    </template>
    <template v-else-if="isMediaAware(detail)">
      <div>
        {{ detail.damMedia }}
      </div>
    </template>
  </div>
  <VDialog
    v-else
    :model-value="modelValue"
    :max-width="640"
    :fullscreen="mdAndDown"
    eager
    @update:model-value="onDialogModelUpdate"
    @keydown.esc="onDialogModelUpdate(false)"
  >
    <VCard v-if="modelValue">
      <ADialogToolbar @cancel="onDialogModelUpdate(false)">
        {{
          titleType === DamAssetType.Image ? t('common.damImage.image.meta.edit') : t('common.damImage.media.meta.edit')
        }}
      </ADialogToolbar>
      <VCardText>
        <div
          v-if="loading"
          class="d-flex align-center justify-center"
        >
          <VProgressCircular indeterminate />
        </div>
        <div
          v-else-if="isImageCreateUpdateAware(detail)"
          class="position-relative"
        >
          <div class="my-4">
            <AImageWidgetSimple
              :model-value="detail.id"
              :image="detail"
            />
          </div>
          <ImageDetailSingleUseWarning
            v-if="singleUseCheck"
            :single-use-check="singleUseCheck"
            :config-name="damConfigName"
          />
          <VRow>
            <VCol>
              <VBtn @click.stop="onEditAsset">
                {{ editAssetLabel }}
              </VBtn>
            </VCol>
          </VRow>
          <VRow>
            <VCol>
              <AFormTextarea
                v-model="detail.texts.description"
                :label="t('common.damImage.image.model.texts.description')"
                :help="t('common.damImage.image.help.texts.description')"
                :v="v$.image?.texts.description"
              />
            </VCol>
          </VRow>
          <DamSourcesAuthorsFields
            v-if="showDamSelection"
            :sources="damSources"
            :authors="damAuthors"
            :ext-system="cachedExtSystemId"
            :source-enabled="sourceEnabled"
            :author-enabled="authorEnabled"
            :source-required="!!imageConfig?.sources?.required"
            :author-required="!!imageConfig?.authors?.required"
            :validation-scope="AImageMetadataValidationScopeSymbol"
            :author-conflicts="authorConflicts"
            show-credit
            :credit-label="sourceLabel"
            @update:sources="onDamSourcesUpdate"
            @update:authors="onDamAuthorsUpdate"
          />
          <VRow v-else>
            <VCol>
              <AFormTextarea
                v-model="detail.texts.source"
                :label="sourceLabel"
                :v="v$.image?.texts.source"
              />
            </VCol>
          </VRow>
          <VRow v-if="showSourceEnabled">
            <VCol>
              <VSwitch
                v-model="detail.flags.showSource"
                :label="t('common.damImage.image.model.flags.showSource')"
                density="compact"
                hide-details
              />
            </VCol>
          </VRow>
        </div>
        <div
          v-else-if="isMediaAware(detail)"
          class="position-relative"
        >
          <div class="my-4">
            <h4 class="font-weight-bold text-label-large">{{ t('common.damImage.media.meta.preview') }}:</h4>
            <slot
              name="preview"
              :image-media="detail"
            />
            <AImageWidgetSimple
              v-if="!detail.damMedia.playable"
              :model-value="null"
              :image="imageMedia"
            />
          </div>
          <VRow>
            <VCol>
              <DamAdminAssetLink :asset-id="detail.damMedia.assetId" />
            </VCol>
          </VRow>
          <div
            v-if="!detail.damMedia.playable"
            class="my-2 text-warning text-body-small"
          >
            <VIcon
              icon="mdi-movie-off-outline"
              class="mr-1"
              size="small"
            />{{ t('common.damImage.media.meta.notPlayable') }}
          </div>
          <ARow :title="t('common.damImage.media.model.damMedia.title')">
            {{ detail.damMedia.title }}
          </ARow>
          <ARow :title="t('common.damImage.media.model.damMedia.authorNames')">
            {{ detail.damMedia.authorNames.join(', ') }}
          </ARow>
          <template v-if="detail.damMedia.assetType === 'audio'">
            <ARow :title="t('common.damImage.media.model.damMedia.seriesName')">
              {{ detail.damMedia.seriesName }}
            </ARow>
            <ARow :title="t('common.damImage.media.model.damMedia.episodeName')">
              {{ detail.damMedia.episodeName }}
            </ARow>
            <ARow :title="t('common.damImage.media.model.damMedia.episodeNumber')">
              {{ detail.damMedia.episodeNumber }}
            </ARow>
          </template>
          <ARow :title="t('common.damImage.media.model.damMedia.assetId')">
            {{ detail.damMedia.assetId }}
          </ARow>
          <ARow :title="t('common.damImage.media.model.damMedia.licenceId')">
            {{ detail.damMedia.licenceId }}
          </ARow>
        </div>
      </VCardText>
      <VCardActions>
        <VSpacer />
        <ABtnPrimary
          :loading="saving"
          :disabled="loading || singleUseBlocked"
          @click.stop="onConfirm"
        >
          {{ t('common.button.confirm') }}
        </ABtnPrimary>
      </VCardActions>
    </VCard>
  </VDialog>
</template>
