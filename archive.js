"use strict";

const ui = {
  currentList: document.querySelector("#current-list"),
  currentEmpty: document.querySelector("#current-empty"),
  currentTemplate: document.querySelector("#current-template"),
  introImage: document.querySelector("#intro-image"),
  featureStage: document.querySelector("#feature-stage"),
  featureCover: document.querySelector("#feature-cover"),
  featureCaption: document.querySelector("#feature-caption"),
  featureTitle: document.querySelector("#feature-title"),
  featureCategory: document.querySelector("#feature-category"),
  notice: document.querySelector("#sample-notice"),
  categories: document.querySelector("#categories"),
  archiveOrigin: document.querySelector("#archive-origin"),
  archivePeriods: document.querySelector("#archive-periods"),
  year: document.querySelector("#year"),
  pastButton: document.querySelector("#past-button"),
  count: document.querySelector("#result-count"),
  message: document.querySelector("#archive-message"),
  records: document.querySelector("#records"),
  recordTemplate: document.querySelector("#record-template"),
  annualYear: document.querySelector("#annual-year"),
  annualTotal: document.querySelector("#annual-total"),
  totalValue: document.querySelector("#total-value"),
  breakdown: document.querySelector("#annual-breakdown"),
  annualUnavailable: document.querySelector("#annual-unavailable"),
};

const siteRoot = new URL("./", document.currentScript.src);
const assetRoot = new URL("assets/", siteRoot);
const locale = document.documentElement.lang;
const copy = archiveLocales[locale];
const scoreFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const spokenDate = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });
const archiveStartYear = "2026";
const googleBookRequests = new Map();
const rakutenEditions = new Map();

function isText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function readWork(work, label, categories) {
  if (!work || !categories.has(work.category) || !isText(work.title)) {
    throw new Error(label + copy.error.work);
  }
  if (work.note !== undefined && !isText(work.note)) throw new Error(label + copy.error.note);
  if (work.lang !== undefined && !isText(work.lang)) throw new Error(label + copy.error.lang);
  if (work.example !== undefined && typeof work.example !== "boolean") {
    throw new Error(label + copy.error.example);
  }
  const isbns = [work.googleBooksIsbn, work.rakutenBooksIsbn];
  if (isbns.some(isbn => isbn !== undefined && (typeof isbn !== "string" || !/^[0-9]{13}$/.test(isbn)))) {
    throw new Error(label + copy.error.cover);
  }
  if (work.cover === undefined) return work;
  if (!isText(work.cover)) throw new Error(label + copy.error.cover);

  let cover;
  try {
    cover = new URL(work.cover, siteRoot);
  } catch {
    throw new Error(label + copy.error.cover);
  }
  if (!cover.href.startsWith(assetRoot.href)) throw new Error(label + copy.error.coverRoot);
  return { ...work, cover: cover.href };
}

function readRecord(work, label, categories) {
  const record = readWork(work, label, categories);
  if (record.rating !== undefined && (!Number.isFinite(record.rating) || record.rating < 0 || record.rating > 5)) {
    throw new Error(label + copy.error.rating);
  }
  return record;
}

function readArchive(data) {
  if (!data?.categories || typeof data.categories !== "object" || Array.isArray(data.categories)) {
    throw new Error(copy.error.categories);
  }

  const categories = new Map(Object.entries(data.categories));
  if (!categories.size || [...categories].some(([key, label]) => !/^[a-z][a-z0-9-]*$/.test(key) || !isText(label))) {
    throw new Error(copy.error.categoryName);
  }
  for (const [key, name] of Object.entries(copy.categoryNames)) {
    if (categories.has(key)) categories.set(key, name);
  }
  if (!Array.isArray(data.entries)) throw new Error(copy.error.entries);
  if (data.current !== undefined && !Array.isArray(data.current)) throw new Error(copy.error.current);
  if (data.past !== undefined && !Array.isArray(data.past)) throw new Error(copy.error.past);

  const entries = data.entries.map((work, index) => {
    const label = copy.entry(index + 1);
    const entry = readRecord(work, label, categories);
    if (!isDate(entry.date) || entry.note === undefined) throw new Error(label + copy.error.entry);
    return entry;
  });
  const current = (data.current ?? []).map((work, index) => readWork(work, copy.current(index + 1), categories));
  const past = (data.past ?? []).map((work, index) => {
    const label = copy.past(index + 1);
    const entry = readRecord(work, label, categories);
    if (entry.date !== undefined && !isDate(entry.date)) throw new Error(label + copy.error.date);
    if (entry.when !== undefined && !isText(entry.when)) throw new Error(label + copy.error.when);
    return entry;
  });

  const works = [...entries, ...current, ...past];
  const exampleMode = works.length > 0 && works.every((work) => work.example);
  const isVisible = (work) => exampleMode || !work.example;
  const dated = entries.filter(isVisible).sort((left, right) => right.date.localeCompare(left.date));
  const beforeStart = (entry) => entry.date.slice(0, 4) < archiveStartYear;
  return {
    categories,
    records: dated.filter((entry) => !beforeStart(entry)),
    current: current.filter(isVisible),
    past: [...past.filter(isVisible), ...dated.filter(beforeStart)],
    exampleMode,
  };
}

// All placements of the same edition share one Google Books Dynamic Links lookup.
function googleBookInfo(isbn) {
  if (googleBookRequests.has(isbn)) return googleBookRequests.get(isbn);
  const request = new Promise((resolve) => {
    const key = "ISBN:" + isbn;
    const callback = "yuyeBookInfo" + isbn;
    const script = document.createElement("script");
    let info = null;
    window[callback] = (books) => { info = books?.[key]; };
    script.onload = script.onerror = () => {
      delete window[callback];
      script.remove();
      resolve(info);
    };
    const query = new URLSearchParams({ bibkeys: key, jscmd: "viewapi", callback });
    script.src = "https://books.google.co.jp/books?" + query;
    document.head.append(script);
  });
  googleBookRequests.set(isbn, request);
  return request;
}

function bookLettering(work) {
  const lettering = document.createElement("span");
  lettering.className = "book-cover-lettering";
  setOriginalText(lettering, work.title, work.lang);
  return lettering;
}

function rakutenTemplates(isbn) {
  if (!rakutenEditions.has(isbn)) {
    const url = new URL("rakuten-books/" + isbn + ".html", assetRoot);
    const request = fetch(url).then(async response => {
      if (!response.ok) return [];
      // Only an edition file shipped with this site can supply these original snippets.
      const sheet = document.createElement("template");
      sheet.innerHTML = await response.text();
      return Array.from(sheet.content.querySelectorAll("template[data-width][data-height]"))
        .filter(option => {
          const link = option.content.firstElementChild;
          return link?.matches('a[href^="https://hb.afl.rakuten.co.jp/"]')
            && link.firstElementChild?.matches('img[src^="https://hbb.afl.rakuten.co.jp/"]');
        });
    }).catch(() => []);
    rakutenEditions.set(isbn, request);
  }
  return rakutenEditions.get(isbn);
}

async function showRakutenCover(image, work, credit) {
  const featured = image === ui.featureCover;
  const host = document.createElement("span");
  host.className = "rakuten-cover";
  host.setAttribute("role", "group");
  host.setAttribute("aria-label", work.title);
  const lettering = bookLettering(work);
  host.append(lettering);
  image.replaceWith(host);

  const options = await rakutenTemplates(work.rakutenBooksIsbn);
  if (!options.length || !host.isConnected) return;
  const shop = document.createElement("span");
  shop.className = "book-shop";
  const name = document.createElement("span");
  name.className = "book-shop-name";
  setOriginalText(name, "楽天ブックス", "ja");
  const disclosure = document.createElement("small");
  disclosure.textContent = copy.rakutenDisclosure;
  shop.append(name, " ", disclosure);
  let active;

  function showLettering() {
    host.replaceChildren(lettering);
    host.setAttribute("aria-label", work.title);
    shop.remove();
  }

  function fit(width, height) {
    // Each official image has a two-pixel margin on every side.
    const option = options.find(item => Number(item.dataset.width) + 4 <= width
      && Number(item.dataset.height) + 4 <= height);
    if (option === active) return;
    active = option;
    if (!option) {
      showLettering();
      return;
    }
    const link = option.content.firstElementChild.cloneNode(true);
    const art = link.querySelector("img");
    art.addEventListener("error", () => {
      if (link.parentNode === host) showLettering();
    }, { once: true });
    host.replaceChildren(link);
    host.setAttribute("aria-label", work.title + " · " + copy.rakutenCredit);
    credit.append(shop);
  }

  if (featured) {
    new ResizeObserver(([entry]) => fit(entry.contentRect.width, entry.contentRect.height))
      .observe(ui.featureStage);
  } else {
    const edge = image.classList.contains("record-cover") ? 132 : 68;
    fit(edge, edge);
  }
}

async function showBookCover(image, work, credit) {
  const link = document.createElement("a");
  link.className = image.className + " book-cover-link";
  link.href = "https://books.google.co.jp/books?vid=ISBN" + work.googleBooksIsbn;
  link.setAttribute("aria-label", work.title + " · Google Books");
  const lettering = bookLettering(work);
  image.replaceWith(link);
  image.className = "book-thumbnail";
  image.hidden = true;
  link.append(lettering, image);

  const info = await googleBookInfo(work.googleBooksIsbn);
  const googleBooksUrl = /^https:\/\/books\.google\.(?:com|co\.jp)\/books[/?]/;
  if (!googleBooksUrl.test(info?.thumbnail_url) || !googleBooksUrl.test(info?.info_url)) return;
  image.loading = "eager";
  image.src = info.thumbnail_url;
  try {
    await image.decode();
  } catch {
    return;
  }
  link.href = info.info_url;
  lettering.remove();
  image.hidden = false;
  if (credit) {
    const badge = new Image(62, 30);
    badge.className = "book-credit";
    badge.alt = "Powered by Google";
    badge.src = "https://books.google.com/googlebooks/images/poweredby.png";
    credit.append(badge);
  }
}

function setCover(image, work, credit) {
  if (work.rakutenBooksIsbn) {
    showRakutenCover(image, work, credit);
    return;
  }
  if (!work.cover && work.googleBooksIsbn) {
    showBookCover(image, work, credit);
    return;
  }
  if (!work.cover) {
    image.remove();
    return;
  }
  image.addEventListener("error", () => image.remove(), { once: true });
  image.src = work.cover;
  image.hidden = false;
}

function setOriginalText(node, value, lang = "zh-CN") {
  node.textContent = value;
  node.lang = lang;
}

function setWorkTitle(node, work) {
  setOriginalText(node, work.title, work.lang);
  if (!isText(work.officialUrl)) return;

  let url;
  try {
    url = new URL(work.officialUrl);
  } catch {
    return;
  }
  if (url.protocol !== "https:" || url.username || url.password) return;
  const link = document.createElement("a");
  link.href = url.href;
  link.className = "work-link";
  link.textContent = work.title;
  node.replaceChildren(link);
}

function showCurrent({ categories, current }) {
  const cards = current.map((work) => {
    const card = ui.currentTemplate.content.cloneNode(true);
    const category = card.querySelector(".current-category");
    category.textContent = categories.get(work.category);
    setWorkTitle(card.querySelector(".current-work-title"), work);

    if (work.note !== undefined) {
      const note = card.querySelector(".current-note");
      setOriginalText(note, work.note, work.lang);
      note.hidden = false;
    }

    setCover(card.querySelector(".current-cover"), work, category);
    return card;
  });

  ui.currentList.replaceChildren(...cards);
  ui.currentList.hidden = cards.length === 0;
  ui.currentEmpty.hidden = cards.length > 0;
}

function showStillLife() {
  ui.introImage.src = new URL("reading-room.webp", assetRoot).href;
  ui.introImage.hidden = false;
}

async function showFeature({ current, categories }) {
  const candidates = current.filter((work) => work.cover || work.googleBooksIsbn || work.rakutenBooksIsbn);

  while (candidates.length > 0) {
    const index = Math.floor(Math.random() * candidates.length);
    const [work] = candidates.splice(index, 1);
    if (work.rakutenBooksIsbn) {
      showRakutenCover(ui.featureCover, work, ui.featureCategory);
    } else if (work.cover) {
      ui.featureCover.src = work.cover;
      try {
        await ui.featureCover.decode();
      } catch {
        continue;
      }
    } else {
      // The opening section already credits this thumbnail in the current list.
      showBookCover(ui.featureCover, work);
    }

    setWorkTitle(ui.featureTitle, work);
    ui.featureCategory.textContent = categories.get(work.category);
    ui.introImage.hidden = true;
    ui.featureStage.hidden = false;
    ui.featureCaption.hidden = false;
    return;
  }
  showStillLife();
}

function makeRecord(entry, categories, isPast) {
  const record = ui.recordTemplate.content.cloneNode(true);
  const date = record.querySelector("time");
  const metadata = [categories.get(entry.category)];
  if (isPast) {
    date.hidden = true;
    const when = entry.when ?? entry.date?.replace(/-/g, ".");
    if (when) metadata.push(when);
  } else {
    date.dateTime = entry.date;
    date.textContent = entry.date.slice(5).replace("-", ".");
    date.setAttribute("aria-label", spokenDate.format(new Date(entry.date + "T00:00:00Z")));
  }

  const category = record.querySelector(".record-category");
  category.textContent = metadata.join(" · ");
  setWorkTitle(record.querySelector(".record-title"), entry);
  const note = record.querySelector(".record-note");
  setOriginalText(note, entry.note ?? "", entry.lang);
  note.hidden = entry.note === undefined;

  if (entry.rating !== undefined) {
    const rating = record.querySelector(".record-rating");
    rating.querySelector("strong").textContent = scoreFormat.format(entry.rating);
    rating.hidden = false;
  }

  setCover(record.querySelector(".record-cover"), entry, category);
  return record;
}

function renderAnnual(year, yearRecords, categories) {
  const counts = new Map([...categories.keys()].map((key) => [key, 0]));
  for (const record of yearRecords) counts.set(record.category, counts.get(record.category) + 1);

  ui.annualYear.textContent = copy.year(year);
  ui.totalValue.textContent = yearRecords.length;

  const rows = [...categories].map(([key, label]) => {
    const row = document.createElement("div");
    const name = document.createElement("dt");
    const count = document.createElement("dd");
    name.textContent = label;
    count.textContent = counts.get(key);
    row.append(name, count);
    return row;
  });

  ui.breakdown.replaceChildren(...rows);
  ui.annualTotal.hidden = false;
  ui.breakdown.hidden = false;
  ui.annualUnavailable.hidden = true;
}

function showTimeline({ categories, records, past }) {
  const years = [...new Set([...records.map((entry) => entry.date.slice(0, 4)), archiveStartYear])];
  const query = new URLSearchParams(location.search);
  const linkedYear = query.get("year");
  let year = years.includes(linkedYear) ? linkedYear : years[0];
  let isPast = query.get("view") === "past" || (/^\d{4}$/.test(linkedYear ?? "") && linkedYear < archiveStartYear);
  let category = categories.has(query.get("category")) ? query.get("category") : "";

  const filterButtons = [["", copy.all], ...categories].map(([key, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "filter-button";
    button.dataset.category = key;
    button.textContent = label;
    button.setAttribute("aria-controls", "records");
    button.addEventListener("click", () => {
      category = key;
      update();
      saveSelection();
    });
    return button;
  });

  const yearPrompt = new Option(copy.chooseYear, "");
  yearPrompt.disabled = true;
  yearPrompt.hidden = true;
  ui.year.add(yearPrompt);
  for (const value of years) ui.year.add(new Option(copy.year(value), value));
  ui.year.addEventListener("change", () => {
    year = ui.year.value;
    isPast = false;
    update();
    saveSelection();
  });
  ui.pastButton.addEventListener("click", () => {
    isPast = !isPast;
    update();
    saveSelection();
  });

  function saveSelection() {
    const url = new URL(location.href);
    url.searchParams.set("year", year);
    if (isPast) url.searchParams.set("view", "past");
    else url.searchParams.delete("view");
    if (category) url.searchParams.set("category", category);
    else url.searchParams.delete("category");
    history.replaceState(null, "", url);
    syncLanguageLink();
  }

  function update() {
    const yearRecords = records.filter((entry) => entry.date.startsWith(`${year}-`));
    const section = isPast ? past : yearRecords;
    const visible = category ? section.filter((entry) => entry.category === category) : section;
    for (const button of filterButtons) button.setAttribute("aria-pressed", button.dataset.category === category);
    ui.year.value = isPast ? "" : year;
    ui.pastButton.setAttribute("aria-pressed", isPast);

    ui.count.textContent = copy.count(visible.length);
    ui.records.classList.toggle("past-records", isPast);
    ui.records.setAttribute("aria-label", isPast ? copy.pastList : copy.recentList);
    ui.records.replaceChildren(...visible.map((entry) => makeRecord(entry, categories, isPast)));
    ui.records.hidden = visible.length === 0;
    ui.message.hidden = visible.length > 0;
    ui.message.textContent = copy.empty(isPast, categories.get(category), year);
    renderAnnual(year, yearRecords, categories);
  }

  ui.categories.replaceChildren(...filterButtons);
  ui.categories.hidden = false;
  ui.archivePeriods.hidden = false;
  update();
}

function showError(message) {
  showStillLife();
  ui.message.textContent = message;
  ui.message.hidden = false;
  ui.annualUnavailable.hidden = false;
}

async function start() {
  ui.archiveOrigin.textContent = copy.origin(archiveStartYear);
  if (location.protocol === "file:") {
    showError(copy.error.file);
    return;
  }

  try {
    const response = await fetch(new URL("data/archive.json", siteRoot), { cache: "no-cache" });
    if (!response.ok) throw new Error(copy.error.data);
    const archive = readArchive(await response.json());
    ui.notice.hidden = !archive.exampleMode;
    showCurrent(archive);
    showTimeline(archive);
    await showFeature(archive);
  } catch (error) {
    let detail = error.message;
    if (error instanceof SyntaxError) detail = copy.error.json;
    if (error instanceof TypeError) detail = copy.error.data;
    showError(copy.error.load(detail));
  }
}

const language = document.querySelector("#language");
const languageLink = language.querySelector("a[hreflang]");
function syncLanguageLink() {
  const alternate = new URL(languageLink.href);
  alternate.search = location.search;
  alternate.hash = location.hash;
  languageLink.href = alternate.href;
}
syncLanguageLink();
window.addEventListener("hashchange", syncLanguageLink);
document.addEventListener("click", (event) => {
  if (language.open && !language.contains(event.target)) language.open = false;
});
language.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && language.open) {
    language.open = false;
    language.querySelector("summary").focus();
  }
});

start();
