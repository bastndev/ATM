import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { RustfmtFormatter } from '../extensions/32-rust/providers/rustfmt';
import { findTool } from '../extensions/32-rust/host/toolchain';
import { inspectDocument } from '../extensions/28-atm-formatter/host/documentConfig';
import { AtmFormatterProvider } from '../extensions/28-atm-formatter/host/formatterProvider';

suite('ATM Formatter — Workspace Folder Settings', function () {
	this.timeout(10000);
	test('two folders use independent options and custom ignore files', async function () {
		const folders = vscode.workspace.workspaceFolders;
		const first = folders?.find((folder) => folder.name === 'ATM Formatter A');
		const second = folders?.find((folder) => folder.name === 'ATM Formatter B');
		// A dedicated multi-root test launch supplies these isolated workspace fixtures.
		if (!first || !second) { this.skip(); return; }
		const provider = new AtmFormatterProvider({ appendLine: () => {} });
		try {
			for (const [folder, semi] of [[first, false], [second, true]] as const) {
				const file = path.join(folder.uri.fsPath, 'app.ts');
				fs.writeFileSync(file, 'const x:number=1');
				const document = await vscode.workspace.openTextDocument(file);
				const inspected = await inspectDocument(document);
				assert.strictEqual(inspected.config?.semi, semi);
				assert.ok((await provider.formatDocument(document)).length > 0);
				await vscode.commands.executeCommand('atm.formatter.addToAtmIgnore', document.uri);
				assert.strictEqual(fs.readFileSync(path.join(folder.uri.fsPath, 'formatter.ignore'), 'utf-8'), '/app.ts\n');
				assert.strictEqual(fs.existsSync(path.join(folder.uri.fsPath, '.atmignore')), false);
				assert.strictEqual((await inspectDocument(document)).state, 'ignored');
			}
		} finally { provider.dispose(); }
	});

	test('Rust and web formatters share folder exclusions before any tool lookup', async function () {
		const folder = vscode.workspace.workspaceFolders?.find((entry) => entry.name === 'ATM Formatter A');
		if (!folder) { this.skip(); return; }
		const dir = path.join(folder.uri.fsPath, 'crates', 'ui', 'src');
		fs.mkdirSync(dir, { recursive: true });
		const rules = path.join(folder.uri.fsPath, 'formatter.ignore');
		fs.writeFileSync(rules, 'crates/\n');
		const calls: string[] = [];
		const provider = new RustfmtFormatter({
			async findTool(tool) { calls.push(tool); return tool; },
			async runRustfmt() { calls.push('format'); return 'fn main() {}\n'; },
		});
		const file = path.join(dir, 'main.rs');
		fs.writeFileSync(file, 'fn  main(){}');
		const rust = await vscode.workspace.openTextDocument(file);
		assert.deepStrictEqual(await provider.provideDocumentFormattingEdits(rust), []);
		assert.deepStrictEqual(calls, []);

		for (const [ext, languageId] of [['ts', 'typescript'], ['tsx', 'typescriptreact'], ['astro', 'astro'], ['json', 'json']]) {
			// The test host has no Astro language extension.
			const document = { uri: vscode.Uri.file(path.join(dir, 'app.' + ext)), languageId, version: 1 } as vscode.TextDocument;
			assert.strictEqual((await inspectDocument(document)).state, 'ignored', ext);
		}

		fs.writeFileSync(rules, '*.rs\n!main.rs\n');
		assert.strictEqual((await provider.provideDocumentFormattingEdits(rust)).length, 1);
		assert.deepStrictEqual(calls, ['rustfmt', 'format']);
	});

	test('saving Rust respects .atmignore and rechecks it on the next save', async function () {
		this.timeout(30000);
		const folder = vscode.workspace.workspaceFolders?.find((entry) => entry.name === 'ATM Formatter B');
		if (!folder || !(await findTool('rustfmt', folder.uri.fsPath))) { this.skip(); return; }
		const dir = path.join(folder.uri.fsPath, 'crates', 'ui', 'src');
		fs.mkdirSync(dir, { recursive: true });
		const rules = path.join(folder.uri.fsPath, '.atmignore');
		const config = vscode.workspace.getConfiguration('atm.formatter', folder.uri);
		const previous = config.inspect('ignorePath')?.workspaceFolderValue;
		const file = path.join(dir, 'mod.rs');
		fs.writeFileSync(file, '');
		try {
			await config.update('ignorePath', '.atmignore', vscode.ConfigurationTarget.WorkspaceFolder);
			const document = await vscode.workspace.openTextDocument(file);
			const editor = await vscode.window.showTextDocument(document);
			const save = async (source: string) => {
				const range = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
				assert.ok(await editor.edit((edit) => edit.replace(range, source)));
				await vscode.commands.executeCommand('workbench.action.files.save');
				return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
			};
			fs.writeFileSync(rules, 'crates/\n');
			assert.strictEqual(await save('fn   first( ){}\n'), 'fn   first( ){}\n');
			fs.writeFileSync(rules, '');
			assert.strictEqual(await save('fn   second( ){}\n'), 'fn second() {}\n');
			fs.writeFileSync(rules, '*.rs\n');
			assert.strictEqual(await save('fn   third( ){}\n'), 'fn   third( ){}\n');
		} finally {
			await config.update('ignorePath', previous, vscode.ConfigurationTarget.WorkspaceFolder);
		}
	});
});
