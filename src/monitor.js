import { readFile } from "node:fs/promises";

const DISCORD_WEBHOOK_URL =
  process.env.DISCORD_WEBHOOK_URL || process.env.DISCORD_WEBHOOK;
const HELP_WANTED_LABEL = (process.env.GITHUB_LABEL || "help wanted").trim();
const EVENT_PATH = process.env.GITHUB_EVENT_PATH;
const EVENT_NAME = process.env.GITHUB_EVENT_NAME || "issues";

if (!DISCORD_WEBHOOK_URL) {
  throw new Error(
    "Missing DISCORD_WEBHOOK_URL (or DISCORD_WEBHOOK) environment variable."
  );
}

if (!EVENT_PATH) {
  throw new Error("Missing GITHUB_EVENT_PATH. This script runs from GitHub Actions.");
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
          {
            name: "Repository",
            value: process.env.GITHUB_REPOSITORY || "Unknown",
            inline: true
          },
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

function wasLabeledAtCreation(issue) {
  const createdAt = Date.parse(issue.created_at || "");
  if (Number.isNaN(createdAt)) return false;
  return Date.now() - createdAt < 15000;
}

async function main() {
  const event = JSON.parse(await readFile(EVENT_PATH, "utf8"));
  const action = event.action;
  const issue = event.issue;

  if (EVENT_NAME !== "issues" || !issue) {
    console.log("No issue payload found. Nothing to notify.");
    return;
  }

  if (issue.pull_request) {
    console.log("Skipping pull request event.");
    return;
  }

  if (action === "opened") {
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
    return;
  }

  if (action === "labeled") {
    const assignedLabel = event.label?.name;
    if (!isHelpWantedLabel(assignedLabel)) {
      console.log(`Label "${assignedLabel}" is not Help Wanted. Skipping.`);
      return;
    }

    // GitHub also emits `labeled` when Help Wanted is applied during issue creation.
    // The `opened` notification already covers that case.
    if (wasLabeledAtCreation(issue)) {
      console.log(
        `Help Wanted was assigned while opening #${issue.number}. Opened notification already sent.`
      );
      return;
    }

    await sendDiscordNotification({
      title: `Help Wanted: ${issue.title}`,
      issue,
      footer: "Help Wanted label assigned",
      color: 15105570
    });
    console.log(`Notified Discord that Help Wanted was assigned to #${issue.number}.`);
    return;
  }

  console.log(`Ignoring issues action "${action}".`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
