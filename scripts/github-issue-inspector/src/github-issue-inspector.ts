// Based on https://github.com/Xetera/issue-inspector (MIT), see NOTICE.
import { onNavigate } from "../../_common/on-navigate"

const PANEL_ID = "shan-issue-inspector"
const STYLE_ID = "shan-issue-inspector-style"
const COMMENT_SELECTOR = '[data-testid^="comment-viewer-outer-box"]'
const HEADER_OFFSET = 60
// a click can be lost when it lands before GitHub has wired up the button
const RETRY_MS = 3000
const MAX_CLICKS_PER_BATCH = 4
// narrower than this, an open panel would cover the issue itself
const AUTO_OPEN_MIN_WIDTH = 1920

const WEIGHTS: Array<[emoji: string, weight: number]> = [
  ["👍", 1],
  ["🎉", 0.8],
  ["❤", 0.7],
  ["🚀", 0.5],
  ["😕", 0.1],
  ["👎", -1],
]

export type RankedComment = {
  element: HTMLElement
  author: string
  body: HTMLElement
  reactions: string[]
  score: number
}

export function isIssuePath(pathname: string): boolean {
  return /^\/[^/]+\/[^/]+\/issues\/\d+\/?$/.test(pathname)
}

/** Reads labels like "👍 6 reactions". */
export function parseReaction(label: string): { emoji: string; count: number } | null {
  const match = /^(\S+) ([\d,]+) reactions?$/.exec(label)
  if (!match) {
    return null
  }
  return { emoji: match[1]!, count: Number(match[2]!.replaceAll(",", "")) }
}

export function rankComments(root: ParentNode): RankedComment[] {
  const ranked: RankedComment[] = []

  for (const element of root.querySelectorAll<HTMLElement>(COMMENT_SELECTOR)) {
    const body = element.querySelector<HTMLElement>(".markdown-body")
    if (!body) continue

    const reactions: string[] = []
    let score = 0
    const buttons = element.querySelectorAll('[aria-label="Reactions"] button[aria-label]')
    for (const button of buttons) {
      const reaction = parseReaction(button.getAttribute("aria-label") ?? "")
      if (!reaction) continue
      reactions.push(`${reaction.emoji} ${reaction.count}`)
      const weight = WEIGHTS.find(([emoji]) => reaction.emoji.startsWith(emoji))?.[1] ?? 0
      score += weight * reaction.count
    }
    if (score <= 0) continue

    const author = element.querySelector('[data-testid="avatar-link"]')?.textContent?.trim()
    ranked.push({ element, author: author ?? "unknown", body, reactions, score })
  }

  return ranked.sort((a, b) => b.score - a.score)
}

/**
 * GitHub leaves the middle of a long thread out until this button is pressed.
 * Returns the button and how much of the timeline is on the page.
 */
function findLoadMore(doc: Document): { button: HTMLButtonElement; loaded: number } | null {
  const timeline = doc.querySelector('[data-testid="issue-viewer-comments-container"]')
  if (!timeline) return null

  for (const button of timeline.querySelectorAll("button")) {
    // comment text can hold buttons of its own, which are never the pager
    if (button.closest(".markdown-body")) continue
    if (/^load (more|previous activity)/i.test(button.textContent?.trim() ?? "")) {
      return { button, loaded: timeline.querySelectorAll("[data-testid]").length }
    }
  }
  return null
}

function ensureStyles(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return

  const style = doc.createElement("style")
  style.id = STYLE_ID
  style.textContent = `
    #${PANEL_ID} {
      position: fixed; top: 80px; right: 12px; z-index: 40;
      display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
      max-height: calc(100vh - 100px);
    }
    #${PANEL_ID} button, #${PANEL_ID} article {
      border: 1px solid var(--borderColor-default, #d0d7de); border-radius: 6px;
      background: var(--bgColor-default, #fff); color: var(--fgColor-default, #1f2328);
      cursor: pointer;
    }
    #${PANEL_ID} button { padding: 4px 10px; }
    #${PANEL_ID} > div > button { width: 100%; margin-bottom: 8px; }
    #${PANEL_ID} > div { width: 300px; overflow-y: auto; }
    #${PANEL_ID} > div[hidden] { display: none; }
    #${PANEL_ID} article { margin-bottom: 8px; padding: 8px 10px; }
    #${PANEL_ID} .markdown-body {
      max-height: 150px; overflow: hidden; font-size: 12px; pointer-events: none;
    }
  `
  doc.head.append(style)
}

function createCard(comment: RankedComment): HTMLElement {
  const doc = comment.element.ownerDocument
  const card = doc.createElement("article")

  const author = doc.createElement("strong")
  author.textContent = comment.author

  // copy into an inert document, so GitHub's custom elements don't start up on the copy
  const inert = doc.implementation.createHTMLDocument()
  const body = inert.importNode(comment.body, true)
  // its GIF player throws outside the comment, so keep only the image
  for (const player of body.querySelectorAll("animated-image")) {
    const image = player.querySelector("img")
    player.replaceWith(...(image ? [image] : []))
  }
  // copy buttons do nothing in a clone
  for (const node of body.querySelectorAll("button, clipboard-copy")) {
    node.remove()
  }
  // ids and test ids must stay unique to the real comment
  for (const node of [body, ...body.querySelectorAll("[id], [data-testid]")]) {
    node.removeAttribute("id")
    node.removeAttribute("data-testid")
  }

  const reactions = doc.createElement("div")
  reactions.textContent = comment.reactions.join("  ")

  card.append(author, body, reactions)
  card.addEventListener("click", () => {
    const top = comment.element.getBoundingClientRect().top + window.scrollY
    window.scrollTo({ top: top - HEADER_OFFSET })
  })
  return card
}

type PanelState = {
  open: boolean
  /** null when the whole thread is on the page */
  loadAll: { loading: boolean; onClick: () => void } | null
}

function createPanel(doc: Document, comments: RankedComment[], state: PanelState): HTMLElement {
  const panel = doc.createElement("aside")
  panel.id = PANEL_ID

  const toggle = doc.createElement("button")
  toggle.type = "button"
  toggle.textContent = `🔍 ${comments.length}`
  toggle.title = "Toggle popular comments (ranks only the comments loaded on the page)"

  const list = doc.createElement("div")
  list.hidden = !state.open
  if (state.loadAll) {
    const load = doc.createElement("button")
    load.type = "button"
    load.textContent = state.loadAll.loading ? "Loading..." : "Load all comments"
    load.disabled = state.loadAll.loading
    load.addEventListener("click", state.loadAll.onClick)
    list.append(load)
  }
  list.append(...comments.map(createCard))

  panel.append(toggle, list)
  return panel
}

export function installIssueInspector(doc: Document = document): () => void {
  let open = window.innerWidth >= AUTO_OPEN_MIN_WIDTH
  let rendered = ""
  let timer: number | undefined
  let clicked = { path: "", loaded: 0, times: 0 }
  // the issue the reader asked to load in full
  let loadingPath = ""
  let retry: number | undefined

  const loadRest = () => {
    const path = window.location.pathname
    const more = path === loadingPath ? findLoadMore(doc) : null
    if (!more) return
    // wait for the last batch, and give up on one that keeps failing
    const pending = clicked.path === path && more.loaded <= clicked.loaded
    if (pending && retry !== undefined) return
    if (pending && clicked.times >= MAX_CLICKS_PER_BATCH) {
      // hand the button back so the reader can try again
      loadingPath = ""
      clicked = { path: "", loaded: 0, times: 0 }
      return
    }
    clicked = { path, loaded: more.loaded, times: pending ? clicked.times + 1 : 1 }
    window.clearTimeout(retry)
    retry = window.setTimeout(() => {
      retry = undefined
      schedule()
    }, RETRY_MS)
    more.button.click()
  }

  const render = () => {
    loadRest()
    const path = window.location.pathname
    const onIssue = isIssuePath(path)
    const comments = onIssue ? rankComments(doc) : []
    const more = onIssue && findLoadMore(doc) !== null
    const loading = path === loadingPath
    // skip when nothing changed, which includes the mutations our own panel causes
    const signature =
      comments.length || more
        ? JSON.stringify([
            path,
            more && { loading },
            comments.map((c) => [c.element.dataset.testid, c.reactions]),
          ])
        : ""
    const panel = doc.getElementById(PANEL_ID)
    if (signature === rendered && Boolean(panel) === Boolean(signature)) return
    rendered = signature

    panel?.remove()
    if (!signature) return

    ensureStyles(doc)
    const onClick = () => {
      loadingPath = path
      schedule()
    }
    const next = createPanel(doc, comments, { open, loadAll: more ? { loading, onClick } : null })
    next.querySelector("button")?.addEventListener("click", () => {
      open = !open
      next.querySelector("div")!.hidden = !open
    })
    doc.body.append(next)
  }

  // throttle: comments and reactions arrive well after navigation
  const schedule = () => {
    timer ??= window.setTimeout(() => {
      timer = undefined
      render()
    }, 250)
  }

  const observer = new MutationObserver(schedule)
  // documentElement, not body: Turbo navigation swaps the body out
  observer.observe(doc.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-label"],
  })
  const unsubscribe = onNavigate(schedule, { useMutationObserverFallback: false })

  return () => {
    observer.disconnect()
    unsubscribe()
    window.clearTimeout(timer)
    window.clearTimeout(retry)
    doc.getElementById(PANEL_ID)?.remove()
  }
}
