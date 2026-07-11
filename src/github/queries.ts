import * as vscode from 'vscode';
import { INBOX_CATEGORIES, InboxQueryDefinition } from '../types';

export function getConfiguredPollIntervalMs(): number {
  const seconds = vscode.workspace
    .getConfiguration('betterDiffReviewer')
    .get<number>('pollIntervalSeconds', 90);
  return Math.max(30, seconds) * 1000;
}

export function getWorktreeDirectory(): string {
  return vscode.workspace.getConfiguration('betterDiffReviewer').get<string>('worktreeDirectory', '');
}

export function getInboxMode(): 'global' | 'workspace' | 'both' {
  return vscode.workspace.getConfiguration('betterDiffReviewer').get<'global' | 'workspace' | 'both'>('inboxMode', 'both');
}

export function buildInboxQueries(workspaceRepo?: string): InboxQueryDefinition[] {
  const mode = getInboxMode();
  const custom = vscode.workspace
    .getConfiguration('betterDiffReviewer')
    .get<Array<{ label: string; query: string }>>('customQueries', []);

  const queries: InboxQueryDefinition[] = [];

  if (mode === 'global' || mode === 'both') {
    queries.push(
      {
        label: INBOX_CATEGORIES.REVIEW_REQUESTED,
        query: 'is:open is:pr review-requested:@me',
        scope: 'global',
      },
      {
        label: INBOX_CATEGORIES.USER_REVIEW_REQUESTED,
        query: 'is:open is:pr user-review-requested:@me',
        scope: 'global',
      },
      {
        label: INBOX_CATEGORIES.TEAM_REVIEW_REQUESTED,
        query: 'is:open is:pr team-review-requested-user:@me',
        scope: 'global',
      },
      {
        label: INBOX_CATEGORIES.MENTIONS,
        query: 'is:open is:pr mentions:@me',
        scope: 'global',
      }
    );
  }

  if ((mode === 'workspace' || mode === 'both') && workspaceRepo) {
    queries.push(
      {
        label: INBOX_CATEGORIES.WORKSPACE_REVIEW_REQUESTED,
        query: `is:open is:pr review-requested:@me repo:${workspaceRepo}`,
        scope: 'workspace',
      },
      {
        label: INBOX_CATEGORIES.WORKSPACE_MENTIONS,
        query: `is:open is:pr mentions:@me repo:${workspaceRepo}`,
        scope: 'workspace',
      }
    );
  }

  for (const item of custom) {
    if (item.label && item.query) {
      queries.push({
        label: item.label,
        query: item.query,
        scope: 'global',
      });
    }
  }

  return queries;
}

export async function getWorkspaceRepoFullName(): Promise<string | undefined> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    return undefined;
  }

  const gitExtension = vscode.extensions.getExtension('vscode.git')?.exports;
  if (!gitExtension) {
    return undefined;
  }

  const api = gitExtension.getAPI(1);
  const repo = api.repositories.find((r: { rootUri: { fsPath: string } }) => r.rootUri.fsPath === folder.uri.fsPath);
  if (!repo) {
    return undefined;
  }

  const remotes: Array<{ name: string; fetchUrl?: string }> = repo.state.remotes ?? [];
  const origin = remotes.find((r) => r.name === 'origin') ?? remotes[0];
  if (!origin?.fetchUrl) {
    return undefined;
  }

  return parseGitHubRemote(origin.fetchUrl);
}

function parseGitHubRemote(url: string): string | undefined {
  const sshMatch = url.match(/git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/);
  if (sshMatch) {
    return `${sshMatch[1]}/${sshMatch[2]}`;
  }

  const httpsMatch = url.match(/github\.com\/([^/]+)\/(.+?)(?:\.git)?$/);
  if (httpsMatch) {
    return `${httpsMatch[1]}/${httpsMatch[2]}`;
  }

  return undefined;
}
