"use strict";

(() => {
  const host = document.querySelector("[data-announcement-site]");
  if (!host) return;
  const url = new URL("/announcements", host.dataset.announcementApi || "https://link-library-admin.onrender.com");
  url.searchParams.set("site", host.dataset.announcementSite);
  const list = host.querySelector(".site-announcement-items");
  const lobby = host.closest("main#lobby");
  let timer;
  let pending;

  const visible = () => !document.hidden && !lobby?.hidden;

  function render(items) {
    list.replaceChildren();
    for (const { title, body } of items) {
      const article = document.createElement("article");
      if (title) {
        const heading = document.createElement("h3");
        heading.textContent = title;
        article.append(heading);
      }
      const text = document.createElement("p");
      text.textContent = body;
      article.append(text);
      list.append(article);
    }
    host.hidden = !list.childElementCount;
  }

  async function refresh() {
    if (!visible() || pending) return;
    const controller = new AbortController();
    pending = controller;
    const timeout = setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: "omit", cache: "no-store" });
      if (!response.ok) throw Error("Fetch failed");
      const { items } = await response.json();
      if (!Array.isArray(items)) throw Error("Invalid response");
      if (pending === controller && visible()) render(items);
    } catch {
      if (pending === controller) render([]);
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {
        pending = null;
        if (visible()) timer = setTimeout(refresh, 60_000);
      }
    }
  }

  function visibilityChanged() {
    clearTimeout(timer);
    if (visible()) {
      refresh();
    } else {
      pending?.abort();
      pending = null;
      render([]);
    }
  }

  document.addEventListener("visibilitychange", visibilityChanged);
  if (lobby) new MutationObserver(visibilityChanged).observe(lobby, { attributeFilter: ["hidden"] });
  visibilityChanged();
})();
