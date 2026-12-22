# GitHub Issue Monitor

This repository cannot receive issue events from [Expensify/App](https://github.com/Expensify/App/issues), because it is not owned by that project. Instead, GitHub Actions polls the public Expensify issue list every five minutes and sends Discord notifications.

Notifications are sent when:

- A new issue is opened on `Expensify/App`
- The `Help Wanted` label is assigned to an Expensify issue

## Requirements

- A public GitHub repository, so Actions minutes stay free
- GitHub Actions enabled for this repository
- A Discord webhook stored as a repository Actions secret
- Workflow read and write access, so the poller can save issue state and restart itself

## Setup

1. In the repository, open **Settings → Secrets and variables → Actions**.
2. Add a repository secret named `DISCORD_WEBHOOK_URL` with the Discord webhook URL. `DISCORD_WEBHOOK` is also accepted.
3. Open **Settings → Actions → General → Workflow permissions** and allow read and write permissions.
4. Commit and push these files to the default branch.

The monitor starts automatically after that push. It does not need anyone to click **Run workflow**.

## First run behavior

The first successful poll records the currently open Expensify issues and Help Wanted issues. It does not send notifications for that existing set.

After the baseline:

- A newly opened issue sends a **New issue** notification
- If that new issue already has `Help Wanted`, the notification is marked as Help Wanted
- Adding `Help Wanted` to an existing open issue sends a **Help Wanted** notification

Pull requests are ignored. Notifications usually arrive within about five minutes.

## How automation works

GitHub's scheduled trigger is not reliable enough for this monitor. The workflow therefore keeps itself alive:

- A push to `main` starts a long-running poll loop
- The loop checks Expensify every five minutes
- Before the GitHub job time limit, the workflow starts the next cycle itself
- A backup watchdog also tries to restart the loop if it ever stops

State-file commits do not start extra copies of the monitor.

## Testing

1. Confirm **Actions** shows **Monitor Expensify Issues** in progress.
2. Wait for a real new Expensify issue or a newly added `Help Wanted` label.
3. Check Discord and the workflow logs.

You cannot create Expensify issues for testing unless you have access to that repository. The monitor watches the public issue list.

## Notes

- No ownership of `Expensify/App` is required. The poller uses GitHub's public API.
- The Discord webhook URL is a secret. Never commit it to the repository.
- The state file `data/seen-issues.json` is committed by the workflow. Do not edit it manually while a workflow run is in progress.
- To stop monitoring, disable the **Monitor Expensify Issues** workflow in the Actions tab.
