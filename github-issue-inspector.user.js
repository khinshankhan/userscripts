// ==UserScript==
// @name        GitHub Issue Inspector
// @namespace   https://khinshankhan.com
// @version     0.3.0
// @description Lists the most reacted comments on a GitHub issue in a side panel.
// @author      khinshankhan
// @license     Apache-2.0
// @match       https://github.com/*
// @grant       none
// @run-at      document-end
// @noframes
// @homepageURL https://github.com/khinshankhan/userscripts
// @supportURL  https://github.com/khinshankhan/userscripts/issues
// ==/UserScript==

(function() {
	"use strict";
	function onNavigate(handler, opts = {}) {
		const rootWindow = window;
		const rootDocument = document;
		const rootHistory = history;
		const immediate = opts.immediate ?? true;
		const useMO = opts.useMutationObserverFallback ?? true;
		let active = true;
		let lastUrl = rootWindow.location.href;
		const emitIfChanged = () => {
			if (!active) return;
			const url = rootWindow.location.href;
			if (url === lastUrl) return;
			const prev = lastUrl;
			lastUrl = url;
			handler(url, prev);
		};
		const scheduleEmit = () => queueMicrotask(emitIfChanged);
		if (immediate) handler(lastUrl, null);
		const nav = rootWindow.navigation;
		const onNavSuccess = () => scheduleEmit();
		if (nav?.addEventListener) nav.addEventListener("navigatesuccess", onNavSuccess);
		const originalPushState = rootHistory.pushState;
		const originalReplaceState = rootHistory.replaceState;
		rootHistory.pushState = function(...args) {
			const ret = originalPushState.apply(this, args);
			scheduleEmit();
			return ret;
		};
		rootHistory.replaceState = function(...args) {
			const ret = originalReplaceState.apply(this, args);
			scheduleEmit();
			return ret;
		};
		const onPop = () => scheduleEmit();
		const onHash = () => scheduleEmit();
		rootWindow.addEventListener("popstate", onPop, true);
		rootWindow.addEventListener("hashchange", onHash, true);
		let mo = null;
		if (useMO) {
			let scheduled = false;
			mo = new MutationObserver(() => {
				if (scheduled) return;
				scheduled = true;
				queueMicrotask(() => {
					scheduled = false;
					emitIfChanged();
				});
			});
			mo.observe(rootDocument, {
				subtree: true,
				childList: true
			});
		}
		return () => {
			active = false;
			if (nav?.removeEventListener) nav.removeEventListener("navigatesuccess", onNavSuccess);
			rootHistory.pushState = originalPushState;
			rootHistory.replaceState = originalReplaceState;
			rootWindow.removeEventListener("popstate", onPop, true);
			rootWindow.removeEventListener("hashchange", onHash, true);
			mo?.disconnect();
		};
	}
	const PANEL_ID = "shan-issue-inspector";
	const STYLE_ID = "shan-issue-inspector-style";
	const COMMENT_SELECTOR = "[data-testid^=\"comment-viewer-outer-box\"]";
	const HEADER_OFFSET = 60;
	const RETRY_MS = 3e3;
	const MAX_CLICKS_PER_BATCH = 4;
	const AUTO_OPEN_MIN_WIDTH = 1920;
	const WEIGHTS = [
		["👍", 1],
		["🎉", .8],
		["❤", .7],
		["🚀", .5],
		["😕", .1],
		["👎", -1]
	];
	function isIssuePath(pathname) {
		return /^\/[^/]+\/[^/]+\/issues\/\d+\/?$/.test(pathname);
	}
	function parseReaction(label) {
		const match = /^(\S+) ([\d,]+) reactions?$/.exec(label);
		if (!match) return null;
		return {
			emoji: match[1],
			count: Number(match[2].replaceAll(",", ""))
		};
	}
	function rankComments(root) {
		const ranked = [];
		for (const element of root.querySelectorAll(COMMENT_SELECTOR)) {
			const body = element.querySelector(".markdown-body");
			if (!body) continue;
			const reactions = [];
			let score = 0;
			const buttons = element.querySelectorAll("[aria-label=\"Reactions\"] button[aria-label]");
			for (const button of buttons) {
				const reaction = parseReaction(button.getAttribute("aria-label") ?? "");
				if (!reaction) continue;
				reactions.push(`${reaction.emoji} ${reaction.count}`);
				const weight = WEIGHTS.find(([emoji]) => reaction.emoji.startsWith(emoji))?.[1] ?? 0;
				score += weight * reaction.count;
			}
			if (score <= 0) continue;
			const author = element.querySelector("[data-testid=\"avatar-link\"]")?.textContent?.trim();
			ranked.push({
				element,
				author: author ?? "unknown",
				body,
				reactions,
				score
			});
		}
		return ranked.sort((a, b) => b.score - a.score);
	}
	function findLoadMore(doc) {
		const timeline = doc.querySelector("[data-testid=\"issue-viewer-comments-container\"]");
		if (!timeline) return null;
		for (const button of timeline.querySelectorAll("button")) {
			if (button.closest(".markdown-body")) continue;
			if (/^load (more|previous activity)/i.test(button.textContent?.trim() ?? "")) return {
				button,
				loaded: timeline.querySelectorAll("[data-testid]").length
			};
		}
		return null;
	}
	function ensureStyles(doc) {
		if (doc.getElementById(STYLE_ID)) return;
		const style = doc.createElement("style");
		style.id = STYLE_ID;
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
  `;
		doc.head.append(style);
	}
	function createCard(comment) {
		const doc = comment.element.ownerDocument;
		const card = doc.createElement("article");
		const author = doc.createElement("strong");
		author.textContent = comment.author;
		const body = doc.implementation.createHTMLDocument().importNode(comment.body, true);
		for (const player of body.querySelectorAll("animated-image")) {
			const image = player.querySelector("img");
			player.replaceWith(...image ? [image] : []);
		}
		for (const node of body.querySelectorAll("button, clipboard-copy")) node.remove();
		for (const node of [body, ...body.querySelectorAll("[id], [data-testid]")]) {
			node.removeAttribute("id");
			node.removeAttribute("data-testid");
		}
		const reactions = doc.createElement("div");
		reactions.textContent = comment.reactions.join("  ");
		card.append(author, body, reactions);
		card.addEventListener("click", () => {
			const top = comment.element.getBoundingClientRect().top + window.scrollY;
			window.scrollTo({ top: top - HEADER_OFFSET });
		});
		return card;
	}
	function createPanel(doc, comments, state) {
		const panel = doc.createElement("aside");
		panel.id = PANEL_ID;
		const toggle = doc.createElement("button");
		toggle.type = "button";
		toggle.textContent = `🔍 ${comments.length}`;
		toggle.title = "Toggle popular comments (ranks only the comments loaded on the page)";
		const list = doc.createElement("div");
		list.hidden = !state.open;
		if (state.loadAll) {
			const load = doc.createElement("button");
			load.type = "button";
			load.textContent = state.loadAll.loading ? "Loading..." : "Load all comments";
			load.disabled = state.loadAll.loading;
			load.addEventListener("click", state.loadAll.onClick);
			list.append(load);
		}
		list.append(...comments.map(createCard));
		panel.append(toggle, list);
		return panel;
	}
	function installIssueInspector(doc = document) {
		let open = window.innerWidth >= AUTO_OPEN_MIN_WIDTH;
		let rendered = "";
		let timer;
		let clicked = {
			path: "",
			loaded: 0,
			times: 0
		};
		let loadingPath = "";
		let retry;
		const loadRest = () => {
			const path = window.location.pathname;
			const more = path === loadingPath ? findLoadMore(doc) : null;
			if (!more) return;
			const pending = clicked.path === path && more.loaded <= clicked.loaded;
			if (pending && retry !== void 0) return;
			if (pending && clicked.times >= MAX_CLICKS_PER_BATCH) {
				loadingPath = "";
				clicked = {
					path: "",
					loaded: 0,
					times: 0
				};
				return;
			}
			clicked = {
				path,
				loaded: more.loaded,
				times: pending ? clicked.times + 1 : 1
			};
			window.clearTimeout(retry);
			retry = window.setTimeout(() => {
				retry = void 0;
				schedule();
			}, RETRY_MS);
			more.button.click();
		};
		const render = () => {
			loadRest();
			const path = window.location.pathname;
			const onIssue = isIssuePath(path);
			const comments = onIssue ? rankComments(doc) : [];
			const more = onIssue && findLoadMore(doc) !== null;
			const loading = path === loadingPath;
			const signature = comments.length || more ? JSON.stringify([
				path,
				more && { loading },
				comments.map((c) => [c.element.dataset.testid, c.reactions])
			]) : "";
			const panel = doc.getElementById(PANEL_ID);
			if (signature === rendered && Boolean(panel) === Boolean(signature)) return;
			rendered = signature;
			panel?.remove();
			if (!signature) return;
			ensureStyles(doc);
			const onClick = () => {
				loadingPath = path;
				schedule();
			};
			const next = createPanel(doc, comments, {
				open,
				loadAll: more ? {
					loading,
					onClick
				} : null
			});
			next.querySelector("button")?.addEventListener("click", () => {
				open = !open;
				next.querySelector("div").hidden = !open;
			});
			doc.body.append(next);
		};
		const schedule = () => {
			timer ??= window.setTimeout(() => {
				timer = void 0;
				render();
			}, 250);
		};
		const observer = new MutationObserver(schedule);
		observer.observe(doc.documentElement, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["aria-label"]
		});
		const unsubscribe = onNavigate(schedule, { useMutationObserverFallback: false });
		return () => {
			observer.disconnect();
			unsubscribe();
			window.clearTimeout(timer);
			window.clearTimeout(retry);
			doc.getElementById(PANEL_ID)?.remove();
		};
	}
	installIssueInspector();
})();
