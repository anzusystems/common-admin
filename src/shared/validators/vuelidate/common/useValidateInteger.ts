import { createI18nMessage, integer } from '@vuelidate/validators'
import { commonT } from '@/plugins/i18n'

const t = commonT

export function useValidateInteger() {
  const withI18nMessage = createI18nMessage({ t })

  return withI18nMessage(integer, {
    messagePath: () => 'error.jsValidation.integer',
  })
}
