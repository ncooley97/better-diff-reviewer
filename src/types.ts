export const GITHUB_SCOPES = ['repo', 'read:user'] as const;

export const EXTENSION_ID = 'better-diff-reviewer';

export const INBOX_CATEGORIES = {
  REVIEW_REQUESTED: 'Waiting For My Review',
  USER_REVIEW_REQUESTED: 'Directly Requested',
  TEAM_REVIEW_REQUESTED: 'Team Review Requests',
  MENTIONS: 'Mentioned Me',
  WORKSPACE_REVIEW_REQUESTED: 'This Repo — Review Requested',
  WORKSPACE_MENTIONS: 'This Repo — Mentions',
} as const;

export type InboxCategory = (typeof INBOX_CATEGORIES)[keyof typeof INBOX_CATEGORIES];

export type PullRequestState = 'open' | 'closed';

export interface PullRequestSummary {
  id: number;
  nodeId: string;
  number: number;
  title: string;
  url: string;
  state: PullRequestState;
  authorLogin: string;
  repoOwner: string;
  repoName: string;
  repoFullName: string;
  updatedAt: string;
  draft: boolean;
}

export interface ChangedFile {
  path: string;
  status: 'added' | 'removed' | 'modified' | 'renamed' | 'copied' | 'changed' | 'unchanged';
  previousFilename?: string;
  viewed: boolean;
}

export interface DraftReviewComment {
  id: string;
  path: string;
  line: number;
  side: 'LEFT' | 'RIGHT';
  body: string;
  startLine?: number;
  startSide?: 'LEFT' | 'RIGHT';
}

export interface ReviewCommentThread {
  id: string;
  path: string;
  line: number;
  side: 'LEFT' | 'RIGHT';
  comments: Array<{
    id: string;
    body: string;
    author: string;
    createdAt: string;
    isDraft: boolean;
  }>;
}

export interface ActiveReviewSession {
  pr: PullRequestSummary;
  baseRef: string;
  headRef: string;
  headSha: string;
  repoRoot: string;
  worktreePath?: string;
  files: ChangedFile[];
  currentFileIndex: number;
  draftComments: DraftReviewComment[];
  pendingReviewId?: string;
}

export type ReviewEvent = 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';

export interface InboxQueryDefinition {
  label: string;
  query: string;
  scope: 'global' | 'workspace';
}
