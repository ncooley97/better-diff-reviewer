import * as vscode from 'vscode';
import { ChangedFile } from '../types';

export class ChangedFileTreeItem extends vscode.TreeItem {
  constructor(
    public readonly file: ChangedFile,
    public readonly index: number
  ) {
    super(file.path, vscode.TreeItemCollapsibleState.None);
    this.description = file.status;
    this.contextValue = 'changedFile';
    this.iconPath = new vscode.ThemeIcon(file.viewed ? 'pass-filled' : 'file');
    this.command = {
      command: 'betterDiffReviewer.openChangedFile',
      title: 'Open Changed File',
      arguments: [index],
    };
  }
}

export class ChangedFilesProvider implements vscode.TreeDataProvider<ChangedFileTreeItem> {
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  private files: ChangedFile[] = [];

  setFiles(files: ChangedFile[]): void {
    this.files = files;
    this.changeEmitter.fire();
  }

  markViewed(index: number): void {
    if (this.files[index]) {
      this.files[index].viewed = true;
      this.changeEmitter.fire();
    }
  }

  getFiles(): ChangedFile[] {
    return this.files;
  }

  getTreeItem(element: ChangedFileTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): ChangedFileTreeItem[] {
    return this.files.map((file, index) => new ChangedFileTreeItem(file, index));
  }
}
