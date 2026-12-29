/* Site search. Loaded by site.js the first time a visitor opens it.
   The index is built in the browser from the registered topic and lab pages, so there is no build step. */

const MIN_QUERY = 2;
const MAX_RESULTS = 20;
const MAX_PER_PAGE = 4;
const SNIPPET_LENGTH = 170;

const IGNORED = "script, style, svg, pre.mermaid, .pager, .breadcrumb";
const BLOCKS = "p, li, h1, h2, h3, h4, th, td, dt, dd, div, pre, summary, figcaption, .code-label";

let dialog;
let input;
let status;
let list;
let index;
let failedPages = 0;

function cleanText(element) {
  return element.textContent.replace(/\s+/g, " ").trim();
}

function pageEntries(html, page) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll(IGNORED).forEach((element) => element.remove());
  // Without separators, "<h3>Input</h3><p>How" would be indexed as "InputHow".
  doc.querySelectorAll(BLOCKS).forEach((element) => element.append(" "));

  const h1 = doc.querySelector("h1");
  const title = h1 ? cleanText(h1) : page.label;
  const hero = doc.querySelector("header.hero");
  const subtitle = hero && hero.querySelector(".subtitle");
  const entries = [{ page, title, heading: "", text: subtitle ? cleanText(subtitle) : "", href: page.href }];

  doc.querySelectorAll("main section[id]").forEach((section) => {
    const h2 = section.querySelector("h2");
    const heading = h2 ? cleanText(h2) : "";
    if (h2) h2.remove();
    entries.push({ page, title, heading, text: cleanText(section), href: `${page.href}#${section.id}` });
  });

  return entries.map((entry) => ({
    ...entry,
    titleLower: entry.title.toLowerCase(),
    headingLower: entry.heading.toLowerCase(),
    textLower: entry.text.toLowerCase()
  }));
}

async function buildIndex(pages) {
  const results = await Promise.allSettled(pages.map(async (page) => {
    const response = await fetch(page.href);
    if (!response.ok) throw new Error(`${page.href}: ${response.status}`);
    return pageEntries(await response.text(), page);
  }));
  failedPages = results.filter((result) => result.status === "rejected").length;
  return results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
}

function fieldScore(text, term, weight) {
  const at = text.indexOf(term);
  if (at < 0) return 0;
  const startsWord = at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]);
  return startsWord ? weight * 2 : weight;
}

function scoreEntry(entry, terms, phrase) {
  let score = 0;
  for (const term of terms) {
    // The page title counts fully only for the page's own entry, so it ranks above its sections.
    const termScore = fieldScore(entry.titleLower, term, entry.heading ? 1 : 12)
      + fieldScore(entry.headingLower, term, 8)
      + fieldScore(entry.textLower, term, 2);
    if (!termScore) return 0;
    score += termScore;
  }
  // A section that matches on nothing but its page title adds noise.
  if (entry.heading && !terms.some((term) => entry.headingLower.includes(term) || entry.textLower.includes(term))) return 0;
  if (terms.length > 1) {
    if (entry.titleLower.includes(phrase) && !entry.heading) score += 20;
    if (entry.headingLower.includes(phrase)) score += 16;
    if (entry.textLower.includes(phrase)) score += 6;
  }
  return score;
}

function findMatches(query) {
  const phrase = query.toLowerCase().replace(/\s+/g, " ").trim();
  const terms = [...new Set(phrase.split(" "))];
  const perPage = new Map();
  const matches = index
    .map((entry) => ({ entry, score: scoreEntry(entry, terms, phrase) }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .filter(({ entry }) => {
      const count = (perPage.get(entry.page) || 0) + 1;
      perPage.set(entry.page, count);
      return count <= MAX_PER_PAGE;
    });
  return { terms, matches };
}

function appendHighlighted(parent, text, terms) {
  const pattern = terms
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  text.split(new RegExp(`(${pattern})`, "gi")).forEach((part, i) => {
    if (i % 2) {
      const mark = document.createElement("mark");
      mark.textContent = part;
      parent.append(mark);
    } else if (part) {
      parent.append(part);
    }
  });
}

function snippet(entry, terms) {
  const positions = terms.map((term) => entry.textLower.indexOf(term)).filter((at) => at >= 0);
  const first = positions.length ? Math.min(...positions) : 0;
  let start = Math.max(0, first - 50);
  if (start > 0) start = entry.text.indexOf(" ", start) + 1;
  let end = start + SNIPPET_LENGTH;
  const lastSpace = entry.text.lastIndexOf(" ", end);
  if (end < entry.text.length && lastSpace > start + SNIPPET_LENGTH / 2) end = lastSpace;
  return `${start > 0 ? "… " : ""}${entry.text.slice(start, end).trim()}${end < entry.text.length ? " …" : ""}`;
}

function resultItem({ entry }, terms) {
  const link = document.createElement("a");
  link.href = entry.href;

  const heading = document.createElement("strong");
  appendHighlighted(heading, entry.heading || entry.title, terms);

  const where = document.createElement("small");
  where.textContent = entry.heading ? `${entry.page.kind} · ${entry.title}` : entry.page.kind;

  const text = document.createElement("span");
  appendHighlighted(text, snippet(entry, terms), terms);

  link.append(heading, where, text);
  const item = document.createElement("li");
  item.append(link);
  return item;
}

function render() {
  const query = input.value.trim();
  list.replaceChildren();

  if (query.length < MIN_QUERY) {
    status.textContent = "Type at least 2 characters to search topics and labs.";
    return;
  }
  if (!index) {
    status.textContent = "Loading pages…";
    return;
  }
  if (!index.length) {
    status.textContent = "Search is unavailable because the pages could not be loaded. Close search and try again.";
    return;
  }

  const { terms, matches } = findMatches(query);
  const shown = matches.slice(0, MAX_RESULTS);
  list.append(...shown.map((match) => resultItem(match, terms)));
  list.scrollTop = 0;

  const skipped = failedPages ? ` ${failedPages} page(s) could not be searched.` : "";
  if (!shown.length) status.textContent = `No results for "${query}". Try fewer or different words.${skipped}`;
  else if (shown.length < matches.length) status.textContent = `Top ${shown.length} of ${matches.length} results.${skipped}`;
  else status.textContent = `${shown.length} result${shown.length === 1 ? "" : "s"}.${skipped}`;
}

function handleKeys(event) {
  // Browsers use the first Escape to clear a search field; close right away instead.
  if (event.key === "Escape" && !event.isComposing) {
    event.preventDefault();
    dialog.close();
    return;
  }
  const links = [...list.querySelectorAll("a")];
  if (!links.length) return;
  const current = links.indexOf(document.activeElement);

  if (event.key === "ArrowDown") {
    event.preventDefault();
    links[Math.min(current + 1, links.length - 1)].focus();
  } else if (event.key === "ArrowUp" && current >= 0) {
    event.preventDefault();
    (current ? links[current - 1] : input).focus();
  } else if (event.key === "Enter" && document.activeElement === input && !event.isComposing) {
    event.preventDefault();
    links[0].click();
  }
}

function createDialog() {
  dialog = document.createElement("dialog");
  dialog.className = "site-search";
  dialog.setAttribute("aria-label", "Search this workshop");
  dialog.innerHTML = `
    <div class="search-panel">
      <div class="search-bar">
        <input type="search" aria-label="Search topics and labs" placeholder="Search topics and labs" autocomplete="off" spellcheck="false" />
        <button type="button" class="search-close">Close</button>
      </div>
      <p class="search-status" role="status"></p>
      <ul class="search-results"></ul>
    </div>`;
  document.body.append(dialog);

  input = dialog.querySelector("input");
  status = dialog.querySelector(".search-status");
  list = dialog.querySelector(".search-results");

  input.addEventListener("input", render);
  dialog.addEventListener("keydown", handleKeys);
  dialog.querySelector(".search-close").addEventListener("click", () => dialog.close());
  // The panel covers the dialog, so a click on the dialog itself is a click on the backdrop.
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  // Results on the current page only change the hash, so the dialog has to close itself.
  list.addEventListener("click", (event) => {
    if (event.target.closest("a") && !event.ctrlKey && !event.metaKey && !event.shiftKey) dialog.close();
  });
}

export async function openSearch(pages) {
  if (!dialog) createDialog();
  if (!dialog.open) dialog.showModal();
  input.focus();
  input.select();
  render();

  if (!index || !index.length || failedPages) {
    index = await buildIndex(pages);
    render();
  }
}
