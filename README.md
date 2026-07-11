# Better Diff Reviewer

Review GitHub pull requests inside Cursor with native diffs, inline comments, and review submission — without leaving the IDE.

## Features

- **Org-wide PR inbox** in a dedicated activity bar sidebar
- **Workspace-scoped filtering** when a repo is open
- **Native diff editor** with syntax highlighting and language server support via git worktrees
- **Inline review comments** using VS Code's CommentController API
- **Submit reviews** — Approve, Request Changes, or Comment via GitHub GraphQL
- **Changed files tree** with viewed/unviewed tracking
- **Status bar badge** showing pending review count

## Requirements

- Cursor or VS Code 1.85+
- Git installed and available on PATH
- GitHub account (sign in via built-in GitHub authentication)
- Local clone of repos you want to review (for diff checkout)

## Getting Started

### Install for development

```bash
npm install
npm run compile
```

Press F5 in Cursor/VS Code to launch an Extension Development Host.

### Install as VSIX

```bash
npm run compile
npx @vscode/vsce package
```

Then install the generated `.vsix` via **Extensions → Install from VSIX**.

### First use

1. Open the **PR Review** icon in the activity bar
2. Click **Sign in to GitHub** (or use command palette: `Sign in to GitHub`)
3. Browse PRs under categories like "Waiting For My Review"
4. Click a PR to open it for review
5. Use the **Changed Files** sidebar to navigate diffs
6. Add inline comments in the diff gutter
7. Submit your review with `Cmd+Shift+Enter` or the toolbar button

## Configuration

| Setting | Default | Description |
|---|---|---|
| `betterDiffReviewer.pollIntervalSeconds` | `90` | Inbox refresh interval |
| `betterDiffReviewer.inboxMode` | `both` | `global`, `workspace`, or `both` |
| `betterDiffReviewer.worktreeDirectory` | _(auto)_ | Where PR worktrees are stored |
| `betterDiffReviewer.customQueries` | `[]` | Extra GitHub search query categories |

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Alt+]` | Next changed file |
| `Cmd+Shift+Enter` | Submit review |

## Architecture

Built as a standard VS Code extension using:

- `TreeDataProvider` for inbox and changed-files views
- `vscode.diff` + git worktrees for native diffs with LSP
- `CommentController` for inline review threads
- GitHub REST Search API for inbox queries
- GitHub GraphQL API for review submission

## Limitations (v0.1)

- GitHub only (no GitLab/Bitbucket)
- Requires a local clone to open diffs
- Search API rate limits apply (~30 req/min)
- Suggested changes not yet supported
