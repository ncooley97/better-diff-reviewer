import * as vscode from 'vscode';
import { GitHubClient } from '../github/client';
import { ActiveReviewSession, DraftReviewComment, ReviewEvent } from '../types';

export async function submitReview(
  client: GitHubClient,
  session: ActiveReviewSession,
  event: ReviewEvent,
  summaryBody?: string
): Promise<void> {
  if (event === 'REQUEST_CHANGES' && !summaryBody?.trim() && session.draftComments.length === 0) {
    throw new Error('Request Changes requires a summary comment or inline comments.');
  }

  const reviewId = await client.createPendingReview(session.pr.nodeId);

  for (const comment of session.draftComments) {
    await client.addReviewComment(reviewId, session.headSha, comment);
  }

  await client.submitReview(reviewId, event, summaryBody);
}

export async function promptAndSubmitReview(
  client: GitHubClient,
  session: ActiveReviewSession
): Promise<void> {
  const choice = await vscode.window.showQuickPick(
    [
      { label: 'Approve', event: 'APPROVE' as ReviewEvent, description: 'Approve merging these changes' },
      { label: 'Request Changes', event: 'REQUEST_CHANGES' as ReviewEvent, description: 'Must address before merge' },
      { label: 'Comment', event: 'COMMENT' as ReviewEvent, description: 'General feedback without approval' },
    ],
    { placeHolder: `Submit review for PR #${session.pr.number}` }
  );

  if (!choice) {
    return;
  }

  let summaryBody: string | undefined;
  if (choice.event !== 'APPROVE' || session.draftComments.length === 0) {
    summaryBody = await vscode.window.showInputBox({
      prompt: 'Review summary (optional for approve, required for request changes)',
      placeHolder: 'Overall feedback...',
    }) ?? undefined;
  }

  if (choice.event === 'REQUEST_CHANGES' && !summaryBody?.trim() && session.draftComments.length === 0) {
    vscode.window.showErrorMessage('Request Changes requires a summary or inline comments.');
    return;
  }

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Submitting review on PR #${session.pr.number}...`,
    },
    async () => {
      await submitReview(client, session, choice.event, summaryBody);
    }
  );

  vscode.window.showInformationMessage(`Review submitted: ${choice.label}`);
}

export function mergeDraftComments(
  session: ActiveReviewSession,
  additional: DraftReviewComment[]
): DraftReviewComment[] {
  const byId = new Map(session.draftComments.map((c) => [c.id, c]));
  for (const comment of additional) {
    byId.set(comment.id, comment);
  }
  return [...byId.values()];
}
