import * as vscode from 'vscode';
import { GitHubClient } from '../github/client';
import { ChangedFilesProvider } from '../inbox/changedFilesProvider';
import { ActiveReviewSession, PullRequestSummary } from '../types';
import { ReviewCommentController } from './commentController';
import { openFileDiff, openFirstChangedFile } from './diffProvider';
import { findRepoRootForPullRequest, GitWorktreeManager } from './gitWorktreeManager';

export class PrReviewSessionManager {
  private session?: ActiveReviewSession;
  private readonly worktreeManager = new GitWorktreeManager();

  constructor(
    private readonly filesProvider: ChangedFilesProvider,
    private readonly commentController: ReviewCommentController
  ) {
    this.commentController.setOnDraftAdded((draft) => {
      if (this.session) {
        this.session.draftComments.push(draft);
      }
    });
  }

  getSession(): ActiveReviewSession | undefined {
    return this.session;
  }

  isActive(): boolean {
    return !!this.session;
  }

  async open(
    client: GitHubClient,
    pr: PullRequestSummary
  ): Promise<void> {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Opening PR #${pr.number} for review...`,
        cancellable: false,
      },
      async () => {
        const refs = await client.getPullRequestRefs(pr.repoOwner, pr.repoName, pr.number);
        const files = await client.listChangedFiles(pr.repoOwner, pr.repoName, pr.number);
        const existingComments = await client.listReviewComments(pr.repoOwner, pr.repoName, pr.number);

        const repoRoot = await findRepoRootForPullRequest(pr.repoOwner, pr.repoName);
        if (!repoRoot) {
          throw new Error(
            `No local clone found for ${pr.repoFullName}. Open the repository in Cursor first.`
          );
        }

        const { worktreePath } = await this.worktreeManager.ensureWorktree(
          repoRoot,
          pr.number,
          refs.headRef,
          refs.baseRef
        );

        this.session = {
          pr,
          baseRef: refs.baseRef,
          headRef: refs.headRef,
          headSha: refs.headSha,
          repoRoot,
          worktreePath,
          files,
          currentFileIndex: 0,
          draftComments: [],
        };

        await vscode.commands.executeCommand('setContext', 'betterDiffReviewer.reviewActive', true);

        this.filesProvider.setFiles(files);
        this.commentController.clearDrafts();
        this.commentController.enableDraftComments(pr, worktreePath);
        await this.commentController.hydrateExistingComments(existingComments, worktreePath);

        const index = await openFirstChangedFile(pr, files, worktreePath, repoRoot, refs.baseRef);
        this.session.currentFileIndex = index;

        await vscode.commands.executeCommand('betterDiffReviewer.files.focus');
      }
    );
  }

  async openChangedFile(index: number): Promise<void> {
    if (!this.session?.worktreePath) {
      return;
    }

    const file = this.session.files[index];
    if (!file) {
      return;
    }

    await openFileDiff(
      this.session.pr,
      file,
      this.session.worktreePath,
      this.session.repoRoot,
      this.session.baseRef
    );
    this.session.currentFileIndex = index;
  }

  async nextFile(): Promise<void> {
    if (!this.session) {
      return;
    }

    const start = this.session.currentFileIndex + 1;
    for (let i = start; i < this.session.files.length; i++) {
      if (this.session.files[i].status !== 'removed') {
        await this.openChangedFile(i);
        return;
      }
    }

    vscode.window.showInformationMessage('No more changed files in this PR.');
  }

  markCurrentFileViewed(): void {
    if (!this.session) {
      return;
    }
    this.filesProvider.markViewed(this.session.currentFileIndex);
    if (this.session.files[this.session.currentFileIndex]) {
      this.session.files[this.session.currentFileIndex].viewed = true;
    }
  }

  async close(): Promise<void> {
    if (!this.session) {
      return;
    }

    const repoRoot = this.session.worktreePath
      ? await findRepoRootForPullRequest(this.session.pr.repoOwner, this.session.pr.repoName)
      : undefined;

    if (repoRoot) {
      await this.worktreeManager.removeWorktree(repoRoot, this.session.pr.number);
    }

    this.commentController.clearDrafts();
    this.filesProvider.setFiles([]);
    this.session = undefined;
    await vscode.commands.executeCommand('setContext', 'betterDiffReviewer.reviewActive', false);
  }
}
