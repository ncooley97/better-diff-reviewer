import * as vscode from 'vscode';
import { GitHubAuthService } from '../auth/githubAuth';
import { createGitHubClient } from '../github/client';
import { buildInboxQueries, getWorkspaceRepoFullName } from '../github/queries';
import { PullRequestSummary } from '../types';

type InboxTreeItem = CategoryTreeItem | PrTreeItem | MessageTreeItem | SignInTreeItem;

class CategoryTreeItem extends vscode.TreeItem {
  constructor(
    public readonly label: string,
    public readonly prs: PullRequestSummary[]
  ) {
    super(label, vscode.TreeItemCollapsibleState.Expanded);
    this.contextValue = 'category';
    this.description = String(prs.length);
    this.iconPath = new vscode.ThemeIcon('folder');
  }
}

export class PrTreeItem extends vscode.TreeItem {
  constructor(public readonly pr: PullRequestSummary) {
    super(`#${pr.number} ${pr.title}`, vscode.TreeItemCollapsibleState.None);
    this.description = `${pr.repoFullName} · ${pr.authorLogin}`;
    this.tooltip = `${pr.title}\n${pr.repoFullName}\n${pr.url}`;
    this.contextValue = 'pullRequest';
    this.iconPath = new vscode.ThemeIcon(pr.draft ? 'git-pull-request-draft' : 'git-pull-request');
    this.command = {
      command: 'betterDiffReviewer.openPr',
      title: 'Open PR for Review',
      arguments: [pr],
    };
  }
}

class MessageTreeItem extends vscode.TreeItem {
  constructor(message: string) {
    super(message, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon('info');
  }
}

class SignInTreeItem extends vscode.TreeItem {
  constructor() {
    super('Sign in to GitHub', vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon('account');
    this.command = {
      command: 'betterDiffReviewer.signIn',
      title: 'Sign in to GitHub',
    };
  }
}

export class PrInboxProvider implements vscode.TreeDataProvider<InboxTreeItem>, vscode.Disposable {
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  private categories: Array<{ label: string; prs: PullRequestSummary[] }> = [];
  private pollTimer?: ReturnType<typeof setInterval>;
  private isLoading = false;
  private lastError?: string;

  constructor(
    private readonly auth: GitHubAuthService,
    private readonly onCountChange: (count: number) => void
  ) {}

  refresh(): void {
    this.changeEmitter.fire();
    void this.loadInbox();
  }

  startPolling(intervalMs: number): void {
    this.stopPolling();
    this.pollTimer = setInterval(() => void this.loadInbox(), intervalMs);
  }

  stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  async loadInbox(): Promise<void> {
    if (this.isLoading) {
      return;
    }

    this.isLoading = true;
    try {
      const token = await this.auth.getAccessToken(false);
      if (!token) {
        this.categories = [];
        this.lastError = undefined;
        this.onCountChange(0);
        this.changeEmitter.fire();
        return;
      }

      const workspaceRepo = await getWorkspaceRepoFullName();
      const queries = buildInboxQueries(workspaceRepo);
      const client = createGitHubClient(token);

      const results = await Promise.all(
        queries.map(async (q) => {
          try {
            const prs = await client.searchPullRequests(q.query);
            return { label: q.label, prs };
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Search failed';
            return { label: q.label, prs: [], error: message };
          }
        })
      );

      this.categories = results.map((r) => ({ label: r.label, prs: dedupePullRequests(r.prs) }));
      const total = this.categories.reduce((sum, c) => sum + c.prs.length, 0);
      this.onCountChange(total);
      this.lastError = undefined;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : 'Failed to load inbox';
      this.categories = [];
      this.onCountChange(0);
    } finally {
      this.isLoading = false;
      this.changeEmitter.fire();
    }
  }

  getTreeItem(element: InboxTreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: InboxTreeItem): Promise<InboxTreeItem[]> {
    if (!element) {
      const session = await this.auth.getSession(false);
      if (!session) {
        return [new SignInTreeItem()];
      }

      if (this.categories.length === 0 && !this.isLoading) {
        await this.loadInbox();
      }

      if (this.lastError) {
        return [new MessageTreeItem(this.lastError)];
      }

      if (this.isLoading && this.categories.length === 0) {
        return [new MessageTreeItem('Loading pull requests...')];
      }

      const nonEmpty = this.categories.filter((c) => c.prs.length > 0);
      if (nonEmpty.length === 0) {
        return [new MessageTreeItem('No pull requests awaiting your review')];
      }

      return nonEmpty.map((c) => new CategoryTreeItem(c.label, c.prs));
    }

    if (element instanceof CategoryTreeItem) {
      return element.prs.map((pr) => new PrTreeItem(pr));
    }

    return [];
  }

  dispose(): void {
    this.stopPolling();
    this.changeEmitter.dispose();
  }
}

function dedupePullRequests(prs: PullRequestSummary[]): PullRequestSummary[] {
  const seen = new Set<string>();
  const result: PullRequestSummary[] = [];

  for (const pr of prs) {
    const key = `${pr.repoFullName}#${pr.number}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(pr);
    }
  }

  return result;
}
