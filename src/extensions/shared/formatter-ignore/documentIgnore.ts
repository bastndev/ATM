import * as path from 'path';
import * as vscode from 'vscode';
import { isFileIgnored } from './ignoreResolver';

export function getWorkspaceRoot(document: vscode.TextDocument): string {
	return vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath
		?? (document.uri.scheme === 'file' ? path.dirname(document.uri.fsPath) : process.cwd());
}

export function getIgnorePath(scope: vscode.TextDocument | vscode.Uri): string {
	return vscode.workspace.getConfiguration(undefined, scope).get<string>('atm.formatter.ignorePath', '.atmignore');
}

export async function isDocumentIgnored(document: vscode.TextDocument): Promise<boolean> {
	return document.uri.scheme === 'file' && isFileIgnored(document.uri.fsPath, getWorkspaceRoot(document), getIgnorePath(document));
}
