import { execFile } from 'child_process';
import * as fs from 'fs/promises';
import * as path from 'path';
import { promisify } from 'util';
import * as vscode from 'vscode';
import { getWorktreeDirectory } from '../github/queries';

const execFileAsync = promisify(execFile);

export class GitWorktreeManager {
  async ensureWorktree(
    repoRoot: string,
    prNumber: number,
    headRef: string,
    baseRef: string
  ): Promise<{ worktreePath: string; headRef: string; baseRef: string }> {
    const worktreeRoot = this.resolveWorktreeRoot(repoRoot);
    const worktreePath = path.join(worktreeRoot, `pr-${prNumber}`);
    const localRef = `better-diff-reviewer/pr-${prNumber}`;

    await fs.mkdir(worktreeRoot, { recursive: true });

    const exists = await this.pathExists(worktreePath);
    if (!exists) {
      await this.runGit(repoRoot, ['fetch', 'origin', `pull/${prNumber}/head:${localRef}`]);
      await this.runGit(repoRoot, ['worktree', 'add', '--detach', worktreePath, localRef]);
    }

    return { worktreePath, headRef: localRef, baseRef };
  }

  async removeWorktree(repoRoot: string, prNumber: number): Promise<void> {
    const worktreeRoot = this.resolveWorktreeRoot(repoRoot);
    const worktreePath = path.join(worktreeRoot, `pr-${prNumber}`);
    const localRef = `better-diff-reviewer/pr-${prNumber}`;

    if (await this.pathExists(worktreePath)) {
      try {
        await this.runGit(repoRoot, ['worktree', 'remove', '--force', worktreePath]);
      } catch {
        await fs.rm(worktreePath, { recursive: true, force: true });
      }
    }

    try {
      await this.runGit(repoRoot, ['branch', '-D', localRef]);
    } catch {
      // Branch may already be gone.
    }
  }

  private resolveWorktreeRoot(repoRoot: string): string {
    const configured = getWorktreeDirectory();
    if (configured.trim()) {
      return configured;
    }
    return path.join(path.dirname(repoRoot), '.better-diff-reviewer-worktrees');
  }

  private async pathExists(target: string): Promise<boolean> {
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }

  private async runGit(cwd: string, args: string[]): Promise<string> {
    const { stdout } = await execFileAsync('git', args, { cwd, maxBuffer: 10 * 1024 * 1024 });
    return stdout.trim();
  }
}

export async function findRepoRootForPullRequest(
  owner: string,
  repo: string
): Promise<string | undefined> {
  const gitExtension = vscode.extensions.getExtension('vscode.git')?.exports;
  if (!gitExtension) {
    return undefined;
  }

  const api = gitExtension.getAPI(1);
  for (const repository of api.repositories) {
    const remotes: Array<{ fetchUrl?: string }> = repository.state.remotes ?? [];
    for (const remote of remotes) {
      if (!remote.fetchUrl) {
        continue;
      }
      const match = remote.fetchUrl.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?$/);
      if (match && match[1].toLowerCase() === owner.toLowerCase() && match[2].toLowerCase() === repo.toLowerCase()) {
        return repository.rootUri.fsPath;
      }
    }
  }

  const pick = await vscode.window.showWorkspaceFolderPick();
  return pick?.uri.fsPath;
}
