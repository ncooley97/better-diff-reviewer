import * as vscode from 'vscode';
import { GITHUB_SCOPES } from '../types';

export class GitHubAuthService implements vscode.Disposable {
  private sessionChangeEmitter = new vscode.EventEmitter<vscode.AuthenticationSession | undefined>();
  readonly onDidChangeSession = this.sessionChangeEmitter.event;

  constructor(private readonly context: vscode.ExtensionContext) {
    context.subscriptions.push(
      vscode.authentication.onDidChangeSessions((e) => {
        if (e.provider.id === 'github' || e.provider.id === 'github-enterprise') {
          void this.getSession(false).then((session) => this.sessionChangeEmitter.fire(session));
        }
      })
    );
  }

  async getSession(createIfNone = false): Promise<vscode.AuthenticationSession | undefined> {
    const providers = ['github', 'github-enterprise'] as const;

    for (const provider of providers) {
      try {
        const session = await vscode.authentication.getSession(provider, [...GITHUB_SCOPES], {
          createIfNone,
          silent: !createIfNone,
        });
        if (session) {
          return session;
        }
      } catch {
        // Try next provider.
      }
    }

    return undefined;
  }

  async signIn(): Promise<vscode.AuthenticationSession> {
    const session = await this.getSession(true);
    if (!session) {
      throw new Error('GitHub sign-in was cancelled or failed.');
    }
    this.sessionChangeEmitter.fire(session);
    return session;
  }

  async getAccessToken(createIfNone = false): Promise<string | undefined> {
    const session = await this.getSession(createIfNone);
    return session?.accessToken;
  }

  getAccountLabel(session?: vscode.AuthenticationSession): string {
    return session?.account.label ?? 'Not signed in';
  }

  dispose(): void {
    this.sessionChangeEmitter.dispose();
  }
}
