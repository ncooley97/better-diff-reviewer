import * as vscode from 'vscode';
import { EXTENSION_ID, DraftReviewComment, PullRequestSummary } from '../types';

export class ReviewCommentController implements vscode.Disposable {
  private readonly controller: vscode.CommentController;
  private draftThreads = new Map<string, vscode.CommentThread>();
  private onDraftAdded?: (comment: DraftReviewComment) => void;
  private worktreePath = '';

  constructor() {
    this.controller = vscode.comments.createCommentController(EXTENSION_ID, 'PR Review');
    this.controller.commentingRangeProvider = {
      provideCommentingRanges: (document) => {
        const lineCount = document.lineCount;
        return {
          enableFileComments: false,
          ranges: [new vscode.Range(0, 0, lineCount - 1, 0)],
        };
      },
    };
  }

  setOnDraftAdded(handler: (comment: DraftReviewComment) => void): void {
    this.onDraftAdded = handler;
  }

  async hydrateExistingComments(
    comments: Array<{
      id: string;
      path: string;
      line: number | null;
      side: 'LEFT' | 'RIGHT';
      body: string;
      author: string;
      createdAt: string;
    }>,
    worktreePath: string
  ): Promise<void> {
    this.clearDrafts();
    this.worktreePath = worktreePath;

    for (const comment of comments) {
      if (!comment.line) {
        continue;
      }

      const uri = vscode.Uri.file(`${worktreePath}/${comment.path}`);
      const range = new vscode.Range(comment.line - 1, 0, comment.line - 1, 0);
      const thread = this.controller.createCommentThread(uri, range, [
        {
          body: comment.body,
          mode: vscode.CommentMode.Preview,
          author: { name: comment.author },
          contextValue: 'existing',
        },
      ]);
      thread.canReply = true;
      thread.collapsibleState = vscode.CommentThreadCollapsibleState.Collapsed;
    }
  }

  enableDraftComments(pr: PullRequestSummary, worktreePath: string): void {
    this.worktreePath = worktreePath;
    this.controller.options = { prompt: `Add review comment on PR #${pr.number}` };
  }

  handleCommentReply(reply: vscode.CommentReply): void {
    const text = reply.text.trim();
    if (!text) {
      return;
    }

    const thread = reply.thread;
    const relativePath = this.relativePath(thread.uri);
    const line = (thread.range?.start.line ?? 0) + 1;

    const draft: DraftReviewComment = {
      id: `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      path: relativePath,
      line,
      side: 'RIGHT',
      body: text,
    };

    thread.comments = [
      {
        body: draft.body,
        mode: vscode.CommentMode.Preview,
        author: { name: 'You (draft)' },
        contextValue: 'draft',
      },
    ];
    thread.label = 'Draft';
    thread.contextValue = `draft-${draft.id}`;

    this.draftThreads.set(draft.id, thread);
    this.onDraftAdded?.(draft);
  }

  getDraftComments(): DraftReviewComment[] {
    const drafts: DraftReviewComment[] = [];
    for (const [id, thread] of this.draftThreads) {
      const body = thread.comments[0]?.body;
      if (!body) {
        continue;
      }
      drafts.push({
        id,
        path: this.relativePath(thread.uri),
        line: (thread.range?.start.line ?? 0) + 1,
        side: 'RIGHT',
        body: typeof body === 'string' ? body : body.value,
      });
    }
    return drafts;
  }

  removeDraft(draftId: string): void {
    const thread = this.draftThreads.get(draftId);
    if (thread) {
      thread.dispose();
      this.draftThreads.delete(draftId);
    }
  }

  clearDrafts(): void {
    for (const thread of this.draftThreads.values()) {
      thread.dispose();
    }
    this.draftThreads.clear();
  }

  private relativePath(uri: vscode.Uri): string {
    if (this.worktreePath && uri.fsPath.startsWith(this.worktreePath)) {
      return uri.fsPath.slice(this.worktreePath.length + 1);
    }
    return vscode.workspace.asRelativePath(uri).replace(/^\//, '');
  }

  dispose(): void {
    this.clearDrafts();
    this.controller.dispose();
  }
}
