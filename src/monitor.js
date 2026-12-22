import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const OWNER = process.env.GITHUB_OWNER || "Expensify";
const REPO = process.env.GITHUB_REPO || "App";
const HELP_WANTED_LABEL = (process.env.GITHUB_LABEL || "Help Wanted").trim();
const DISCORD_WEBHOOK_URL =
  process.env.DISCORD_WEBHOOK_URL || process.env.DISCORD_WEBHOOK;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const STATE_FILE = fileURLToPath(new URL("../data/seen-issues.json", import.meta.url));

if (!DISCORD_WEBHOOK_URL) {
  throw new Error(
    "Missing DISCORD_WEBHOOK_URL (or DISCORD_WEBHOOK) environment variable."
  );
}

const headers = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "github-issue-monitor"
};

if (GITHUB_TOKEN) {
  headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
}

function normalizeLabel(name) {
  return String(name || "")
    .trim()
    .toLowerCase();
}

function isHelpWantedLabel(name) {
  return normalizeLabel(name) === normalizeLabel(HELP_WANTED_LABEL);
}

function issueHasHelpWanted(issue) {
  return (issue.labels || []).some((label) =>
    isHelpWantedLabel(typeof label === "string" ? label : label?.name)
  );
}

function truncate(text, max) {
  const value = String(text || "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatLabels(issue) {
  const names = (issue.labels || [])
    .map((label) => (typeof label === "string" ? label : label?.name))
    .filter(Boolean);
  return names.length ? names.join(", ") : "None";
}

function getNextPageUrl(linkHeader) {
  const nextMatch = String(linkHeader || "").match(/<([^>]+)>;\s*rel="next"/);
  return nextMatch ? nextMatch[1] : null;
}

async function githubGetAll(url) {
  const items = [];
  let nextUrl = url;

  while (nextUrl) {
    const response = await fetch(nextUrl, { headers });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`GitHub API error ${response.status}: ${body}`);
    }

    const page = await response.json();
    items.push(...page);
    nextUrl = getNextPageUrl(response.headers.get("link"));
  }

  return items;
}

async function getOpenIssues() {
  const endpoint = new URL(`https://api.github.com/repos/${OWNER}/${REPO}/issues`);
  endpoint.search = new URLSearchParams({
    state: "open",
    per_page: "100",
    sort: "created",
    direction: "desc"
  }).toString();

  const items = await githubGetAll(endpoint.toString());
  return items.filter((item) => !item.pull_request);
}

async function sendDiscordNotification({ title, issue, footer, color }) {
  const description = truncate(
    (issue.body || "No issue description provided.").replace(/\r\n/g, "\n"),
    700
  );

  const payload = {
    username: "GitHub Issue Monitor",
    embeds: [
      {
        title: truncate(title, 256),
        url: issue.html_url,
        description,
        color,
        fields: [
          { name: "Repository", value: `${OWNER}/${REPO}`, inline: true },
          { name: "Issue", value: `#${issue.number}`, inline: true },
          {
            name: "Author",
            value: issue.user?.login || "Unknown",
            inline: true
          },
          { name: "Labels", value: truncate(formatLabels(issue), 1024), inline: false }
        ],
        footer: { text: footer },
        timestamp: issue.updated_at || issue.created_at
      }
    ]
  };

  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await fetch(DISCORD_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (response.ok || response.status === 204) return;

    if (response.status === 429 || response.status >= 500) {
      const retryAfter = Number(response.headers.get("retry-after") || 2);
      if (attempt < 4) {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(retryAfter * 1000, 15000))
        );
        continue;
      }
    }

    const body = await response.text();
    throw new Error(`Discord webhook error ${response.status}: ${body}`);
  }
}

async function readState() {
  try {
    return JSON.parse(await readFile(STATE_FILE, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function hasCurrentStateShape(state) {
  return Boolean(
    state &&
      Array.isArray(state.openIssueIds) &&
      Array.isArray(state.helpWantedIssueIds)
  );
}

async function writeState({ openIssueIds, helpWantedIssueIds }) {
  await mkdir(dirname(STATE_FILE), { recursive: true });
  await writeFile(
    STATE_FILE,
    `${JSON.stringify(
      {
        openIssueIds,
        helpWantedIssueIds,
        updatedAt: new Date().toISOString()
      },
      null,
      2
    )}\n`
  );
}

async function main() {
  console.log(`Polling public issues from ${OWNER}/${REPO}...`);

  const issues = await getOpenIssues();
  const helpWantedIssues = issues.filter(issueHasHelpWanted);
  const openIssueIds = issues.map((issue) => issue.id);
  const helpWantedIssueIds = helpWantedIssues.map((issue) => issue.id);
  const previousState = await readState();

  console.log(
    `Found ${issues.length} open issue(s); ${helpWantedIssues.length} labelled "${HELP_WANTED_LABEL}".`
  );

  if (!hasCurrentStateShape(previousState)) {
    await writeState({ openIssueIds, helpWantedIssueIds });
    console.log(
      "First run: saved the current Expensify issue baseline. No notifications sent."
    );
    return;
  }

  const previousOpenIds = new Set(previousState.openIssueIds);
  const previousHelpWantedIds = new Set(previousState.helpWantedIssueIds);
  const newIssues = issues.filter((issue) => !previousOpenIds.has(issue.id));
  const newlyHelpWanted = helpWantedIssues.filter(
    (issue) => !previousHelpWantedIds.has(issue.id)
  );
  const newIssueIds = new Set(newIssues.map((issue) => issue.id));

  console.log(
    `${newIssues.length} new issue(s); ${newlyHelpWanted.length} newly labelled "${HELP_WANTED_LABEL}".`
  );

  for (const issue of newIssues) {
    const helpWanted = issueHasHelpWanted(issue);
    await sendDiscordNotification({
      title: helpWanted
        ? `New Help Wanted issue: ${issue.title}`
        : `New issue: ${issue.title}`,
      issue,
      footer: helpWanted
        ? "New issue opened with the Help Wanted label"
        : "New issue opened",
      color: helpWanted ? 15105570 : 5763719
    });
    console.log(`Notified Discord about new issue #${issue.number}.`);
  }

  for (const issue of newlyHelpWanted) {
    if (newIssueIds.has(issue.id)) continue;

    await sendDiscordNotification({
      title: `Help Wanted: ${issue.title}`,
      issue,
      footer: "Help Wanted label assigned",
      color: 15105570
    });
    console.log(`Notified Discord that Help Wanted was assigned to #${issue.number}.`);
  }

  await writeState({ openIssueIds, helpWantedIssueIds });
  console.log("Monitoring state updated successfully.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
