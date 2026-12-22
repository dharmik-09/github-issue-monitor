# GitHub Issue Monitor

This repository cannot receive issue events from [Expensify/App](https://github.com/Expensify/App/issues), because it is not owned by that project. Instead, GitHub Actions polls the public Expensify issue list every five minutes and sends Discord notifications.

Notifications are sent when:

- A new issue is opened on `Expensify/App`
- The `Help Wanted` label is assigned to an Expensify issue

## Requirements

- GitHub Actions enabled for this repository
- A Discord webhook stored as a repository Actions secret
- Workflow write access, so the poller can save issue state

## Setup

1. In the repository, open **Settings → Secrets and variables → Actions**.
2. Add a repository secret named `DISCORD_WEBHOOK_URL` with the Discord webhook URL. `DISCORD_WEBHOOK` is also accepted.
3. Open **Settings → Actions → General → Workflow permissions** and allow read and write permissions.
4. Commit and push these files to the default branch.
5. Open **Actions → Monitor Expensify Issues** and select **Run workflow** once to create the baseline.

## First run behavior

The first run records the currently open Expensify issues and Help Wanted issues. It does not send notifications for that existing set.

After the baseline:

- A newly opened issue sends a **New issue** notification
- If that new issue already has `Help Wanted`, the notification is marked as Help Wanted
- Adding `Help Wanted` to an existing open issue sends a **Help Wanted** notification

Pull requests are ignored. Notifications are near real time, usually within about five minutes, and can be delayed when GitHub Actions queues are busy.

## Testing

1. Run the workflow manually once and confirm it succeeds. This first run only saves the baseline.
2. Wait for the next scheduled run, or run it again after a new Expensify issue appears.
3. Check Discord and the **Actions** logs.

You cannot create Expensify issues for testing unless you have access to that repository. The monitor watches the public issue list, so a real new Expensify issue or a newly added `Help Wanted` label is the live test.

If new issues appear and Discord stays quiet, open **Actions** and check whether scheduled runs are happening. The first manual run only saves the baseline. After that, use **Run workflow** again if a scheduled run has not started yet.

## Notes

- No ownership of `Expensify/App` is required. The poller uses GitHub's public API.
- The Discord webhook URL is a secret. Never commit it to the repository.
- The state file `data/seen-issues.json` is committed by the workflow. Do not edit it manually while a workflow run is in progress.
