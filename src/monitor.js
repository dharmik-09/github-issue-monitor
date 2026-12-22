const OWNER = process.env.GITHUB_OWNER || "Expensify";
const REPO = process.env.GITHUB_REPO || "App";
const REQUIRED_LABEL = process.env.GITHUB_LABEL || "Help Wanted";
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const STATE_FILE = new URL("../data/seen-issues.json", import.meta.url);

if (!DISCORD_WEBHOOK_URL) {
  throw new Error("Missing DISCORD_WEBHOOK_URL environment variable.");
}

const headers = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "github-issue-monitor"
};

if (GITHUB_TOKEN) {
  headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
}

async function getAllMatchingIssues() {
  const endpoint = new URL(
    `https://api.github.com/repos/${OWNER}/${REPO}/issues`
  );
  endpoint.search = new URLSearchParams({
    state: "open",
    labels: REQUIRED_LABEL,
    per_page: "100",
    sort: "updated",
    direction: "desc"
  }).toString();

  const issues = [];
  let nextUrl = endpoint.toString();

  while (nextUrl) {
    const response = await fetch(nextUrl, { headers });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`GitHub API error ${response.status}: ${body}`);
    }

    const page = await response.json();

    // The GitHub Issues API also returns pull requests. Exclude those.
    issues.push(...page.filter((item) => !item.pull_request));

    const linkHeader = response.headers.get("link") || "";
    const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
    nextUrl = nextMatch ? nextMatch[1] : null;
  }

  return issues;
}

async function sendDiscordNotification(issue) {
  const description = (issue.body || "No issue description provided.")
    .replace(/\r\n/g, "\n")
    .slice(0, 700);

  const payload = {
    username: "GitHub Issue Monitor",
    embeds: [
      {
        title: issue.title.slice(0, 256),
        url: issue.html_url,
        description,
        color: 5763719,
        fields: [
          { name: "Repository", value: `${OWNER}/${REPO}`, inline: true },
          { name: "Issue", value: `#${issue.number}`, inline: true },
          { name: "Label", value: REQUIRED_LABEL, inline: true },
          { name: "Author", value: issue.user?.login || "Unknown", inline: true }
        ],
        footer: { text: "New issue matching your GitHub filter" },
        timestamp: issue.created_at
      }
    ]
  };

  // Retry Discord rate limits and transient server errors.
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
    const { readFile } = await import("node:fs/promises");
    return JSON.parse(await readFile(STATE_FILE, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function writeState(issueIds) {
  const { mkdir, writeFile } = await import("node:fs/promises");
  const { dirname } = await import("node:path");
  const filePath = new URL(STATE_FILE).pathname;
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(
    STATE_FILE,
    `${JSON.stringify({ activeIssueIds: issueIds, updatedAt: new Date().toISOString() }, null, 2)}\n`
  );
}

async function main() {
  console.log(`Checking ${OWNER}/${REPO} for open issues labelled "${REQUIRED_LABEL}"...`);

  const issues = await getAllMatchingIssues();
  const currentIds = issues.map((issue) => issue.id);
  const previousState = await readState();

  if (!previousState) {
    await writeState(currentIds);
    console.log(
      `First run: saved ${issues.length} existing matching issue(s) as baseline. No notifications sent.`
    );
    return;
  }

  const previousIds = new Set(previousState.activeIssueIds || []);
  const newIssues = issues.filter((issue) => !previousIds.has(issue.id));

  console.log(`Found ${issues.length} matching issue(s); ${newIssues.length} newly matching.`);

  // Notify first, then persist state. If Discord fails, the next run can retry.
  for (const issue of newIssues) {
    await sendDiscordNotification(issue);
    console.log(`Notified: #${issue.number} ${issue.title}`);
  }

  await writeState(currentIds);
  console.log("Monitoring state updated successfully.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
