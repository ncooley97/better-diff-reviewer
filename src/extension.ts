import * as vscode from 'vscode';
import { GitHubAuthService } from './auth/githubAuth';
import { ChangedFilesProvider } from './inbox/changedFilesProvider';
import { PrInboxProvider } from './inbox/prInboxProvider';
import { createGitHubClient } from './github/client';
import { getConfiguredPollIntervalMs } from './github/queries';
import { PrReviewSessionManager } from './review/prReviewSession';
import { ReviewCommentController } from './review/commentController';
import { promptAndSubmitReview } from './review/reviewSubmitter';
import { PullRequestSummary } from './types';

let statusBarItem: vscode.StatusBarItem;
let pollInterval: NodeJS.Timeout | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const auth = new GitHubAuthService(context);
  const commentController = new ReviewCommentController();
  const filesProvider = new ChangedFilesProvider();
  const reviewManager = new PrReviewSessionManager(filesProvider, commentController);

  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBarItem.command = 'betterDiffReviewer.inbox.focus';
  statusBarItem.tooltip = 'Open PR Review inbox';
  context.subscriptions.push(statusBarItem);

  const inboxProvider = new PrInboxProvider(auth, (count) => {
    if (count > 0) {
      statusBarItem.text = `$(git-pull-request) ${count} PR${count === 1 ? '' : 's'}`;
      statusBarItem.show();
    } else {
      statusBarItem.hide();
    }
  });

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('betterDiffReviewer.inbox', inboxProvider),
    vscode.window.registerTreeDataProvider('betterDiffReviewer.files', filesProvider),
    commentController,
    auth,
    inboxProvider
  );

  const refreshInbox = () => inboxProvider.refresh();

  context.subscriptions.push(
    vscode.commands.registerCommand('betterDiffReviewer.signIn', async () => {
      try {
        const session = await auth.signIn();
        vscode.window.showInformationMessage(`Signed in as ${session.account.label}`);
        refreshInbox();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Sign-in failed';
        vscode.window.showErrorMessage(message);
      }
    }),

    vscode.commands.registerCommand('betterDiffReviewer.refresh', refreshInbox),

    vscode.commands.registerCommand('betterDiffReviewer.openPr', async (pr?: PullRequestSummary) => {
      if (!pr) {
        vscode.window.showErrorMessage('No pull request selected.');
        return;
      }

      const token = await auth.getAccessToken(true);
      if (!token) {
        return;
      }

      try {
        const client = createGitHubClient(token);
        await reviewManager.open(client, pr);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to open PR';
        vscode.window.showErrorMessage(message);
      }
    }),

    vscode.commands.registerCommand('betterDiffReviewer.openChangedFile', async (index: number) => {
      await reviewManager.openChangedFile(index);
    }),

    vscode.commands.registerCommand('betterDiffReviewer.nextFile', async () => {
      await reviewManager.nextFile();
    }),

    vscode.commands.registerCommand('betterDiffReviewer.markFileViewed', () => {
      reviewManager.markCurrentFileViewed();
    }),

    vscode.commands.registerCommand('betterDiffReviewer.submitReview', async () => {
      const session = reviewManager.getSession();
      if (!session) {
        vscode.window.showWarningMessage('No active PR review session.');
        return;
      }

      const token = await auth.getAccessToken(false);
      if (!token) {
        return;
      }

      session.draftComments = commentController.getDraftComments();

      try {
        const client = createGitHubClient(token);
        await promptAndSubmitReview(client, session);
        commentController.clearDrafts();
        session.draftComments = [];
        refreshInbox();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to submit review';
        vscode.window.showErrorMessage(message);
      }
    }),

    vscode.commands.registerCommand('betterDiffReviewer.deleteDraftComment', (thread: vscode.CommentThread) => {
      const context = thread.contextValue ?? '';
      const draftId = context.replace(/^draft-/, '');
      if (draftId) {
        commentController.removeDraft(draftId);
        const session = reviewManager.getSession();
        if (session) {
          session.draftComments = session.draftComments.filter((c) => c.id !== draftId);
        }
      }
    }),

    vscode.commands.registerCommand('betterDiffReviewer.submitDraftComment', (reply: vscode.CommentReply) => {
      commentController.handleCommentReply(reply);
    }),

    vscode.commands.registerCommand('betterDiffReviewer.showPrDetails', async () => {
      const session = reviewManager.getSession();
      if (!session) {
        vscode.window.showWarningMessage('No active PR review session.');
        return;
      }

      const token = await auth.getAccessToken(false);
      if (!token) {
        return;
      }

      const client = createGitHubClient(token);
      const details = await client.getPullRequestDetails(
        session.pr.repoOwner,
        session.pr.repoName,
        session.pr.number
      );

      const panel = vscode.window.createWebviewPanel(
        'betterDiffReviewer.prDetails',
        `PR #${session.pr.number}`,
        vscode.ViewColumn.Beside,
        { enableScripts: false }
      );

      panel.webview.html = renderPrDetailsHtml(session.pr, details);
    }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('betterDiffReviewer.pollIntervalSeconds')) {
        startPolling(inboxProvider);
      }
    }),

    auth.onDidChangeSession(() => refreshInbox())
  );

  vscode.window.onDidChangeWindowState((e) => {
    if (e.focused) {
      refreshInbox();
    }
  });

  startPolling(inboxProvider);
  refreshInbox();
}

function startPolling(inboxProvider: PrInboxProvider): void {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = undefined;
  }
  const intervalMs = getConfiguredPollIntervalMs();
  inboxProvider.startPolling(intervalMs);
}

export function deactivate(): void {
  if (pollInterval) {
    clearInterval(pollInterval);
  }
  statusBarItem?.dispose();
}

function renderPrDetailsHtml(
  pr: PullRequestSummary,
  details: {
    title: string;
    body: string;
    author: string;
    reviewers: string[];
    labels: string[];
    ciStatus: string;
    mergeable: string | null;
  }
): string {
  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return `<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 16px; }
    h1 { font-size: 1.2em; margin-bottom: 8px; }
    .meta { color: var(--vscode-descriptionForeground); margin-bottom: 12px; }
    .section { margin: 12px 0; }
    .label { display: inline-block; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); padding: 2px 8px; border-radius: 4px; margin: 2px; font-size: 0.85em; }
    pre { white-space: pre-wrap; background: var(--vscode-textBlockQuote-background); padding: 12px; border-radius: 4px; }
    a { color: var(--vscode-textLink-foreground); }
  </style>
</head>
<body>
  <h1>#${pr.number} ${escape(details.title)}</h1>
  <div class="meta">
    <div>${escape(pr.repoFullName)} · by ${escape(details.author)}</div>
    <div>CI: ${escape(details.ciStatus)} · Mergeable: ${escape(details.mergeable ?? 'unknown')}</div>
    <div><a href="${escape(pr.url)}">Open on GitHub</a></div>
  </div>
  <div class="section">
    <strong>Reviewers</strong>: ${details.reviewers.map(escape).join(', ') || 'None'}
  </div>
  <div class="section">
    ${details.labels.map((l) => `<span class="label">${escape(l)}</span>`).join('')}
  </div>
  <div class="section">
    <strong>Description</strong>
    <pre>${escape(details.body || '_No description_')}</pre>
  </div>
</body>
</html>`;
}
