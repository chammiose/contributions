const D = window.DATA, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
// My to-do list and helpers exist only in mine.js, on my own computer.
const owner = !D.public;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const name = p => p.name || p.repo.split("/")[1];
const logo = p => `<img loading="lazy" decoding="async" src="${esc(D.logos[p.repo.split("/")[0]])}" alt="${esc(name(p))}">`;
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
// Drops labels such as "[BUG]" that only matter inside the project. "Fix:" stays, because the title can mean the opposite without it.
const day = t => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const days = n => n === 0 ? "today" : n === 1 ? "1 day" : n + " days";
const title = s => { const t = s.replace(/`/g, "").replace(/^\[(BUG|DOC|ENH)\]\s*/, "").replace(/^(feat|docs|chore)(\([^)]*\))?:\s*/i, "").replace(/^fix(\([^)]*\))?:\s*/i, "Fix: "); return esc(/^[a-z]+ /.test(t) ? t[0].toUpperCase() + t.slice(1) : t); };

const oss = D.prs.filter(p => p.group === "oss");
const open = oss.filter(p => p.state === "open");

// Merged work. The project with the most merged fixes starts in the middle.
const merged = oss.filter(p => p.state === "merged"), count = {};
merged.forEach(p => count[p.repo] = (count[p.repo] || 0) + 1);
merged.sort((a, b) => count[b.repo] - count[a.repo] || b.ended.localeCompare(a.ended));
const middle = Math.floor(merged.length / 2);
const order = [...merged.slice(merged.length - middle), ...merged.slice(0, merged.length - middle)];
// How long the fixed issue had been open, when that is a year or more.
const age = p => Math.floor(Math.max(0, ...p.closes.map(i => (new Date(p.opened) - new Date(i.opened)) / 31557600000)));
const tags = p => (p.shipped ? `<em>Out in ${esc(p.shipped.tag)}</em>` : "") + (age(p) ? `<em>${age(p)}-year-old issue</em>` : "");
const deck = $(".deck");
deck.innerHTML = order.map(p => `<a class="card glass" href="${esc(p.url)}">${logo(p)}<span class="tags">${tags(p)}</span><strong>${title(p.summary || p.title)}</strong><span>${esc(name(p))}${p.approvedBy ? `, approved by ${esc(p.approvedBy)}` : ""}</span></a>`).join("");
const cards = $$(".card"), step = () => cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : 1;
const at = () => Math.round(deck.scrollLeft / step());
const go = (i, smooth = true) => deck.scrollTo({ left: Math.max(0, Math.min(cards.length - 1, i)) * step(), behavior: smooth && !calm ? "smooth" : "instant" });
const settle = () => cards.forEach((c, i) => {
  const d = Math.max(-2, Math.min(2, i - deck.scrollLeft / step())), far = Math.abs(d);
  c.style.transform = `translateY(${far * 14}px) scale(${1 - far * .07}) rotate(${d * 1.6}deg)`;
  c.style.opacity = 1 - far * .22;
});
deck.addEventListener("scroll", () => requestAnimationFrame(settle), { passive: true });
deck.addEventListener("keydown", e => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by) { e.preventDefault(); go(at() + by); } });
cards.forEach((c, i) => c.addEventListener("click", e => {
  if (e.metaKey || e.ctrlKey) return;
  if (i !== at()) { e.preventDefault(); go(i); } else if (order[i].story) { e.preventDefault(); tell(order[i]); }
}));
// The story behind one fix. Each has its own address, such as #pull-1874, to share.
const tell = p => {
  $(".tale").innerHTML = `${logo(p)}<h2 id="story-title">${title(p.summary)}</h2><ol class="dates">${[["Sent", p.opened], ["Merged", p.ended], p.shipped && [`Out in ${p.shipped.tag}`, p.shipped.on]].filter(Boolean).map(([w, t]) => `<li><b>${esc(w)}</b>${day(t)}</li>`).join("")}</ol><dl><dt>The problem</dt><dd>${esc(p.story.problem)}</dd><dt>What I changed</dt><dd>${esc(p.story.change)}</dd><dt>The review</dt><dd>${esc(p.story.review)}</dd></dl><div class="ends"><a class="solid" href="${esc(p.url)}">See it on GitHub</a><button>Copy link</button></div>`;
  $(".tale button").onclick = e => copy(e.currentTarget, `https://${D.me}.github.io/contributions/#pull-${p.n}`);
  history.replaceState(null, "", "#pull-" + p.n); $("#story").showModal();
};
$("#story").addEventListener("close", () => history.replaceState(null, "", "#merged"));
$$("[data-step]").forEach(b => b.onclick = () => go(at() + +b.dataset.step));
const start = () => { const i = resized ? at() : middle; go(i, false); settle(); };
let resized = false; start(); resized = true;
addEventListener("resize", () => { settle(); });

// Open work, grouped by whose turn it is. Details stay hidden until a group is tapped.
const asleep = p => p.projectMerged && new Date(D.fetched) - new Date(p.projectMerged) > 90 * 864e5;
const note = p => !owner ? (p.turn === "me" ? "I am working on it" : p.approved ? "Approved" : p.heardBy ? `Talking with ${esc(p.heardBy)}` : "Waiting for a review")
  : p.turn === "me" ? esc(p.why)
  : p.move === "approve" ? `Tests need approval by ${day(p.testsExpire)}`
  : asleep(p) ? `Nothing merged there since ${day(p.projectMerged)}`
  : p.failedOnMain.length ? "Their main branch fails too" : p.approved ? "Approved" : p.heardBy ? `Back with ${esc(p.heardBy)}` : "No reply yet";
const groups = (owner ? [["me", "To fix"], ["nudge", "To nudge"], ["checks", "Checks running"], ["them", "With reviewer"]] : [["me", "Being fixed"], ["them", "With reviewers"]])
  .map(([key, label]) => ({ label, prs: open.filter(p => p.turn === key).sort((a, b) => b.quiet - a.quiet) })).filter(g => g.prs.length);
$(".groups").innerHTML = groups.map(g => `<button aria-label="${g.label}, ${g.prs.length} pull requests"><div class="glass c${g.prs.length <= 4 ? 2 : g.prs.length <= 9 ? 3 : 4}">${g.prs.slice(0, 16).map(logo).join("")}</div><b>${g.label}</b></button>`).join("");
const sheet = $("#sheet"), list = $("#sheet ul");
const message = { approve: "Hi! The test run on this pull request is waiting for a maintainer to approve it. Could someone start it when they have a moment? Thanks!", nudge: "Hi! Just checking in on this one. Is there anything you would like me to change? Thanks!" };
const copy = async (button, text) => { const was = button.textContent; try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { button.textContent = "Could not copy"; } setTimeout(() => button.textContent = was, 1600); };
const row = (p, say, side) => `<li><a href="${esc(p.url)}">${logo(p)}<div><strong>${title(p.title)}</strong><span>${say(p)}</span></div><time>${side(p)}</time></a></li>`;
const openSheet = (label, prs, from, say = note, side = p => days(p.quiet)) => {
  $("#sheet-title").textContent = label;
  list.innerHTML = prs.map(p => row(p, say, side)).join("");
  if (owner) prs.forEach((p, i) => { if (!message[p.move] || say !== note) return; const b = document.createElement("button"); b.className = "copy"; b.textContent = "Copy message"; b.onclick = () => copy(b, message[p.move]); list.children[i].append(b); });
  sheet.showModal(); list.scrollTop = 0;
  const f = from.getBoundingClientRect(), s = sheet.getBoundingClientRect();
  sheet.style.transformOrigin = `${f.left + f.width / 2 - innerWidth / 2 + s.width / 2}px ${f.top + f.height / 2 - innerHeight / 2 + s.height / 2}px`;
};
$$(".groups button").forEach((b, i) => b.onclick = () => openSheet(groups[i].label, groups[i].prs, b));
$$("dialog").forEach(d => { d.querySelector(".round").onclick = () => d.close(); d.addEventListener("click", e => { if (e.target === d) d.close(); }); });

let mood = 0;
const show = view => {
  document.body.dataset.view = view; mood = { merged: 0, open: 1, dashboard: .5, activity: .8 }[view];
  $$(".view").forEach(v => v.hidden = v.id !== view);
  $$("[data-go]").forEach(b => b.setAttribute("aria-pressed", b.dataset.go === view));
  if (view === "merged") start();
  if (view === "activity") $(".months").scrollLeft = 9999;
};
const visit = view => { history.replaceState(null, "", "#" + view); show(view); };
$$("[data-go]").forEach(b => b.onclick = () => visit(b.dataset.go));

// Dashboard, left: what to do next, most urgent first.
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const first = (prs, key) => prs.map(p => p[key]).sort()[0];
const moves = [
  ["reply", n => `Reply to ${plural(n, "reviewer")}`, p => `Longest wait ${days(p[0].quiet)}`],
  ["approve", n => `Ask ${plural(n, "project")} to run my tests`, p => `First request runs out ${day(first(p, "testsExpire"))}`],
  ["fix", n => `Fix ${plural(n, "pull request")}`, p => `Longest wait ${days(p[0].quiet)}`],
  ["bots", n => `Answer bot comments`, p => plural(p.reduce((n, x) => n + x.botComments, 0), "comment")],
  ["nudge", n => `Nudge ${plural(n, "project")}`, p => `Longest wait ${days(p[0].quiet)}`],
].map(([key, label, sub]) => { const prs = open.filter(p => p.move === key).sort((a, b) => key === "approve" ? a.testsExpire.localeCompare(b.testsExpire) : b.quiet - a.quiet); return prs.length && { prs, label: label(prs.length), sub: sub(prs) }; }).filter(Boolean);
$(".moves ul").innerHTML = moves.length ? moves.map(m => `<li><button><span><b>${m.label}</b><small>${m.sub}</small></span><span class="stack">${m.prs.slice(0, 4).map(logo).join("")}</span></button></li>`).join("") : "<li>Nothing needs you today.</li>";
$$(".moves button").forEach((b, i) => b.onclick = () => openSheet(moves[i].label, moves[i].prs, b));

// Right: how the open-source work stands, and what happened lately.
const closed = oss.filter(p => p.state === "closed").sort((a, b) => b.ended.localeCompare(a.ended));
$(".split").innerHTML = [[merged, "merged"], [open, "in review"], [closed, "closed"]].map(([l, w]) => `<button style="--n:${l.length}"><b>${l.length}</b><span>${w}</span></button>`).join("");
const [toMerged, toOpen, toClosed] = $$(".split button");
toMerged.onclick = () => visit("merged"); toOpen.onclick = () => visit("open");
toClosed.onclick = () => openSheet("Closed without merging", closed, toClosed, p => esc(p.because || name(p)), p => day(p.ended));
const out = {};
merged.filter(p => p.shipped).forEach(p => (out[p.shipped.url] ||= { on: p.shipped.on, url: p.shipped.url, what: `${name(p)} ${p.shipped.tag} is out`, n: 0 }).n++);
const sent = {};
oss.forEach(p => { const s = sent[p.repo + p.opened.slice(0, 10)] ||= { on: p.opened, url: p.url, to: name(p), n: 0 }; s.n++; if (p.opened > s.on) s.on = p.opened; });
const lately = [
  ...Object.values(out).map(o => ({ ...o, what: `${o.what} with ${o.n === 1 ? "my fix" : o.n + " of my fixes"}` })),
  ...merged.map(p => ({ on: p.ended, url: p.url, what: `${name(p)} merged my fix` })),
  ...closed.map(p => ({ on: p.ended, url: p.url, what: `${name(p)} closed a pull request` })),
  ...open.filter(p => p.heard).map(p => ({ on: p.heard, url: p.url, what: `${p.heardBy} replied on ${name(p)}` })),
  ...Object.values(sent).map(s => ({ ...s, what: `Sent ${s.to} ${s.n === 1 ? "a pull request" : s.n + " pull requests"}` })),
].map(e => ({ ...e, on: new Date(e.on).toISOString() })).sort((a, b) => b.on.localeCompare(a.on));
// Anything that happened after the copy of the page this browser last saw gets a dot.
let seen = null; try { seen = localStorage.seen; localStorage.seen = new Date(D.fetched).toISOString(); } catch {}
const fresh = seen ? lately.filter(e => e.on > seen) : [];
$(".work ul").innerHTML = lately.slice(0, Math.min(8, Math.max(6, fresh.length))).map(e => `<li><a href="${esc(e.url)}"${fresh.includes(e) ? ' class="new"' : ""}><span>${esc(e.what)}</span><small>${day(e.on)}</small></a></li>`).join("");
$(".fresh").hidden = !fresh.length; $(".fresh").textContent = `${fresh.length} new since ${seen ? day(seen) : ""}`;

// Own projects: the one with the most issues gets the big panel.
const since = t => { const n = Math.floor((new Date(D.fetched) - new Date(t)) / 864e5); return n ? days(n) + " ago" : "today"; };
const repos = [...D.repos].sort((a, b) => b.issues.open + b.issues.done - a.issues.open - a.issues.done || b.pushed.localeCompare(a.pushed));
const top1 = repos[0], stuck = D.prs.filter(p => p.repo === `${D.me}/${top1.name}` && p.state === "open");
const left = top1.milestones.filter(m => m.open);
$(".main").innerHTML = `<h2><a href="${esc(top1.url)}">${esc(top1.name)}</a></h2><p>${esc(top1.about || "")}</p>
  <div class="miles">${top1.milestones.map(m => `<a href="${esc(m.url)}" title="${esc(m.title)}: ${m.done} of ${m.done + m.open} done" aria-label="${esc(m.title)}: ${m.done} of ${m.done + m.open} done" style="--n:${m.done + m.open};--done:${m.done / (m.done + m.open) * 100}%"><i></i></a>`).join("")}</div>
  <div class="pair"><span>${top1.issues.done} of ${top1.issues.done + top1.issues.open} issues done</span><span>${left.length ? `Left: ${esc(left.map(m => m.title).join(", "))}` : ""}</span></div>
  ${top1.openIssues.length ? `<h3>Still to do</h3><ul class="stuck">${top1.openIssues.map(i => `<li><a href="${esc(i.url)}"><span>${title(i.title)}</span></a></li>`).join("")}</ul>` : ""}
  ${stuck.length ? "<h3>Stuck pull requests</h3>" : ""}<ul class="stuck">${stuck.map(p => `<li><a href="${esc(p.url)}"><span>${title(p.title)}</span><small>${esc(p.why)}</small></a></li>`).join("")}</ul>`;
const team = {};
D.prs.filter(p => p.group === "team").forEach(p => { const t = team[p.repo] ||= { n: 0, last: "" }; if (p.state === "merged") t.n++; if ((p.ended || p.opened) > t.last) t.last = p.ended || p.opened; });
$(".more ul").innerHTML = repos.slice(1).map(x => `<li><a href="${esc(x.url)}"><div><b>${esc(x.name)}</b><p>${esc(x.about || "")}</p></div><small>${since(x.pushed)}</small></a></li>`).join("");
$(".more").insertAdjacentHTML("beforeend", `<h3>With a team</h3><ul>${Object.entries(team).map(([repo, t]) => `<li><a href="https://github.com/${esc(repo)}"><div><b>${esc(repo.split("/")[1])}</b><p>${t.n} of my pull requests merged</p></div><small>${since(t.last)}</small></a></li>`).join("")}</ul>`);
$(".stamp").textContent = `Updated ${day(D.fetched)}, ${new Date(D.fetched).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;

const list3 = l => [...new Set(l.map(name))].join(", ");
// Dates to remember: test requests that run out, and the fixed dates from settings.json.
const expiring = {};
open.filter(p => p.testsExpire).forEach(p => (expiring[p.testsExpire.slice(0, 10)] ||= []).push(p));
const soon = [...Object.entries(expiring).map(([, l]) => ({ on: l[0].testsExpire, what: `Test requests run out: ${list3(l)}`, prs: l })), ...(D.dates || [])]
  .filter(x => new Date(x.on) > new Date()).sort((a, b) => a.on.localeCompare(b.on));
const near = [...soon.filter(x => x.prs).slice(0, 2), ...soon.filter(x => !x.prs).slice(0, 3)];
$(".soon ol").innerHTML = near.map(x => `<li><a href="${esc(x.url || x.prs[0].url)}"><b>${day(x.on)}</b><small>${esc(x.what)}</small></a></li>`).join("");
$(".soon").hidden = !near.length || !owner;
$(".moves").hidden = !owner;
$(".work").classList.toggle("wide", !owner);

// Private projects: names only, no links.
$(".private ul").innerHTML = D.private.map(n => `<li>${esc(n)}</li>`).join("");
$(".private").hidden = !D.private.length;

// Activity: the green squares from my public GitHub profile.
const iso = t => t.toISOString().slice(0, 10), utc = s => new Date(s + "T00:00:00Z");
const long = s => utc(s).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const total = D.squares.reduce((n, d) => n + d[1], 0);
$(".year h2").textContent = `${total.toLocaleString("en-GB")} contributions in a year`;
const happened = {};
D.prs.forEach(p => { (happened[p.opened.slice(0, 10)] ||= { opened: 0, merged: 0 }).opened++; if (p.state === "merged") (happened[p.ended.slice(0, 10)] ||= { opened: 0, merged: 0 }).merged++; });
let column = 1, month = "";
$(".squares").innerHTML = D.squares.map(([date, n, level], i) => {
  const d = utc(date), week = d.getUTCDay(); if (i && week === 0) column++;
  const m = d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
  // A month that starts within the last day or two of the year shown has no room for its name.
  const next = D.squares[i + 21] && utc(D.squares[i + 21][0]).getUTCMonth() === d.getUTCMonth();
  const label = week === 0 && m !== month && (month = m) && (i || next) ? `<span style="grid-column:${column}">${m}</span>` : "";
  const h = happened[date], tip = `${long(date)}: ${n || "no"} contribution${n === 1 ? "" : "s"}${h ? `\n${plural(h.opened, "pull request")} opened, ${h.merged} merged` : ""}`;
  return `${label}<a class="l${level}" tabindex="${n ? 0 : -1}" style="grid-area:${week + 2}/${column}" href="https://github.com/${esc(D.me)}?tab=overview&from=${date}&to=${date}" data-tip="${esc(tip)}" aria-label="${esc(tip)}"></a>`;
}).join("");

// Activity: commits or pull requests a week, split by whose project it is.
const kinds = [["own", "in my projects"], ["oss", "in open source"], ["team", "with a team"]];
const monday = s => { const d = utc(s); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return iso(d); };
const perDay = { commits: D.commits, prs: {} };
D.prs.forEach(p => { const d = perDay.prs[p.opened.slice(0, 10)] ||= {}; d[p.group] = (d[p.group] || 0) + 1; });
const weeks = []; for (let d = utc(monday(D.fetched.slice(0, 10))); weeks.length < 26; d.setUTCDate(d.getUTCDate() - 7)) weeks.unshift(iso(d));
const drawWeeks = what => {
  const sums = Object.fromEntries(weeks.map(w => [w, { own: 0, oss: 0, team: 0 }]));
  Object.entries(perDay[what]).forEach(([date, by]) => { const w = sums[monday(date)]; if (w) for (const k in by) w[k] += by[k]; });
  const all = w => w.own + w.oss + w.team, most = Math.max(...Object.values(sums).map(all), 1);
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find(s => most / s <= 4) || 1000, top = Math.ceil(most / step) * step;
  const noun = what === "commits" ? "public commit" : "pull request";
  $(".weeks h2").textContent = `${Object.values(sums).reduce((n, w) => n + all(w), 0)} ${noun}s in 26 weeks`;
  let seen = "";
  $(".chart").innerHTML = Array.from({ length: top / step + 1 }, (_, i) => `<div class="grid" style="bottom:${i * step / top * 100}%"><span>${i * step}</span></div>`).join("") +
    `<div class="bars">${weeks.map((w, i) => {
      const s = sums[w], m = utc(w).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }), label = m !== seen && i < 25 ? `<em>${seen = m}</em>` : "";
      const tip = `Week of ${long(w)}: ${plural(all(s), noun)}${kinds.filter(([k]) => s[k]).map(([k, l]) => `\n${s[k]} ${l}`).join("")}`;
      return `<button data-tip="${esc(tip)}" aria-label="${esc(tip)}">${[...kinds].reverse().filter(([k]) => s[k]).map(([k]) => `<i class="${k}" style="height:max(3px,calc(${s[k] / top * 100}% - 2px))"></i>`).join("")}${label}</button>`;
    }).join("")}</div>`;
  $$("[data-count]").forEach(b => b.setAttribute("aria-pressed", b.dataset.count === what));
};
$$("[data-count]").forEach(b => b.onclick = () => drawWeeks(b.dataset.count)); drawWeeks("commits");

// Activity: firsts, and every project I have sent work to.
const byEnd = merged.slice().sort((a, b) => a.ended.localeCompare(b.ended)), released = merged.filter(p => p.shipped).sort((a, b) => a.shipped.on.localeCompare(b.shipped.on))[0];
const allMerged = D.prs.filter(p => p.state === "merged").sort((a, b) => a.ended.localeCompare(b.ended)), hundred = Math.floor(allMerged.length / 100) * 100;
const firsts = [
  [D.prs[0].opened, "First pull request", D.prs[0].url, D.prs[0].repo.split("/")[1]],
  [oss[0].opened, "First one to open source", oss[0].url, name(oss[0])],
  byEnd[0] && [byEnd[0].ended, "First fix merged", byEnd[0].url, name(byEnd[0])],
  released && [released.shipped.on, "First fix in a release", released.shipped.url, `${name(released)} ${released.shipped.tag}`],
  hundred && [allMerged[hundred - 1].ended, `${hundred}th merge, own work included`, allMerged[hundred - 1].url, allMerged[hundred - 1].repo.split("/")[1]],
].filter(Boolean).sort((a, b) => a[0].localeCompare(b[0]));
$(".firsts ol").innerHTML = firsts.map(([on, what, url, where]) => `<li><a href="${esc(url)}"><b>${esc(what)}</b><small>${esc(where)}, ${day(on)}</small></a></li>`).join("");
const places = {};
oss.forEach(p => (places[p.repo] ||= []).push(p));
const states = l => [["merged", "merged"], ["open", "in review"], ["closed", "closed"]].map(([s, w]) => [l.filter(p => p.state === s).length, w]).filter(x => x[0]).map(x => x.join(" ")).join(", ");
const rank = l => l.filter(p => p.state === "merged").length * 100 + l.filter(p => p.state === "open").length * 10 + l.length;
const placeList = Object.values(places).sort((a, b) => rank(b) - rank(a));
$(".projects h2").textContent = `${placeList.length} projects`;
$(".projects div").innerHTML = placeList.map(l => `<button>${logo(l[0])}<span><b>${esc(name(l[0]))}</b><small>${states(l)}</small></span></button>`).join("");
const state = p => p.state === "open" ? note(p) : p.state === "merged" ? "Merged" : esc(p.because || "Closed");
// Each project has its own address, such as #project-uproot, to send to that project's mentors.
const slug = l => "#project-" + l[0].repo.split("/")[1].toLowerCase();
const openProject = (l, from) => {
  openSheet(name(l[0]), l, from, state, p => day(p.ended || p.opened));
  const li = document.createElement("li"), b = document.createElement("button");
  b.className = "copy share"; b.textContent = "Copy link to this list"; b.onclick = () => copy(b, `https://${D.me}.github.io/contributions/${slug(l)}`);
  li.append(b); list.append(li); history.replaceState(null, "", slug(l));
};
sheet.addEventListener("close", () => { if (location.hash.startsWith("#project-")) history.replaceState(null, "", "#activity"); });
$$(".projects button").forEach((b, i) => b.onclick = () => openProject(placeList[i], b));

// One small label for squares and bars, on hover, focus or tap.
const tip = $(".tip");
const showTip = e => { const t = e.target.closest?.("[data-tip]"); tip.hidden = !t; if (!t) return; tip.textContent = t.dataset.tip; const r = t.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight; tip.style.transform = `translate(${Math.max(10, Math.min(innerWidth - w - 10, r.left + r.width / 2 - w / 2))}px,${Math.max(10, (t.querySelector("i") || t).getBoundingClientRect().top - h - 8)}px)`; };
["pointerover", "focusin"].forEach(k => addEventListener(k, showTip));
addEventListener("scroll", () => tip.hidden = true, true);
// On a touch screen the first tap on a square shows its label instead of leaving the page.
$(".squares").addEventListener("click", e => { if (matchMedia("(hover:none)").matches) e.preventDefault(); });

// Search everything, from the button or with "/".
const finder = $("#search"), input = $("#search input"), found = $("#search ul");
const everything = [...D.prs].reverse().map(p => ({ p, text: `${p.repo} ${name(p)} #${p.n} ${p.title} ${p.summary || ""} ${p.state}`.toLowerCase() }));
const search = () => { const q = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const hits = q.length ? everything.filter(x => q.every(w => x.text.includes(w))) : [];
  found.innerHTML = hits.slice(0, 40).map(({ p }) => row(p, p => `${esc(name(p))} #${p.n}, ${p.state === "open" ? "in review" : p.state}`, p => day(p.ended || p.opened))).join("") || (q.length ? "<li class=\"none\">Nothing found. Try a project name.</li>" : ""); };
input.oninput = search;
const find = () => { if (document.querySelector("dialog[open]")) return; input.value = ""; search(); finder.showModal(); input.focus(); };
$(".find").onclick = find;
addEventListener("keydown", e => { if (e.key === "/" && !/INPUT/.test(e.target.tagName)) { e.preventDefault(); find(); } });

// The merged work as plain lines, for an application or a CV.
$(".copy-list").onclick = e => copy(e.currentTarget, merged.map(p => `${name(p)}: ${p.summary || p.title}${p.shipped ? ` Released in ${p.shipped.tag}.` : ""} ${p.url}`).join("\n"));

// One printed page for an application. It uses only what visitors can already see.
const own = repos.filter(x => x.about);
$("#paper").innerHTML = `<h1>Tirth</h1><p>Open-source work, ${new Date(D.fetched).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}<br>github.com/${esc(D.me)}<br>${esc(D.me)}.github.io/contributions</p>
  <h2>Merged</h2><ul>${merged.map(p => `<li><b>${title(p.summary || p.title)}</b><br>${esc(name(p))} <a href="${esc(p.url)}">#${p.n}</a>${p.approvedBy ? `, approved by ${esc(p.approvedBy)}` : ""}, merged ${day(p.ended)}${p.shipped ? `, released in ${esc(p.shipped.tag)}` : ""}</li>`).join("")}</ul>
  <h2>In review</h2><p>${open.slice().sort((a, b) => name(a).localeCompare(name(b))).map(p => `${esc(name(p))} <a href="${esc(p.url)}">#${p.n}</a>`).join(", ")}</p>
  <h2>My projects</h2><ul>${own.map(x => `<li><b><a href="${esc(x.url)}">${esc(x.name)}</a></b>: ${esc(x.about)}${x.issues.done ? `. ${x.issues.done} of ${x.issues.done + x.issues.open} issues done` : ""}</li>`).join("")}</ul>`;
$(".print").onclick = () => { const was = document.title; document.title = "Tirth, open-source work"; print(); document.title = was; };

const asked = location.hash.startsWith("#project-") && placeList.findIndex(l => slug(l) === location.hash);
if (asked !== false && asked >= 0) { show("activity"); openProject(placeList[asked], $(".projects")); }
const shared = location.hash.startsWith("#pull-") && order.findIndex(p => "#pull-" + p.n === location.hash);
if (shared !== false && shared >= 0) { go(shared, false); settle(); if (order[shared].story) tell(order[shared]); }
if (["#open", "#dashboard", "#activity"].includes(location.hash)) show(location.hash.slice(1));

// Background: a slow, soft gradient. Without WebGL the CSS gradient stays.
(() => {
  const c = $("#sky"), gl = c.getContext("webgl", { antialias: false, powerPreference: "low-power" });
  if (!gl) return c.remove();
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); };
  const prog = gl.createProgram();
  make(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}");
  make(gl.FRAGMENT_SHADER, `precision highp float;uniform vec2 r;uniform float t,m,d;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
void main(){vec2 u=gl_FragCoord.xy/r,q=vec2(u.x*min(r.x/r.y,1.6),u.y)*.8;
float a=n(q+vec2(t*.05,-t*.03)),b=n(q*1.05+a*.7+vec2(-t*.04,t*.05)),y=u.y+(b-.5)*.6;
vec3 cream=vec3(1.,.925,.84),apricot=vec3(1.,.72,.50),coral=vec3(.965,.545,.49),mist=mix(vec3(.60,.76,.81),vec3(.50,.74,.72),m);
apricot=mix(apricot,vec3(1.,.80,.56),m);coral=mix(coral,vec3(.93,.66,.56),m);
cream=mix(cream,vec3(.155,.095,.125),d);apricot=mix(apricot,vec3(.30,.135,.13),d);coral=mix(coral,vec3(.36,.15,.17),d);mist=mix(mist,vec3(.07,.15,.19),d);
vec3 k=mix(mist,coral,smoothstep(-.22,.40,y));k=mix(k,apricot,smoothstep(.22,.60,y));k=mix(k,cream,smoothstep(.52,1.02,y));
k=mix(k,cream,.35*smoothstep(.55,.9,a));
k+=(h(gl_FragCoord.xy)-.5)*.022;gl_FragColor=vec4(k,1.);}`);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return c.remove();
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "p"); gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
  const night = matchMedia("(prefers-color-scheme:dark)");
  const [r, t, m, d] = ["r", "t", "m", "d"].map(k => gl.getUniformLocation(prog, k));
  let tint = mood, last = 0;
  const size = () => { c.width = innerWidth; c.height = innerHeight; gl.viewport(0, 0, c.width, c.height); };
  const draw = now => { tint += (mood - tint) * (calm ? 1 : .06); gl.uniform2f(r, c.width, c.height); gl.uniform1f(t, calm ? 8 : 8 + now / 1000); gl.uniform1f(m, tint); gl.uniform1f(d, night.matches ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const loop = now => { if (now - last > 30) { last = now; draw(now); } requestAnimationFrame(loop); };
  night.addEventListener("change", () => draw(last));
  size(); addEventListener("resize", () => { size(); draw(last); });
  draw(0); if (!calm) requestAnimationFrame(loop); else $$("[data-go]").forEach(b => b.addEventListener("click", () => draw(0)));
})();
