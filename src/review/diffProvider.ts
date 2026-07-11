import * as path from 'path';
import * as vscode from 'vscode';
import { ChangedFile, PullRequestSummary } from '../types';

export async function openFileDiff(
  pr: PullRequestSummary,
  file: ChangedFile,
  worktreePath: string,
  repoRoot: string,
  baseRef: string
): Promise<void> {
  const headUri = vscode.Uri.file(path.join(worktreePath, file.path));

  if (file.status === 'added') {
    await vscode.window.showTextDocument(headUri, { preview: false });
    return;
  }

  const baseUri = vscode.Uri.from({
    scheme: 'git',
    path: `/${file.path}`,
    query: JSON.stringify({ path: path.join(repoRoot, file.path), ref: baseRef }),
  });

  const title = `${file.path} (#${pr.number})`;
  await vscode.commands.executeCommand('vscode.diff', baseUri, headUri, title, { preview: false });
}

export async function openFirstChangedFile(
  pr: PullRequestSummary,
  files: ChangedFile[],
  worktreePath: string,
  repoRoot: string,
  baseRef: string
): Promise<number> {
  const first = files.find((f) => f.status !== 'removed');
  if (!first) {
    return 0;
  }

  await openFileDiff(pr, first, worktreePath, repoRoot, baseRef);
  return files.indexOf(first);
}
