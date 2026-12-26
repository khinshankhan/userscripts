import { installIssueInspector } from "./github-issue-inspector"

defineUserScript({
  name: "GitHub Issue Inspector",
  namespace: "https://khinshankhan.com",
  version: "0.3.0",
  description: "Lists the most reacted comments on a GitHub issue in a side panel.",
  author: "khinshankhan",
  license: "Apache-2.0",

  // every page: GitHub is a SPA, so issues are often reached without a page load
  match: ["https://github.com/*"],

  grant: ["none"],

  runAt: "document-end",
  noframes: true,

  homepageURL: "https://github.com/khinshankhan/userscripts",
  supportURL: "https://github.com/khinshankhan/userscripts/issues",
})

installIssueInspector()
