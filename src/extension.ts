import * as vscode from 'vscode';
import { Agent, fetch, Response } from 'undici';

const outputChannel = vscode.window.createOutputChannel('Resource Translator');

type ResourcePayload = {
	resource: string;
	translations: {
		no: string;
		en: string;
	};
	metadata?: {
		filePath: string;
		languageId: string;
		selection: {
			startLine: number;
			startCharacter: number;
			endLine: number;
			endCharacter: number;
		};
	};
};

export function activate(context: vscode.ExtensionContext) {
	const disposable = vscode.commands.registerCommand('jht-resource-generator.createResource', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showWarningMessage('No active editor found.');
			return;
		}

		const selection = editor.selection;
		const selectedText = editor.document.getText(selection).trim();
		if (!selectedText) {
			vscode.window.showInformationMessage('Select some text to send to the resource API.');
			return;
		}

		const config = vscode.workspace.getConfiguration('resourceTranslator');
		const endpoint = config.get<string>('apiEndpoint')?.trim();
		const token = config.get<string>('apiToken')?.trim();
		const includeMetadata = config.get<boolean>('includeMetadata', true);
		const allowInsecure = config.get<boolean>('allowInsecureCertificates', false);

		if (!endpoint) {
			vscode.window.showErrorMessage('Set resourceTranslator.apiEndpoint in settings before using this command.');
			return;
		}

		const translationNo = await vscode.window.showInputBox({
			prompt: 'Norwegian translation (no)',
			value: selectedText,
			ignoreFocusOut: true
		});
		if (translationNo === undefined) {
			return; // user cancelled
		}

		const translationEn = await vscode.window.showInputBox({
			prompt: 'English translation (en)',
			value: selectedText,
			ignoreFocusOut: true
		});
		if (translationEn === undefined) {
			return; // user cancelled
		}

		const payload: ResourcePayload = {
			resource: selectedText,
			translations: {
				no: translationNo,
				en: translationEn
			}
		};

		if (includeMetadata) {
			payload.metadata = {
				filePath: editor.document.uri.fsPath,
				languageId: editor.document.languageId,
				selection: {
					startLine: selection.start.line + 1,
					startCharacter: selection.start.character + 1,
					endLine: selection.end.line + 1,
					endCharacter: selection.end.character + 1
				}
			};
		}

		await vscode.window.withProgress({
			location: vscode.ProgressLocation.Notification,
			title: 'Sending resource to API...',
			cancellable: false
		}, async () => {
			try {
				const headers: Record<string, string> = {
					'Content-Type': 'application/json'
				};
				if (token) {
					headers.Authorization = `Bearer ${token}`;
				}

				outputChannel.appendLine(`[resourceTranslator] POST ${endpoint}`);
				outputChannel.appendLine(JSON.stringify(payload, null, 2));

				const dispatcher = allowInsecure ? new Agent({ connect: { rejectUnauthorized: false } }) : undefined;
				if (allowInsecure) {
					outputChannel.appendLine('[resourceTranslator] allowInsecureCertificates=true (TLS verification disabled)');
				}

				const response = await fetch(endpoint, {
					method: 'POST',
					headers,
					body: JSON.stringify(payload),
					// Use dispatcher to control TLS verification (Node/undici)
					dispatcher
				});

				if (!response.ok) {
					const text = await safeReadResponse(response);
					throw new Error(`Request failed (${response.status} ${response.statusText}): ${text}`);
				}

				vscode.window.showInformationMessage('Resource sent successfully.');
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				outputChannel.appendLine(`[resourceTranslator] Error: ${message}`);
				vscode.window.showErrorMessage(`Failed to send resource: ${message}`);
			}
		});
	});

	context.subscriptions.push(disposable, outputChannel);
}

async function safeReadResponse(response: Response): Promise<string> {
	try {
		return await response.text();
	} catch (error) {
		return `Unable to read response: ${String(error)}`;
	}
}

export function deactivate() {
	outputChannel.dispose();
}
