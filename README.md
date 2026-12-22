# GitHub Issue Monitor

This repository cannot receive issue events from [Expensify/App](https://github.com/Expensify/App/issues), because it is not owned by that project. Instead, GitHub Actions polls the public Expensify issue list every five minutes and sends Discord notifications.

A Discord notification is sent only when an open `Expensify/App` issue is labelled `Help Wanted`. That alert is high priority. New issues without `Help Wanted`, and any other label changes, do not send notifications.

## Requirements

- A public GitHub repository, so Actions minutes stay free
- GitHub Actions enabled for this repository
- A Discord webhook stored as a repository Actions secret
- Workflow read and write access, so the poller can save issue state and restart itself

## Cost

This setup is free:

- The repository is public
- The workflow uses the standard `ubuntu-latest` runner
- Discord webhooks are free
- Reading public Expensify issues is free

Public-repository standard runners do not use the monthly GitHub Free Actions quota. The workflow stops itself if the repository is made private, because private repositories use that monthly quota and can become paid after the included amount is used.

Keep this repository public. Do not switch the workflow to larger, Windows, or macOS runners.

## Setup

1. In the repository, open **Settings → Secrets and variables → Actions**.
2. Add a repository secret named `DISCORD_WEBHOOK_URL` with the Discord webhook URL. `DISCORD_WEBHOOK` is also accepted.
3. Open **Settings → Actions → General → Workflow permissions** and allow read and write permissions.
4. Commit and push these files to the default branch.

The monitor starts automatically after that push. It does not need anyone to click **Run workflow**.

## First run behavior

The first successful poll records the currently open Help Wanted issues. It does not send notifications for that existing set.

After the baseline:

- Adding `Help Wanted` to an issue sends a **high-priority** Discord notification
- A newly opened issue that already has `Help Wanted` also sends that high-priority notification
- All other issue activity stays silent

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
2. Wait until an Expensify issue is labelled `Help Wanted`.
3. Check Discord for the high-priority Help Wanted alert.

You cannot create Expensify issues for testing unless you have access to that repository. The monitor watches the public issue list.

## Notes

- No ownership of `Expensify/App` is required. The poller uses GitHub's public API.
- The Discord webhook URL is a secret. Never commit it to the repository.
- The state file `data/seen-issues.json` is committed by the workflow. Do not edit it manually while a workflow run is in progress.
- To stop monitoring, disable the **Monitor Expensify Issues** workflow in the Actions tab.
- GitHub still has platform limits such as a 6-hour maximum job time. Those are not billing limits. The workflow restarts itself before that job limit.
