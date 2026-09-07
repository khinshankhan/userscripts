export type UserscriptBanner = {
  // identity
  name: string
  namespace: string
  version: string
  description: string
  author: string
  // SPDX license identifiers: https://spdx.org/licenses/
  license: "Apache-2.0" | "MIT"

  // scope
  match?: string[]
  include?: string[]
  exclude?: string[]

  // permissions
  grant: "none"[]
  connect?: string[]

  // execution

  /**
   * Defines the moment the script is injected.
   * - "document-start": The script will be injected as fast as possible.
   * - "document-body": The script will be injected if the body element exists.
   * - "document-end": The script will be injected when or after the DOMContentLoaded event was dispatched.
   * - "document-idle": The script will be injected after the DOMContentLoaded event was dispatched. This is the default value if no @run-at tag is given.
   * - "context-menu": The script will be injected if it is clicked at the browser context menu.
   */
  runAt?: "document-start" | "document-body" | "document-end" | "document-idle" | "context-menu"

  noframes: boolean

  // maintenance
  homepageURL: string
  supportURL: string
  // TODO: create a more stable dist and dev server before enabling these
  // updateURL?: string
  // downloadURL?: string
}

declare global {
  function defineUserScript(banner: UserscriptBanner): UserscriptBanner
}
