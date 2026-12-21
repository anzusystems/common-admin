import type { RouteLocationRaw } from 'vue-router'

/**
 * The tab of the other-systems page.
 * Its own module because `<script setup>` cannot export, and both the shell and the pages naming the active tab need it.
 */
export const OTHER_SYSTEMS_TAB = '__otherSystems'

/** A tab of `AUserTabsShell`: a system this admin manages and the address of its user page here. */
export interface UserSystemTab {
  system: string
  to: RouteLocationRaw
}

/** A tab of `AUserTabsShell` that is not a system: another page of the same user, drawn after the system tabs. */
export interface UserExtraTab {
  /** The `active` value of its page. Unique among the systems of `tabs` and `OTHER_SYSTEMS_TAB`. */
  value: string
  /** The label, already translated: there is no descriptor to take it from. */
  title: string
  to: RouteLocationRaw
}
