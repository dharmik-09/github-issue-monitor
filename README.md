# GitHub Issue Monitor

GitHub Actions workflow that sends a Discord notification when:

- A new issue is opened in this repository
- The `help wanted` label is assigned to an issue

## Requirements

- GitHub Actions enabled for this repository
- A Discord webhook stored as a repository Actions secret

## Setup

1. In the repository, open **Settings → Secrets and variables → Actions**.
2. Add a repository secret named `DISCORD_WEBHOOK_URL` with the Discord webhook URL. `DISCORD_WEBHOOK` is also accepted.
3. Commit and push these files to the default branch.
4. Open a test issue, or add the `help wanted` label to an existing issue, and confirm the Discord message arrives.

## Behavior

- Opening an issue sends a **New issue** notification immediately.
- If that new issue already has `help wanted`, the same notification is marked as Help Wanted.
- Adding `help wanted` to an existing issue sends a **Help Wanted** notification.
- Other labels do not trigger a notification.
- Pull requests are ignored.

The workflow uses the repository secret and does not need a personal access token, polling schedule, or committed state file.

## Notes

- The Discord webhook URL is a secret. Never commit it to the repository.
- GitHub’s default label name is `help wanted`. The workflow also matches `Help Wanted`.
