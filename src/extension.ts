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

type ApiItem = {
	id: string;
	name: string;
	description?: string;
	key: string;
};

let cachedApiItems: ApiItem[] = [];
let selectedText: string = '';
let currentEditor: vscode.TextEditor | undefined;

export function activate(context: vscode.ExtensionContext) {
	// Register the original createResource command
	const createResourceDisposable = vscode.commands.registerCommand('jht-resource-generator.createResource', async () => {
		await createResource();
	});
	context.subscriptions.push(createResourceDisposable);

	// Register submenu command - this will show the submenu
	const submenuDisposable = vscode.commands.registerCommand('jht-resource-generator.submenu', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showWarningMessage('No active editor found.');
			return;
		}

		const selection = editor.selection;
		selectedText = editor.document.getText(selection).trim();
		currentEditor = editor;

		if (!selectedText) {
			vscode.window.showInformationMessage('Select some text to send to the resource API.');
			return;
		}

		// Fetch items from API
		await fetchApiItems(selectedText);

		// Show quick pick menu with all options
		const options: vscode.QuickPickItem[] = [
			{
				label: 'Send Selection to Resource API',
				description: 'Create a new resource with selected text',
				picked: false
			},
			{
				kind: vscode.QuickPickItemKind.Separator,
				label: 'Or select from available items:'
			}
		];

		cachedApiItems.forEach((item, index) => {
			options.push({
				label: `${index + 1}. ${item.key} (${item.name})`,
				description: item.description || '',
				picked: false
			});
		});

		const selected = await vscode.window.showQuickPick(options, {
			placeHolder: 'Select an option',
			ignoreFocusOut: false
		});

		if (!selected || selected.kind === vscode.QuickPickItemKind.Separator) {
			return;
		}

		if (selected.label === 'Send Selection to Resource API') {
			await createResource();
		} else {
			// Find the selected item and handle it
			const itemIndex = options.findIndex(opt => opt === selected);
			if (itemIndex > 1) {
				const selectedItem = cachedApiItems[itemIndex - 2]; // -2 because of separator and header				
				vscode.window.showInformationMessage(`Selected: ${selectedItem.key}`);				
				
				const insertText = `{{ '${selectedItem.key}' | translate }}`; 

				// Insert the text at the current cursor position
				editor.edit(editBuilder => {
					const startIndex = selection.start;
					editBuilder.delete(selection);
					editBuilder.insert(startIndex, insertText);
				});				
			}
		}
	});
	context.subscriptions.push(submenuDisposable);

	// Register individual item commands
	for (let i = 1; i <= 5; i++) {
		const itemDisposable = vscode.commands.registerCommand(`jht-resource-generator.item${i}`, async () => {
			vscode.window.showInformationMessage(`Item ${i} selected`);
		});
		context.subscriptions.push(itemDisposable);
	}

	context.subscriptions.push(outputChannel);
}

async function fetchApiItems(selectedText: string): Promise<void> {
	const config = vscode.workspace.getConfiguration('resourceTranslator');
	const endpoint = config.get<string>('apiEndpoint')?.trim();
	const token = config.get<string>('apiToken')?.trim();
	const allowInsecure = config.get<boolean>('allowInsecureCertificates', false);

	if (!endpoint) {
		vscode.window.showErrorMessage('Set resourceTranslator.apiEndpoint in settings before using this command.');
		return;
	}

	try {
		const headers: Record<string, string> = {
			'Content-Type': 'application/json'
		};
		if (token) {
			headers.Authorization = `Bearer ${token}`;
		}

		// Fetch items from a list endpoint with selected text as query parameter
		const listEndpoint = endpoint + '/list';
		const url = new URL(listEndpoint);
		url.searchParams.append('query', selectedText);
		
		const dispatcher = allowInsecure ? new Agent({ connect: { rejectUnauthorized: false } }) : undefined;
		
		const response = await fetch(url.toString(), {
			method: 'GET',
			headers,
			dispatcher
		});

		if (response.ok) {
			const data = await response.json() as ApiItem[];
			cachedApiItems = Array.isArray(data) ? data.slice(0, 5) : [];
			outputChannel.appendLine(`[resourceTranslator] Fetched ${cachedApiItems.length} items from API for query: "${selectedText}"`);
		} else {
			cachedApiItems = [];
			outputChannel.appendLine(`[resourceTranslator] Failed to fetch items: ${response.status}`);
		}
	} catch (error) {
		cachedApiItems = [];
		const message = error instanceof Error ? error.message : String(error);
		outputChannel.appendLine(`[resourceTranslator] Error fetching items: ${message}`);
	}
}

async function createResource(): Promise<void> {
	const editor = currentEditor || vscode.window.activeTextEditor;
	if (!editor) {
		vscode.window.showWarningMessage('No active editor found.');
		return;
	}

	const selection = editor.selection;
	const text = selectedText || editor.document.getText(selection).trim();
	if (!text) {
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
		value: text,
		ignoreFocusOut: true
	});
	if (translationNo === undefined) {
		return; // user cancelled
	}

	const translationEn = await vscode.window.showInputBox({
		prompt: 'English translation (en)',
		value: text,
		ignoreFocusOut: true
	});
	if (translationEn === undefined) {
		return; // user cancelled
	}

	const payload: ResourcePayload = {
		resource: text,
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
