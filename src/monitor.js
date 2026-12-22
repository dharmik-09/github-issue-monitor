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

async function getHelpWantedIssues() {
  const endpoint = new URL(`https://api.github.com/repos/${OWNER}/${REPO}/issues`);
  endpoint.search = new URLSearchParams({
    state: "open",
    labels: HELP_WANTED_LABEL,
    per_page: "100",
    sort: "updated",
    direction: "desc"
  }).toString();

  const items = await githubGetAll(endpoint.toString());
  return items.filter((item) => !item.pull_request && issueHasHelpWanted(item));
}

async function postDiscordPayload(payload) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await fetch(DISCORD_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (response.ok || response.status === 204) return response.status;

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
    const error = new Error(`Discord webhook error ${response.status}: ${body}`);
    error.status = response.status;
    throw error;
  }
}

async function sendHighPriorityHelpWantedNotification(issue) {
  const description = truncate(
    (issue.body || "No issue description provided.").replace(/\r\n/g, "\n"),
    700
  );

  const embedPayload = {
    username: "GitHub Issue Monitor",
    embeds: [
      {
        title: truncate(`HIGH PRIORITY: ${issue.title}`, 256),
        url: issue.html_url,
        description,
        color: 15158332,
        fields: [
          { name: "Priority", value: "High", inline: true },
          { name: "Repository", value: `${OWNER}/${REPO}`, inline: true },
          { name: "Issue", value: `#${issue.number}`, inline: true },
          {
            name: "Author",
            value: issue.user?.login || "Unknown",
            inline: true
          },
          { name: "Label", value: HELP_WANTED_LABEL, inline: true },
          { name: "Labels", value: truncate(formatLabels(issue), 1024), inline: false }
        ],
        footer: { text: "Help Wanted label assigned" },
        timestamp: issue.updated_at || issue.created_at
      }
    ]
  };

  try {
    await postDiscordPayload({
      ...embedPayload,
      content: "@here **HIGH PRIORITY:** a GitHub issue was labelled Help Wanted.",
      allowed_mentions: { parse: ["everyone"] }
    });
  } catch (error) {
    // Some Discord webhooks cannot mention @here. Still send the high-priority embed.
    if (error.status !== 400) throw error;
    await postDiscordPayload({
      ...embedPayload,
      content: "**HIGH PRIORITY:** a GitHub issue was labelled Help Wanted."
    });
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

function hasHelpWantedState(state) {
  return Boolean(state && Array.isArray(state.helpWantedIssueIds));
}

async function writeState(helpWantedIssueIds) {
  await mkdir(dirname(STATE_FILE), { recursive: true });
  await writeFile(
    STATE_FILE,
    `${JSON.stringify(
      {
        helpWantedIssueIds,
        updatedAt: new Date().toISOString()
      },
      null,
      2
    )}\n`
  );
}

async function main() {
  console.log(
    `Polling ${OWNER}/${REPO} for open issues labelled "${HELP_WANTED_LABEL}"...`
  );

  const helpWantedIssues = await getHelpWantedIssues();
  const helpWantedIssueIds = helpWantedIssues.map((issue) => issue.id);
  const previousState = await readState();

  console.log(
    `Found ${helpWantedIssues.length} open issue(s) labelled "${HELP_WANTED_LABEL}".`
  );

  if (!hasHelpWantedState(previousState)) {
    await writeState(helpWantedIssueIds);
    console.log(
      "First run: saved the current Help Wanted baseline. No notifications sent."
    );
    return;
  }

  const previousHelpWantedIds = new Set(previousState.helpWantedIssueIds);
  const newlyHelpWanted = helpWantedIssues.filter(
    (issue) => !previousHelpWantedIds.has(issue.id)
  );

  console.log(
    `${newlyHelpWanted.length} issue(s) newly labelled "${HELP_WANTED_LABEL}". Other issue notifications are disabled.`
  );

  for (const issue of newlyHelpWanted) {
    await sendHighPriorityHelpWantedNotification(issue);
    console.log(
      `Sent high-priority Discord notification for Help Wanted issue #${issue.number}.`
    );
  }

  await writeState(helpWantedIssueIds);
  console.log("Monitoring state updated successfully.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
