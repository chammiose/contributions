#!/usr/bin/env python3
"""Read public GitHub data with `gh` and write data.js for the website. Stops if anything private appears.
On my own computer it writes mine.js instead, which adds my to-do list and is never published."""
import copy, json, os, re, subprocess, sys, time, urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).parent
SET = {"nudge_days": {}, "dates": [], "leave_out": os.environ.get("LEAVE_OUT", "").split()} | json.loads((HERE / "settings.json").read_text())
if (HERE / "mine.json").exists(): SET |= json.loads((HERE / "mine.json").read_text())  # my own reminders, never published
ME, TEAM = SET["me"], {t.lower() for t in SET["team_owners"]}
NOW = datetime.now(timezone.utc)
BOT = re.compile(r"\[bot\]$|^(codecov|claassistant|copybara-service|review-notebook-app|coderabbitai|chatgpt-codex-connector)$", re.I)
CLA = re.compile(r"\b(cla|easycla|dco)\b", re.I)

ALL = """query($q:String!,$endCursor:String){search(query:$q,type:ISSUE,first:50,after:$endCursor){issueCount pageInfo{hasNextPage endCursor}
nodes{...on PullRequest{number title url state createdAt mergedAt closedAt additions deletions changedFiles mergedBy{login}
repository{nameWithOwner isPrivate owner{login avatarUrl(size:184)}}
closingIssuesReferences(first:5){nodes{number title url createdAt repository{isPrivate}}}}}}}"""
OPEN = """query($q:String!,$endCursor:String){search(query:$q,type:ISSUE,first:5,after:$endCursor){pageInfo{hasNextPage endCursor}
nodes{...on PullRequest{url number headRefOid isDraft mergeable reviewDecision createdAt
repository{isPrivate nameWithOwner defaultBranchRef{name} pullRequests(states:MERGED,first:20,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{mergedAt}}}
reviewThreads(first:50){nodes{isResolved isOutdated comments(last:1){nodes{author{login __typename}}}}}
reviews(last:10){nodes{author{login __typename} state submittedAt}}
comments(last:10){nodes{author{login __typename} createdAt body}}
commits(last:1){nodes{commit{committedDate statusCheckRollup{state contexts(first:100){totalCount nodes{
...on CheckRun{name conclusion} ...on StatusContext{context state}}}}}}}}}}}"""
MERGED = """query($q:String!,$endCursor:String){search(query:$q,type:ISSUE,first:20,after:$endCursor){pageInfo{hasNextPage endCursor}
nodes{...on PullRequest{url mergedAt mergeCommit{oid} repository{isPrivate nameWithOwner} files(first:100){nodes{path}} reviews(first:50){nodes{author{login __typename} state}}}}}}"""
REPOS = """query($me:String!,$endCursor:String){user(login:$me){repositories(first:20,after:$endCursor,privacy:PUBLIC,isFork:false,ownerAffiliations:OWNER,orderBy:{field:PUSHED_AT,direction:DESC}){pageInfo{hasNextPage endCursor}
nodes{name url description isPrivate isArchived pushedAt createdAt primaryLanguage{name}
open:issues(states:OPEN){totalCount} done:issues(states:CLOSED){totalCount}
openIssues:issues(states:OPEN,first:5,orderBy:{field:CREATED_AT,direction:DESC}){nodes{number title url}}
milestones(first:20,orderBy:{field:NUMBER,direction:ASC}){nodes{title url open:issues(states:OPEN){totalCount} done:issues(states:CLOSED){totalCount}}}
releases(first:1,orderBy:{field:CREATED_AT,direction:DESC}){nodes{tagName url publishedAt}}
defaultBranchRef{target{...on Commit{statusCheckRollup{state}}}}}}}}"""


def gh(query, **variables):
    args = ["gh", "api", "graphql", "--paginate", "--slurp", "-f", "query=" + query]
    for key, value in variables.items():
        args += ["-f", f"{key}={value}"]
    for attempt in range(4):
        result = subprocess.run(args, capture_output=True, text=True)
        if result.returncode == 0:
            return [page["data"] for page in json.loads(result.stdout)]
        time.sleep(5 * (attempt + 1))
    sys.exit("GitHub request failed: " + result.stderr.strip())


def search(query, q):
    nodes = [n for page in gh(query, q=q) for n in page["search"]["nodes"] if n]
    if any(n["repository"]["isPrivate"] for n in nodes):
        sys.exit("STOP: a private repo is in the results")
    return nodes


def group(repo):
    owner = repo.split("/")[0].lower()
    return "own" if owner == ME.lower() else "team" if owner in TEAM else "oss"


def public_commits():
    """Commits per day on public repos, as {date: {group: count}}."""
    days = defaultdict(lambda: defaultdict(int))
    for year in range(2026, NOW.year + 1):
        for page in range(1, 11):  # GitHub returns at most 1,000 per search
            q = f"search/commits?q=author:{ME}+is:public+author-date:{year}-01-01..{year}-12-31&per_page=100&page={page}"
            result = subprocess.run(["gh", "api", q, "--jq", "[.items[] | [.commit.author.date[0:10], .repository.full_name, .repository.private]]"], capture_output=True, text=True)
            if result.returncode: sys.exit("Commit search failed: " + result.stderr.strip())
            items = json.loads(result.stdout)
            for date, repo, private in items:
                if private: sys.exit("STOP: a private repo is in the results")
                if repo.split("/")[1] not in SET["hide_repos"] and repo not in SET["leave_out"]: days[date][group(repo)] += 1
            if len(items) < 100: break
    return days


def green_squares():
    """The contribution calendar exactly as a signed-out visitor sees it. Returns [[date, count, level], ...]."""
    try:
        request = urllib.request.Request(f"https://github.com/users/{ME}/contributions", headers={"User-Agent": "Mozilla/5.0"})
        page = urllib.request.urlopen(request, timeout=20).read().decode()
        tips = dict(re.findall(r'<tool-tip[^>]*for="(contribution-day-component-[\d-]+)"[^>]*>([^<]*)', page))
        cells = re.findall(r'data-date="([\d-]+)" id="(contribution-day-component-[\d-]+)" data-level="(\d)"', page)
        days = sorted([date, int((re.match(r"[\d,]+", tips.get(cell, "")) or ["0"])[0].replace(",", "")), int(level)] for date, cell, level in cells)
        if len(days) > 300: return days
    except OSError as error:
        print("Green squares not read:", error)
    old = HERE / "data.js"  # keep yesterday's squares rather than show none
    return json.loads(old.read_text().split("=", 1)[1].strip().rstrip(";")).get("squares", []) if old.exists() else []


def when(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def human(node):
    a = node["author"]
    # Some people's accounts post comments written and sent by a program; those are not a person speaking.
    automated = "posted by an automated workflow" in (node.get("body") or "")[:300].lower()
    return a and a["__typename"] == "User" and not BOT.search(a["login"]) and not automated


def failing(roll):
    """Names of the checks that failed. Cancelled and skipped checks do not count."""
    checks = [c for c in ((roll or {}).get("contexts") or {}).get("nodes", []) if c]
    bad = {c.get("name") or c.get("context") for c in checks
           if c.get("conclusion") in ("FAILURE", "TIMED_OUT", "ACTION_REQUIRED") or c.get("state") in ("FAILURE", "ERROR")}
    return sorted(bad), len(checks)


def failing_on_main(repo, branch):
    """Checks whose newest run on the project's own main branch failed. The GraphQL summary leaves out scheduled runs, so use REST."""
    result = subprocess.run(["gh", "api", "--paginate", f"repos/{repo}/commits/{branch}/check-runs?per_page=100",
                             "--jq", ".check_runs[] | select(.completed_at) | [.completed_at, .name, .conclusion]"], capture_output=True, text=True)
    if result.returncode: return set()  # unknown: keep treating the failure as mine
    newest = {name: end for _, name, end in sorted(json.loads(line) for line in result.stdout.splitlines())}
    return {name for name, end in newest.items() if end in ("failure", "timed_out")}


def shipped(p):
    """The first full release that contains a merged PR, or None if it is not out yet."""
    repo, commit = p["repository"]["nameWithOwner"], (p["mergeCommit"] or {}).get("oid")
    found = subprocess.run(["gh", "api", f"repos/{repo}/releases?per_page=50", "--jq",
                            "[.[] | select((.draft or .prerelease) | not) | [.published_at, .tag_name, .html_url]]"], capture_output=True, text=True)
    if found.returncode or not commit: return None
    for published, tag, url in sorted(json.loads(found.stdout)):
        if published <= p["mergedAt"]: continue
        inside = subprocess.run(["gh", "api", f"repos/{repo}/compare/{commit}...{tag}", "--jq", ".status"], capture_output=True, text=True)
        if inside.stdout.strip() in ("ahead", "identical"): return dict(tag=tag, url=url, on=published)
    return None


def unstarted_tests(repo, commit):
    """Test runs a maintainer must approve before they start. GitHub marks them failed after 30 days."""
    result = subprocess.run(["gh", "api", f"repos/{repo}/actions/runs?head_sha={commit}&per_page=100",
                             "--jq", '[.workflow_runs[] | select(.conclusion == "action_required") | .created_at]'], capture_output=True, text=True)
    dates = json.loads(result.stdout) if result.returncode == 0 else []
    return when(min(dates)) + timedelta(days=30) if dates else None


def status(p):
    """Work out whose turn it is on an open PR, and say why."""
    commit = p["commits"]["nodes"][0]["commit"]
    roll = commit["statusCheckRollup"] or {}
    failed, seen = failing(roll)
    main = p["repository"]["defaultBranchRef"]
    theirs_too = failing_on_main(p["repository"]["nameWithOwner"], main["name"]) if failed and main else set()
    mine_only = [f for f in failed if f not in theirs_too]
    all_seen = seen == (roll.get("contexts") or {}).get("totalCount", 0)
    events = [(when(r["submittedAt"]), r["author"]["login"]) for r in p["reviews"]["nodes"] if human(r) and r["submittedAt"]]
    events += [(when(c["createdAt"]), c["author"]["login"]) for c in p["comments"]["nodes"] if human(c)]
    mine = max([t for t, who in events if who == ME] + [when(p["createdAt"]), when(commit["committedDate"])])
    theirs = max([(t, who) for t, who in events if who != ME], default=None)
    quiet = (NOW - max(mine, theirs[0] if theirs else mine)).days
    repo = p["repository"]["nameWithOwner"]
    expire = unstarted_tests(repo, p["headRefOid"])
    last = [t["comments"]["nodes"][0]["author"] or {} for t in p["reviewThreads"]["nodes"] if not t["isResolved"] and not t["isOutdated"] and t["comments"]["nodes"]]
    bots = sum(a.get("login") != ME and (a.get("__typename") == "Bot" or bool(BOT.search(a.get("login", "")))) for a in last)
    patience = SET["nudge_days"].get(repo, SET["quiet_days"])
    out = dict(testsExpire=expire.isoformat() if expire else None, botComments=bots,
               projectMerged=max((m["mergedAt"] for m in p["repository"]["pullRequests"]["nodes"]), default=None), ci={"SUCCESS": "pass", "FAILURE": "fail", "ERROR": "fail", "PENDING": "running", "EXPECTED": "running"}.get(roll.get("state"), "none"),
               failed=mine_only, failedOnMain=[f for f in failed if f in theirs_too], quiet=quiet,
               heard=theirs[0].isoformat() if theirs else None, heardBy=theirs[1] if theirs else None, approved=p["reviewDecision"] == "APPROVED")
    # "move" is what I should do next; "turn" is who everyone is waiting for.
    if p["isDraft"]: turn, move, why = "me", "fix", "Still a draft"
    elif p["mergeable"] == "CONFLICTING": turn, move, why = "me", "fix", "Has merge conflicts"
    elif any(CLA.search(f) for f in failed): turn, move, why = "me", "fix", "Contributor agreement not signed"
    elif theirs and theirs[0] > mine: turn, move, why = "me", "reply", ("Changes asked for by " if p["reviewDecision"] == "CHANGES_REQUESTED" else "Reply from ") + theirs[1]
    elif mine_only: turn, move, why = "me", "fix", f"{len(mine_only)} check{'s' if len(mine_only) != 1 else ''} failing"
    elif out["ci"] == "fail" and not all_seen: turn, move, why = "me", "fix", "Checks failing"
    elif bots: turn, move, why = "me", "bots", f"{bots} bot comment{'s' if bots != 1 else ''} to answer"
    elif out["ci"] == "running": turn, move, why = "checks", None, "Checks running"
    elif expire and (quiet >= patience or expire - NOW < timedelta(days=10)): turn, move, why = "nudge", "approve", "Tests need approval"
    elif quiet >= patience: turn, move, why = "nudge", "nudge", f"Quiet for {quiet} days"
    else: turn, move, why = "them", None, "With the reviewer"
    return {**out, "turn": turn, "move": move, "why": why}


with ThreadPoolExecutor(4) as pool:  # the requests do not depend on each other
    years = [pool.submit(search, ALL, f"is:pr is:public author:{ME} created:{y}-01-01..{y}-12-31") for y in range(2026, NOW.year + 1)]
    open_job = pool.submit(search, OPEN, f"is:pr is:public is:open author:{ME}")
    merged_job = pool.submit(search, MERGED, f"is:pr is:public is:merged author:{ME} -user:{ME}")
    commit_job, square_job = pool.submit(public_commits), pool.submit(green_squares)
    repo_job = pool.submit(gh, REPOS, me=ME)

prs, logos = [], {}
for job in years:
    for p in job.result():
        r = p["repository"]; owner = r["owner"]["login"].lower()
        if r["nameWithOwner"] in SET["leave_out"]: continue
        logos[r["owner"]["login"]] = r["owner"]["avatarUrl"]
        prs.append(dict(repo=r["nameWithOwner"], group="own" if owner == ME.lower() else "team" if owner in TEAM else "oss",
            n=p["number"], title=p["title"], url=p["url"], state=p["state"].lower(), opened=p["createdAt"], ended=p["mergedAt"] or p["closedAt"],
            add=p["additions"], rem=p["deletions"], files=p["changedFiles"], by=(p["mergedBy"] or {}).get("login"),
            closes=[dict(n=i["number"], title=i["title"], url=i["url"], opened=i["createdAt"]) for i in p["closingIssuesReferences"]["nodes"] if i and not i["repository"]["isPrivate"]]))
with ThreadPoolExecutor(4) as pool:
    live = dict(pool.map(lambda p: (p["url"], status(p)), open_job.result()))
for p in prs:
    if p["state"] == "open" and p["url"] in live:
        p.update(live[p["url"]], **SET["set_by_hand"].get(f'{p["repo"]}#{p["n"]}', {}))
with ThreadPoolExecutor(4) as pool:
    out_in = dict(pool.map(lambda p: (p["url"], shipped(p) if p["repository"]["nameWithOwner"].split("/")[0].lower() not in TEAM else None), merged_job.result()))
for p in merged_job.result():
    people = [(r["author"]["login"], r["state"]) for r in p["reviews"]["nodes"] if human(r) and r["author"]["login"] != ME]
    for mine in prs:
        if mine["url"] == p["url"]:
            mine["approvedBy"] = next((who for who, state in reversed(people) if state == "APPROVED"), None)
            mine["shipped"] = out_in[p["url"]]
            mine["tests"] = any(re.search(r"(^|/)tests?/|(^|/)test_|_test\.", f["path"]) for f in p["files"]["nodes"])
            mine["changesAsked"] = sum(state == "CHANGES_REQUESTED" for _, state in people)
for p in prs:
    if f'{p["repo"]}#{p["n"]}' in SET["summaries"]: p["summary"] = SET["summaries"][f'{p["repo"]}#{p["n"]}']
    if f'{p["repo"]}#{p["n"]}' in SET["stories"]: p["story"] = SET["stories"][f'{p["repo"]}#{p["n"]}']
    if f'{p["repo"]}#{p["n"]}' in SET["closed_because"]: p["because"] = SET["closed_because"][f'{p["repo"]}#{p["n"]}']
    if p["repo"] in SET["names"]: p["name"] = SET["names"][p["repo"]]
prs.sort(key=lambda p: p["opened"])

repos = []
for page in repo_job.result():
    for r in page["user"]["repositories"]["nodes"]:
        if r["isPrivate"]: sys.exit("STOP: a private repo is in the results")
        if r["name"] in SET["hide_repos"] or r["isArchived"]: continue
        target = (r["defaultBranchRef"] or {}).get("target") or {}
        repos.append(dict(name=r["name"], url=r["url"], about=SET["repo_notes"].get(r["name"], r["description"]), lang=(r["primaryLanguage"] or {}).get("name"),
            pushed=r["pushedAt"], created=r["createdAt"], issues=dict(open=r["open"]["totalCount"], done=r["done"]["totalCount"]),
            openIssues=r["openIssues"]["nodes"], release=next(iter(r["releases"]["nodes"]), None),
            milestones=[dict(title=m["title"], url=m["url"], open=m["open"]["totalCount"], done=m["done"]["totalCount"]) for m in r["milestones"]["nodes"]],
            ci=(target.get("statusCheckRollup") or {}).get("state")))

data = dict(me=ME, fetched=NOW.isoformat(timespec="seconds"), quietDays=SET["quiet_days"], prs=prs, repos=repos, commits=commit_job.result(), squares=square_job.result(), dates=SET["dates"], logos=logos, private=SET["private_repos"])


def save(name, content):
    (HERE / name).write_text("window.DATA = " + json.dumps(content, separators=(",", ":"), ensure_ascii=False).replace("<", "\\u003c") + ";\n")


def card():
    """A small picture of the current numbers, for the README on my GitHub profile."""
    oss = [p for p in prs if p["group"] == "oss"]
    merged = sorted((p for p in oss if p["state"] == "merged"), key=lambda p: p["ended"])
    names = list(dict.fromkeys(p.get("name") or p["repo"].split("/")[1] for p in merged))[:4]
    waiting = sum(p["state"] == "open" for p in oss)
    font = "font-family='-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif' fill='#33201c'"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="480" height="170" viewBox="0 0 480 170" role="img" aria-label="{len(merged)} fixes merged into open source, {waiting} in review">
<defs><linearGradient id="g" x1="0" y1="0" x2=".35" y2="1"><stop stop-color="#ffeedd"/><stop offset=".5" stop-color="#ffc193"/><stop offset=".85" stop-color="#f29a89"/><stop offset="1" stop-color="#c9b1ac"/></linearGradient></defs>
<rect width="480" height="170" rx="28" fill="url(#g)"/><rect x="14" y="14" width="452" height="142" rx="20" fill="#fff" fill-opacity=".42"/>
<text x="36" y="68" {font} font-size="34" font-weight="700" letter-spacing="-1">{len(merged)} fixes merged</text>
<text x="36" y="98" {font} font-size="17" font-weight="500">{", ".join(names)}</text>
<text x="36" y="134" {font} font-size="15" font-weight="500" opacity=".75">{waiting} more in review</text></svg>
"""


public = copy.deepcopy(data)
public["public"] = True
del public["dates"], public["quietDays"]
for p in public["prs"]:
    for key in ("move", "testsExpire", "botComments", "failed", "failedOnMain", "projectMerged", "ci"): p.pop(key, None)
    if p["state"] == "open" and p["group"] == "oss":
        p.pop("why", None)
        if p["turn"] != "me": p["turn"] = "them"  # visitors see only "being fixed" or "with reviewers"
if os.environ.get("GITHUB_ACTIONS"):  # the website
    save("data.js", public)
    (HERE / "card.svg").write_text(card())
else: save("mine.js", data)  # this computer
print(len(prs), "pull requests,", len(repos), "repos")
