import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ValueObjectOption } from '@/shared/types/ValueObject'

export const ImageOrientation = {
  Landscape: 'L',
  Portrait: 'P',
  Square: 'S',
} as const
export type ImageOrientationType = (typeof ImageOrientation)[keyof typeof ImageOrientation]
export const ImageOrientationDefault = ImageOrientation.Landscape

export function useImageOrientation() {
  const { t } = useI18n()

  const imageOrientationOptions = ref<ValueObjectOption<ImageOrientationType>[]>([
    { value: ImageOrientation.Landscape, title: t('common.damImage.asset.imageOrientation.landscape') },
    { value: ImageOrientation.Portrait, title: t('common.damImage.asset.imageOrientation.portrait') },
    { value: ImageOrientation.Square, title: t('common.damImage.asset.imageOrientation.square') },
  ])

  const getImageOrientationOption = (value: ImageOrientationType) =>
    imageOrientationOptions.value.find((item) => item.value === value)

  return {
    imageOrientationOptions,
    getImageOrientationOption,
  }
}
