# GitHub Issue Monitor

A free GitHub Actions workflow that checks `Expensify/App` every five minutes and sends Discord notifications for open issues with the `Help Wanted` label.

## Requirements

- A public GitHub repository for this monitor.
- A Discord server, notification channel, and Discord webhook.
- GitHub Actions enabled for this repository.

## Setup

1. Add the contents of this project to the root of your `github-issue-monitor` repository.
2. In the repository, open **Settings → Secrets and variables → Actions**.
3. Add a repository secret named `DISCORD_WEBHOOK_URL` with the Discord webhook URL.
4. Open **Settings → Actions → General → Workflow permissions** and ensure the workflow can have write access to repository contents. The workflow also declares `contents: write`.
5. Commit and push the files to the repository's default branch.
6. Open **Actions → Monitor Expensify Help Wanted Issues** and select **Run workflow** for the first run.

## First run behavior

The first run records all currently open issues with the `Help Wanted` label as a baseline. It does not send notifications for existing issues, preventing a large initial notification burst.

After the baseline, an issue is notified when it newly appears in the matching set. This covers newly opened issues and existing open issues that receive the `Help Wanted` label later. If an issue is closed or loses the label, it leaves the active set. If it later becomes open and matches again, it can be notified again.

## Configuration

The workflow currently monitors:

- Repository: `Expensify/App`
- State: `open`
- Label: `Help Wanted`
- Schedule: every five minutes

Edit the `GITHUB_OWNER`, `GITHUB_REPO`, and `GITHUB_LABEL` values in `.github/workflows/monitor.yml` to change these settings.

## Notes

- No paid hosting, database, or local machine is needed.
- GitHub Actions scheduled runs are best-effort and can be delayed, especially during periods of high GitHub load.
- Standard GitHub-hosted runner usage is free for public repositories.
- The state file `data/seen-issues.json` is committed by the workflow. Do not edit it manually while a workflow run is in progress.
- The Discord webhook URL is a secret. Never commit it to the repository.
