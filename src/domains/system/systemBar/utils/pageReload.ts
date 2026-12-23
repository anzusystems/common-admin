// Its own module so a test can replace it: a real browser's `window.location` cannot be redefined.
export const reloadPage = () => window.location.reload()

/** Loads `path` of this application as a new document. */
export const openPage = (path: string) => {
  const target = new URL(path, window.location.origin)
  if (target.pathname + target.search === window.location.pathname + window.location.search) {
    // An address that differs only in the hash, or not at all (Back has changed it already), loads no document.
    window.history.replaceState(window.history.state, '', path)
    reloadPage()
    return
  }
  window.location.assign(path)
}
