import { afterEach, describe, expect, it, vi } from "vitest"
import { installIssueInspector, parseReaction, rankComments } from "./github-issue-inspector"

const loadAll = () =>
  [...document.querySelectorAll<HTMLButtonElement>("#shan-issue-inspector button")].find(
    (button) => button.textContent === "Load all comments"
  )

function comment(author: string, ...labels: string[]): string {
  const buttons = labels.map((label) => `<button aria-label="${label}"></button>`).join("")
  return `
    <div data-testid="comment-viewer-outer-box-${author}">
      <a data-testid="avatar-link">${author}</a>
      <div class="markdown-body"><p id="x">body of ${author}</p></div>
      <div aria-label="Reactions">${buttons}</div>
    </div>
  `
}

describe("github-issue-inspector", () => {
  afterEach(() => {
    vi.useRealTimers()
    document.head.innerHTML = ""
    document.body.innerHTML = ""
    window.history.replaceState(null, "", "/")
  })

  it.each([
    ["👍 1 reaction", { emoji: "👍", count: 1 }],
    ["🎉 1,204 reactions", { emoji: "🎉", count: 1204 }],
    ["Add reaction", null],
  ])("parses %s", (label, expected) => {
    expect(parseReaction(label)).toEqual(expected)
  })

  it("ranks by weighted reactions and drops comments without a positive score", () => {
    document.body.innerHTML = [
      comment("few", "👍 2 reactions"),
      comment("none"),
      comment("disliked", "👎 3 reactions", "👍 1 reaction"),
      comment("party", "❤️ 2 reactions", "🎉 2 reactions"),
    ].join("")

    expect(rankComments(document).map((c) => [c.author, c.score])).toEqual([
      ["party", 3],
      ["few", 2],
    ])
  })

  it("mounts on an issue and leaves when navigating away", async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "/o/r/issues/1")
    document.body.innerHTML = comment("a", "👍 2 reactions")
    const cleanup = installIssueInspector()
    await vi.advanceTimersByTimeAsync(300)

    expect(document.querySelector("#shan-issue-inspector article")?.textContent).toContain(
      "body of a"
    )
    expect(document.querySelectorAll("#x")).toHaveLength(1)

    window.history.pushState(null, "", "/o/r/pulls")
    await vi.advanceTimersByTimeAsync(300)
    expect(document.getElementById("shan-issue-inspector")).toBeNull()

    cleanup()
  })

  it("loads only on request, pressing load more once per batch", async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "/o/r/issues/1")
    document.body.innerHTML = `
      <div data-testid="issue-viewer-comments-container">
        ${comment("a", "👍 2 reactions")}
        <button>Load previous activity</button>
      </div>
    `
    const button = document.querySelector("button:not([aria-label])")!
    const click = vi.fn()
    button.addEventListener("click", click)
    const cleanup = installIssueInspector()
    await vi.advanceTimersByTimeAsync(5000)
    expect(click).not.toHaveBeenCalled()

    loadAll()!.click()
    await vi.advanceTimersByTimeAsync(300)
    expect(click).toHaveBeenCalledTimes(1)

    // unrelated page changes must not press it again while the batch is pending
    document.body.append(document.createElement("div"))
    await vi.advanceTimersByTimeAsync(300)
    expect(click).toHaveBeenCalledTimes(1)

    button.insertAdjacentHTML("beforebegin", comment("b", "👍 5 reactions"))
    await vi.advanceTimersByTimeAsync(300)
    expect(click).toHaveBeenCalledTimes(2)

    cleanup()
  })

  it("retries a lost load more click a few times, then gives up", async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "/o/r/issues/2")
    document.body.innerHTML = `
      <div data-testid="issue-viewer-comments-container">
        <button>Load more</button>
      </div>
    `
    const click = vi.fn()
    document.querySelector("button")!.addEventListener("click", click)
    const cleanup = installIssueInspector()
    await vi.advanceTimersByTimeAsync(300)
    loadAll()!.click()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(click).toHaveBeenCalledTimes(4)
    expect(loadAll()?.disabled).toBe(false)

    cleanup()
  })

  it("copies a GIF as a plain image", async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "/o/r/issues/3")
    document.body.innerHTML = comment("a", "👍 1 reaction")
    document.querySelector(".markdown-body")!.innerHTML =
      `<animated-image><a><img alt="dancing"></a><button>Play</button></animated-image>`
    const cleanup = installIssueInspector()
    await vi.advanceTimersByTimeAsync(300)

    const card = document.querySelector("#shan-issue-inspector article")!
    expect(card.querySelector("animated-image")).toBeNull()
    expect(card.querySelector("img")?.alt).toBe("dancing")

    cleanup()
  })
})
