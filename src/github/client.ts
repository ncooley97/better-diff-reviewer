import { graphql } from '@octokit/graphql';
import { Octokit } from '@octokit/rest';
import { ChangedFile, DraftReviewComment, PullRequestSummary, PullRequestState, ReviewEvent } from '../types';

interface SearchIssueItem {
  id: number;
  node_id: string;
  number: number;
  title: string;
  html_url: string;
  state: string;
  updated_at: string;
  draft?: boolean;
  user?: { login: string } | null;
  repository_url: string;
}

export class GitHubClient {
  private rest?: Octokit;
  private gql?: typeof graphql;

  constructor(accessToken: string) {
    this.rest = new Octokit({ auth: accessToken });
    this.gql = graphql.defaults({
      headers: { authorization: `token ${accessToken}` },
    });
  }

  async searchPullRequests(query: string): Promise<PullRequestSummary[]> {
    if (!this.rest) {
      return [];
    }

    const response = await this.rest.search.issuesAndPullRequests({
      q: query,
      per_page: 50,
      sort: 'updated',
      order: 'desc',
    });

    return response.data.items
      .filter((item) => item.pull_request)
      .map((item) => this.toSummary(item as SearchIssueItem));
  }

  async getPullRequest(owner: string, repo: string, number: number): Promise<PullRequestSummary> {
    if (!this.rest) {
      throw new Error('GitHub client not initialized');
    }

    const { data } = await this.rest.pulls.get({ owner, repo, pull_number: number });
    return {
      id: data.id,
      nodeId: data.node_id,
      number: data.number,
      title: data.title,
      url: data.html_url,
      state: data.state as PullRequestState,
      authorLogin: data.user?.login ?? 'unknown',
      repoOwner: owner,
      repoName: repo,
      repoFullName: `${owner}/${repo}`,
      updatedAt: data.updated_at,
      draft: data.draft ?? false,
    };
  }

  async getPullRequestRefs(owner: string, repo: string, number: number): Promise<{
    baseRef: string;
    headRef: string;
    headSha: string;
  }> {
    if (!this.rest) {
      throw new Error('GitHub client not initialized');
    }

    const { data } = await this.rest.pulls.get({ owner, repo, pull_number: number });
    return {
      baseRef: data.base.ref,
      headRef: data.head.ref,
      headSha: data.head.sha,
    };
  }

  async listChangedFiles(owner: string, repo: string, number: number): Promise<ChangedFile[]> {
    if (!this.rest) {
      return [];
    }

    const files = await this.rest.paginate(this.rest.pulls.listFiles, {
      owner,
      repo,
      pull_number: number,
      per_page: 100,
    });

    return files.map((file) => ({
      path: file.filename,
      status: file.status as ChangedFile['status'],
      previousFilename: file.previous_filename,
      viewed: false,
    }));
  }

  async getPullRequestDetails(owner: string, repo: string, number: number): Promise<{
    title: string;
    body: string;
    author: string;
    reviewers: string[];
    labels: string[];
    ciStatus: string;
    mergeable: string | null;
  }> {
    if (!this.rest || !this.gql) {
      throw new Error('GitHub client not initialized');
    }

    const [{ data: pr }, checks] = await Promise.all([
      this.rest.pulls.get({ owner, repo, pull_number: number }),
      this.rest.pulls
        .get({ owner, repo, pull_number: number })
        .then(({ data }) =>
          this.rest!.checks.listForRef({ owner, repo, ref: data.head.sha }).catch(() => null)
        ),
    ]);

    const reviewers = [
      ...(pr.requested_reviewers ?? []).map((r) => r.login),
      ...(pr.requested_teams ?? []).map((t) => `team:${t.slug}`),
    ];

    let ciStatus = 'unknown';
    if (checks?.data.check_runs?.length) {
      const runs = checks.data.check_runs;
      if (runs.every((r) => r.status === 'completed' && r.conclusion === 'success')) {
        ciStatus = 'passing';
      } else if (runs.some((r) => r.conclusion === 'failure')) {
        ciStatus = 'failing';
      } else {
        ciStatus = 'pending';
      }
    }

    return {
      title: pr.title,
      body: pr.body ?? '',
      author: pr.user?.login ?? 'unknown',
      reviewers,
      labels: (pr.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name ?? '')),
      ciStatus,
      mergeable: pr.mergeable_state ?? null,
    };
  }

  async listReviewComments(owner: string, repo: string, number: number): Promise<
    Array<{
      id: string;
      path: string;
      line: number | null;
      side: 'LEFT' | 'RIGHT';
      body: string;
      author: string;
      createdAt: string;
    }>
  > {
    if (!this.rest) {
      return [];
    }

    const comments = await this.rest.paginate(this.rest.pulls.listReviewComments, {
      owner,
      repo,
      pull_number: number,
      per_page: 100,
    });

    return comments.map((c) => ({
      id: String(c.id),
      path: c.path,
      line: c.line ?? c.original_line ?? null,
      side: (c.side?.toUpperCase() === 'LEFT' ? 'LEFT' : 'RIGHT') as 'LEFT' | 'RIGHT',
      body: c.body,
      author: c.user?.login ?? 'unknown',
      createdAt: c.created_at,
    }));
  }

  async createPendingReview(pullRequestNodeId: string): Promise<string> {
    if (!this.gql) {
      throw new Error('GitHub client not initialized');
    }

    const result = await this.gql<{ addPullRequestReview: { pullRequestReview: { id: string } } }>(
      `mutation($pullRequestId: ID!) {
        addPullRequestReview(input: { pullRequestId: $pullRequestId }) {
          pullRequestReview { id }
        }
      }`,
      { pullRequestId: pullRequestNodeId }
    );

    return result.addPullRequestReview.pullRequestReview.id;
  }

  async addReviewComment(
    reviewId: string,
    commitOid: string,
    comment: DraftReviewComment
  ): Promise<void> {
    if (!this.gql) {
      throw new Error('GitHub client not initialized');
    }

    await this.gql(
      `mutation($input: AddPullRequestReviewCommentInput!) {
        addPullRequestReviewComment(input: $input) { clientMutationId }
      }`,
      {
        input: {
          pullRequestReviewId: reviewId,
          commitOID: commitOid,
          path: comment.path,
          body: comment.body,
          line: comment.line,
          side: comment.side,
          startLine: comment.startLine,
          startSide: comment.startSide,
        },
      }
    );
  }

  async submitReview(reviewId: string, event: ReviewEvent, body?: string): Promise<void> {
    if (!this.gql) {
      throw new Error('GitHub client not initialized');
    }

    const input: Record<string, string> = {
      pullRequestReviewId: reviewId,
      event,
    };

    if (body?.trim()) {
      input.body = body.trim();
    }

    await this.gql(
      `mutation($input: SubmitPullRequestReviewInput!) {
        submitPullRequestReview(input: $input) {
          pullRequestReview { state }
        }
      }`,
      { input }
    );
  }

  private toSummary(item: SearchIssueItem): PullRequestSummary {
    const repoMatch = item.repository_url.match(/repos\/([^/]+)\/([^/]+)$/);
    const owner = repoMatch?.[1] ?? 'unknown';
    const name = repoMatch?.[2] ?? 'unknown';

    return {
      id: item.id,
      nodeId: item.node_id,
      number: item.number,
      title: item.title,
      url: item.html_url,
      state: item.state as PullRequestState,
      authorLogin: item.user?.login ?? 'unknown',
      repoOwner: owner,
      repoName: name,
      repoFullName: `${owner}/${name}`,
      updatedAt: item.updated_at,
      draft: item.draft ?? false,
    };
  }
}

export function createGitHubClient(accessToken: string): GitHubClient {
  return new GitHubClient(accessToken);
}
