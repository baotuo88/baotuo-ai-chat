#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const context = {
    console,
    TextDecoder
};
vm.createContext(context);
for (const file of ['utils.js', 'api-client.js', 'app-state.js']) {
    const filePath = path.join(__dirname, file);
    const code = fs.readFileSync(filePath, 'utf8');
    vm.runInContext(code, context, { filename: file });
}

const tests = [];

function addTest(name, fn) {
    tests.push({ name, fn });
}

function assertEqual(actual, expected, message) {
    if (actual !== expected) {
        throw new Error(`${message}\nexpected: ${JSON.stringify(expected)}\nactual: ${JSON.stringify(actual)}`);
    }
}

function assertDeepEqual(actual, expected, message) {
    const actualJson = JSON.stringify(actual);
    const expectedJson = JSON.stringify(expected);
    if (actualJson !== expectedJson) {
        throw new Error(`${message}\nexpected: ${expectedJson}\nactual: ${actualJson}`);
    }
}

function createFakeElement(tagName = 'div') {
    return {
        tagName: tagName.toUpperCase(),
        textContent: '',
        innerHTML: '',
        className: '',
        type: '',
        style: {},
        children: [],
        appendChild(child) {
            this.children.push(child);
        }
    };
}

function createFakeDocument() {
    return {
        createElement(tagName) {
            return createFakeElement(tagName);
        }
    };
}

function createJsonResponse({ ok = true, status = 200, body }) {
    return {
        ok,
        status,
        json: async () => body,
        text: async () => typeof body === 'string' ? body : JSON.stringify(body),
        body: null
    };
}

function createStreamResponse(chunks, status = 200) {
    return {
        ok: true,
        status,
        text: async () => '',
        json: async () => {
            throw new Error('json() should not be called for stream response');
        },
        body: {
            getReader() {
                let index = 0;
                return {
                    read: async () => {
                        if (index >= chunks.length) return { done: true, value: undefined };
                        const value = Buffer.from(chunks[index], 'utf8');
                        index += 1;
                        return { done: false, value };
                    }
                };
            }
        }
    };
}

const STATIC_STATE_GUARD_FILES = fs.readdirSync(__dirname)
    .filter((file) => file.endsWith('.js'))
    .filter((file) => !['app-state.js', 'compat-check.js'].includes(file));

const STATIC_STATE_GUARD_PATTERNS = [
    {
        description: 'direct global state assignment',
        regex: /(^|[^.\w$])(imageGenMode|favMode|providers|favorites|genTemplates|sessions|paramPresets|activeProviderId|activeModel|activePresetId|activeGenTemplateId|currentChatSessionId|currentGenSessionId)\s*=(?!=)/
    },
    {
        description: 'global state array mutation',
        regex: /(^|[^.\w$])(providers|favorites|genTemplates|sessions|paramPresets)\.(push|splice|sort|reverse|shift|unshift|pop)\(/
    }
];

addTest('extractApiErrorMessage handles nested JSON error', () => {
    const actual = context.extractApiErrorMessage('{"error":{"message":"bad key"}}', 401, 'HTTP');
    assertEqual(actual, 'bad key', 'should read nested error.message');
});

addTest('extractApiErrorMessage falls back to trimmed plain text', () => {
    const actual = context.extractApiErrorMessage(' upstream timeout ', 504, 'HTTP');
    assertEqual(actual, 'upstream timeout', 'should keep plain text response');
});

addTest('extractChatReply handles classic chat completions', () => {
    const actual = context.extractChatReply({
        choices: [{ message: { content: 'hello world' } }]
    });
    assertEqual(actual, 'hello world', 'should parse choices[0].message.content');
});

addTest('extractChatReply handles content arrays and responses-style output', () => {
    const fromChoice = context.extractChatReply({
        choices: [{
            message: {
                content: [
                    { type: 'output_text', text: 'foo ' },
                    { type: 'output_text', text: 'bar' }
                ]
            }
        }]
    });
    assertEqual(fromChoice, 'foo bar', 'should join text parts from content arrays');

    const fromResponses = context.extractChatReply({
        output: [{
            content: [
                { text: 'response text' }
            ]
        }]
    });
    assertEqual(fromResponses, 'response text', 'should parse responses-style output');
});

addTest('extractStreamDeltaText handles chat and responses streaming payloads', () => {
    const chatDelta = context.extractStreamDeltaText({
        choices: [{ delta: { content: 'part-a' } }]
    });
    assertEqual(chatDelta, 'part-a', 'should parse chat delta content');

    const responsesDelta = context.extractStreamDeltaText({
        type: 'response.output_text.delta',
        delta: 'part-b'
    });
    assertEqual(responsesDelta, 'part-b', 'should parse responses delta events');
});

addTest('extractGeneratedImageEntries handles mixed URL and base64 payloads', () => {
    const actual = context.extractGeneratedImageEntries({
        data: [
            { url: 'https://example.com/1.png' },
            { b64_json: 'abc123', type: 'image/webp' }
        ]
    });
    assertDeepEqual(actual, [
        { url: 'https://example.com/1.png' },
        { b64: 'abc123', type: 'image/webp' }
    ], 'should normalize image entries');
});

addTest('extractGeneratedImageEntries handles alternate image fields', () => {
    const actual = context.extractGeneratedImageEntries({
        images: [
            { image_url: 'https://example.com/2.png' },
            { image_base64: 'xyz789', mime_type: 'image/png' }
        ]
    });
    assertDeepEqual(actual, [
        { url: 'https://example.com/2.png' },
        { b64: 'xyz789', type: 'image/png' }
    ], 'should support alternate image field names');
});

addTest('extractModelEntries handles objects and strings across result shapes', () => {
    const fromData = context.extractModelEntries({
        data: [
            { id: 'gpt-4o-mini' },
            { name: 'flux-dev', modality: 'image' }
        ]
    });
    assertDeepEqual(fromData, [
        { id: 'gpt-4o-mini', type: '' },
        { id: 'flux-dev', type: 'image' }
    ], 'should normalize model objects from data[]');

    const fromModels = context.extractModelEntries({
        models: ['claude-3-5-sonnet']
    });
    assertDeepEqual(fromModels, ['claude-3-5-sonnet'], 'should preserve string model ids');
});

addTest('buildToastViewModel normalizes message, action label, and duration', () => {
    const actual = context.buildToastViewModel('done', {
        actionLabel: '撤销',
        duration: 5000
    });
    assertDeepEqual(actual, {
        message: 'done',
        actionLabel: '撤销',
        duration: 5000
    }, 'should preserve explicit toast options');

    const fallback = context.buildToastViewModel(null, { duration: -1 });
    assertDeepEqual(fallback, {
        message: '',
        actionLabel: '',
        duration: 2500
    }, 'should normalize missing toast values');
});

addTest('renderToastElement populates message and optional action', () => {
    const toast = createFakeElement('div');
    const fakeDocument = createFakeDocument();
    let clicked = false;

    context.renderToastElement(toast, {
        message: '导入完成',
        actionLabel: '撤销'
    }, () => {
        clicked = true;
    }, fakeDocument);

    assertEqual(toast.children.length, 2, 'should append message and action elements');
    assertEqual(toast.children[0].textContent, '导入完成', 'should render toast message text');
    assertEqual(toast.children[1].textContent, '撤销', 'should render toast action text');
    toast.children[1].onclick();
    assertEqual(clicked, true, 'should wire toast action callback');
});

addTest('renderToastElement keeps toast text escaped via textContent semantics', () => {
    const toast = createFakeElement('div');
    const fakeDocument = createFakeDocument();

    context.renderToastElement(toast, {
        message: '<b>unsafe</b>',
        actionLabel: ''
    }, null, fakeDocument);

    assertEqual(toast.children.length, 1, 'should only render message element when no action exists');
    assertEqual(toast.children[0].textContent, '<b>unsafe</b>', 'should keep raw text in textContent instead of injecting html');
});

addTest('createAppExportData stamps schema version and preserves fields', () => {
    const actual = context.createAppExportData({
        providers: [{ id: 1, apiKey: 'secret' }],
        activeProviderId: 1,
        activeModel: 'chat-a',
        currentChatSessionId: 9
    });

    assertEqual(actual.schemaVersion, 2, 'should stamp current export schema version');
    assertDeepEqual(actual.providers, [{ id: 1, apiKey: '' }], 'should strip provider api keys by default');
    assertEqual(actual.activeModel, 'chat-a', 'should preserve active model');
    assertEqual(actual.currentChatSessionId, 9, 'should preserve current chat session id');
});

addTest('createAppStateSnapshot deep clones mutable collections', () => {
    const source = {
        providers: [{ id: 1, models: [{ id: 'm1' }] }],
        sessions: [{ id: 2, messages: [{ role: 'user', content: 'hi' }] }]
    };
    const snapshot = context.createAppStateSnapshot(source);

    source.providers[0].models.push({ id: 'm2' });
    source.sessions[0].messages[0].content = 'changed';

    assertDeepEqual(snapshot.providers, [{ id: 1, models: [{ id: 'm1' }] }], 'should isolate provider collections from later mutations');
    assertDeepEqual(snapshot.sessions, [{ id: 2, messages: [{ role: 'user', content: 'hi' }] }], 'should isolate session collections from later mutations');
});

addTest('createAppExportData can include provider api keys explicitly', () => {
    const actual = context.createAppExportData({
        providers: [{ id: 5, apiKey: 'secret-5' }]
    }, {
        includeApiKeys: true
    });

    assertDeepEqual(actual.providers, [{ id: 5, apiKey: 'secret-5' }], 'should preserve provider api keys when explicitly requested');
});

addTest('createAppExportData can export config scope only', () => {
    const actual = context.createAppExportData({
        providers: [{ id: 1 }],
        paramPresets: [{ id: 2 }],
        genTemplates: [{ id: 3 }],
        sessions: [{ id: 4 }],
        favorites: [{ id: 5 }]
    }, {
        scope: 'config'
    });

    assertEqual(actual.exportScope, 'config', 'should preserve requested export scope');
    assertDeepEqual(actual.providers, [{ id: 1, apiKey: '' }], 'should include providers in config scope');
    assertDeepEqual(actual.paramPresets, [{ id: 2 }], 'should include presets in config scope');
    assertDeepEqual(actual.genTemplates, [{ id: 3 }], 'should include templates in config scope');
    assertEqual(Object.prototype.hasOwnProperty.call(actual, 'sessions'), false, 'should omit sessions outside config scope');
    assertEqual(Object.prototype.hasOwnProperty.call(actual, 'favorites'), false, 'should omit favorites outside config scope');
});

addTest('summarizeAppImportData reports included section counts', () => {
    const actual = context.summarizeAppImportData({
        exportScope: 'favorites',
        importMode: 'merge',
        includedSections: {
            providers: false,
            presets: false,
            genTemplates: false,
            sessions: false,
            favorites: true
        },
        mergeStats: {
            favorites: { added: 2, updated: 0, skipped: 0 }
        },
        favorites: [{ id: 1 }, { id: 2 }],
        exportedAt: '2026-06-10T00:00:00.000Z'
    });

    assertEqual(actual.scopeLabel, '仅收藏', 'should label partial import scope');
    assertDeepEqual(actual.overwriteLabels, ['收藏数据'], 'should describe overwritten section');
    assertDeepEqual(actual.lines, [
        '导入范围：仅收藏',
        '导入方式：合并导入',
        '收藏：2 个',
        '· 新增 2 / 跳过重复 0',
        '导出时间：2026-06-10T00:00:00.000Z'
    ], 'should summarize included section counts');
});

addTest('buildAppImportConfirmationMessage includes overwrite warning', () => {
    const actual = context.buildAppImportConfirmationMessage({
        exportScope: 'config',
        importMode: 'overwrite',
        includedSections: {
            providers: true,
            presets: true,
            genTemplates: true,
            sessions: false,
            favorites: false
        },
        providers: [{ id: 1 }],
        paramPresets: [{ id: 2 }],
        genTemplates: [{ id: 3 }]
    });

    assertEqual(actual, [
        '将导入以下数据：',
        '导入范围：仅配置',
        '导入方式：覆盖导入',
        '运营商：1 个',
        '参数预设：1 个',
        '生图模板：1 个',
        '',
        '这会覆盖当前的运营商配置、参数预设、生图模板。',
        '是否继续？'
    ].join('\n'), 'should build explicit import confirmation text');
});

addTest('getAppImportEffectMessage reflects merge mode wording', () => {
    const actual = context.getAppImportEffectMessage({
        importMode: 'merge',
        includedSections: {
            providers: false,
            presets: false,
            genTemplates: false,
            sessions: true,
            favorites: false
        }
    });

    assertEqual(actual, '这会把导入数据合并到当前的会话数据。', 'should describe merge behavior explicitly');
});

addTest('resolveAppImportData merges favorites without duplicates', () => {
    const actual = context.resolveAppImportData({
        favorites: [{ id: 1, imageSrc: 'a', prompt: 'p1' }]
    }, {
        exportScope: 'favorites',
        includedSections: {
            providers: false,
            presets: false,
            genTemplates: false,
            sessions: false,
            favorites: true
        },
        favorites: [
            { id: 1, imageSrc: 'a', prompt: 'p1' },
            { id: 1, imageSrc: 'b', prompt: 'p2' }
        ]
    }, {
        mode: 'merge'
    });

    assertEqual(actual.importMode, 'merge', 'should preserve selected import mode');
    assertDeepEqual(actual.mergeStats.favorites, {
        added: 1,
        updated: 0,
        skipped: 1
    }, 'should report favorite merge stats');
    assertDeepEqual(actual.nextState.favorites, [
        { id: 1, imageSrc: 'a', prompt: 'p1' },
        { id: 2, imageSrc: 'b', prompt: 'p2' }
    ], 'should skip duplicate favorites and reassign colliding ids');
});

addTest('resolveAppImportData merges config without replacing active selection', () => {
    const actual = context.resolveAppImportData({
        providers: [{ id: 1, name: 'A', apiUrl: 'https://a', apiKey: 'x', models: [{ id: 'm1', type: 'chat' }] }],
        activeProviderId: 1,
        activeModel: 'm1',
        paramPresets: [{ id: 10, name: 'Preset A', temperature: 0.7 }],
        activePresetId: 10,
        genTemplates: []
    }, {
        exportScope: 'config',
        includedSections: {
            providers: true,
            presets: true,
            genTemplates: true,
            sessions: false,
            favorites: false
        },
        providers: [{ id: 9, name: 'A', apiUrl: 'https://a', apiKey: 'y', models: [{ id: 'm2', type: 'gen' }] }],
        paramPresets: [{ id: 20, name: 'Preset A', temperature: 0.2 }],
        genTemplates: [{ id: 30, name: 'Template A' }]
    }, {
        mode: 'merge'
    });

    assertEqual(actual.nextState.activeProviderId, 1, 'should preserve active provider on merge');
    assertEqual(actual.nextState.activeModel, 'm1', 'should preserve active model on merge');
    assertEqual(actual.nextState.activePresetId, 10, 'should preserve active preset on merge');
    assertDeepEqual(actual.mergeStats.providers, {
        added: 0,
        updated: 1,
        skipped: 0
    }, 'should report provider merge stats');
    assertDeepEqual(actual.mergeStats.presets, {
        added: 0,
        updated: 1,
        skipped: 0
    }, 'should report preset merge stats');
    assertDeepEqual(actual.nextState.providers, [
        { id: 1, name: 'A', apiUrl: 'https://a', apiKey: 'x', models: [{ id: 'm1', type: 'chat' }, { id: 'm2', type: 'gen' }] }
    ], 'should merge provider models by provider fingerprint');
    assertDeepEqual(actual.nextState.paramPresets, [
        { id: 10, name: 'Preset A', temperature: 0.2 }
    ], 'should merge presets by name while preserving current id');
    assertDeepEqual(actual.nextState.genTemplates, [
        { id: 30, name: 'Template A' }
    ], 'should append imported templates into config state');
});

addTest('summarizeAppImportData includes merge stats for config sections', () => {
    const actual = context.summarizeAppImportData({
        exportScope: 'config',
        importMode: 'merge',
        includedSections: {
            providers: true,
            presets: true,
            genTemplates: false,
            sessions: false,
            favorites: false
        },
        mergeStats: {
            providers: { added: 1, updated: 2, skipped: 0 },
            presets: { added: 0, updated: 3, skipped: 0 }
        },
        providers: [{ id: 1 }, { id: 2 }, { id: 3 }],
        paramPresets: [{ id: 1 }, { id: 2 }, { id: 3 }]
    });

    assertDeepEqual(actual.lines, [
        '导入范围：仅配置',
        '导入方式：合并导入',
        '运营商：3 个',
        '· 新增 1 / 更新 2',
        '参数预设：3 个',
        '· 新增 0 / 更新 3'
    ], 'should surface merge stats alongside config summary lines');
});

addTest('summarizeAppImportSelectionChanges reports active target changes', () => {
    const actual = context.summarizeAppImportSelectionChanges({
        includedSections: {
            providers: true,
            presets: true,
            genTemplates: false,
            sessions: true,
            favorites: false
        },
        currentState: {
            providers: [{ id: 1, name: '旧运营商' }],
            activeProviderId: 1,
            activeModel: 'old-model',
            paramPresets: [{ id: 10, name: '旧预设' }],
            activePresetId: 10,
            sessions: [{ id: 100, title: '旧会话' }],
            currentChatSessionId: 100,
            currentGenSessionId: null
        },
        nextState: {
            providers: [{ id: 2, name: '新运营商' }],
            activeProviderId: 2,
            activeModel: 'new-model',
            paramPresets: [{ id: 20, name: '新预设' }],
            activePresetId: 20,
            sessions: [{ id: 200, title: '新会话' }],
            currentChatSessionId: 200,
            currentGenSessionId: null
        }
    });

    assertDeepEqual(actual, [
        '当前模型：旧运营商 / old-model -> 新运营商 / new-model',
        '当前预设：旧预设 -> 新预设',
        '当前对话会话：旧会话 -> 新会话'
    ], 'should describe active selection changes after import');
});

addTest('buildImportPreviewViewModel combines summary, effect, and changes', () => {
    const actual = context.buildImportPreviewViewModel({
        exportScope: 'config',
        importMode: 'merge',
        includedSections: {
            providers: true,
            presets: false,
            genTemplates: false,
            sessions: false,
            favorites: false
        },
        mergeStats: {
            providers: { added: 1, updated: 0, skipped: 0 }
        },
        providers: [{ id: 2, name: '新运营商' }],
        currentState: {
            providers: [{ id: 1, name: '旧运营商' }],
            activeProviderId: 1,
            activeModel: 'old-model'
        },
        nextState: {
            providers: [{ id: 2, name: '新运营商' }],
            activeProviderId: 2,
            activeModel: 'new-model'
        }
    });

    assertEqual(actual.modeLine, '仅配置 · 合并导入', 'should build preview mode line');
    assertDeepEqual(actual.summaryLines, [
        '导入范围：仅配置',
        '导入方式：合并导入',
        '运营商：1 个',
        '· 新增 1 / 更新 0'
    ], 'should include preview summary lines');
    assertEqual(actual.effectMessage, '这会把导入数据合并到当前的运营商配置。', 'should include effect message');
    assertDeepEqual(actual.selectionChanges, [
        '当前模型：旧运营商 / old-model -> 新运营商 / new-model'
    ], 'should include selection changes');
});

addTest('buildDataTransferHint reflects scope and import mode', () => {
    const actual = context.buildDataTransferHint('favorites', 'merge');
    assertDeepEqual(actual, {
        title: '仅收藏 · 合并导入',
        lines: [
            '只处理收藏图片与提示词，不影响其它设置。',
            '导入时尽量保留当前数据，并把新数据合并进来。',
            '默认导出不包含 API Key；如需一起迁移，请使用“导出含密钥”。',
            '导入成功后可直接用顶部按钮或提示中的“撤销”回退一次。'
        ]
    }, 'should build transfer hint for favorites merge mode');
});

addTest('renderImportPreviewElements fills preview sections', () => {
    const modeEl = createFakeElement('div');
    const listEl = createFakeElement('div');
    const effectEl = createFakeElement('div');
    const changesEl = createFakeElement('div');

    context.renderImportPreviewElements({
        modeEl,
        listEl,
        effectEl,
        changesEl
    }, {
        modeLine: '仅配置 · 合并导入',
        summaryLines: ['导入范围：仅配置', '导入方式：合并导入'],
        effectMessage: '这会把导入数据合并到当前的运营商配置。',
        selectionChanges: ['当前模型：A / m1 -> B / m2']
    });

    assertEqual(modeEl.textContent, '仅配置 · 合并导入', 'should render preview mode line');
    assertEqual(listEl.innerHTML, '<div>导入范围：仅配置</div><div>导入方式：合并导入</div>', 'should render preview summary list');
    assertEqual(effectEl.textContent, '这会把导入数据合并到当前的运营商配置。', 'should render preview effect text');
    assertEqual(changesEl.style.display, 'flex', 'should show selection changes section');
    assertEqual(changesEl.innerHTML, '<div style="font-size:12px;color:var(--text-muted);font-weight:600;">导入后将切换</div><div>当前模型：A / m1 -&gt; B / m2</div>', 'should render escaped selection changes');
});

addTest('renderImportPreviewElements hides selection changes when none exist', () => {
    const modeEl = createFakeElement('div');
    const listEl = createFakeElement('div');
    const effectEl = createFakeElement('div');
    const changesEl = createFakeElement('div');

    context.renderImportPreviewElements({
        modeEl,
        listEl,
        effectEl,
        changesEl
    }, {
        modeLine: '完整数据 · 覆盖导入',
        summaryLines: ['导入范围：完整数据'],
        effectMessage: '这会覆盖当前已有数据。',
        selectionChanges: []
    });

    assertEqual(changesEl.style.display, 'none', 'should hide selection changes section when there are no changes');
    assertEqual(changesEl.innerHTML, '', 'should clear selection changes html when there are no changes');
});

addTest('migrateAppImportData upgrades legacy payload aliases', () => {
    const actual = context.migrateAppImportData({
        providers: [{ id: 2 }],
        presets: [{ id: 7, name: 'legacy' }],
        currentPresetId: 7,
        sessions: [{ id: 11 }],
        currentSessionId: 11,
        favorites: [{ id: 3 }]
    });

    assertEqual(actual.schemaVersion, 2, 'should upgrade payload to current schema version');
    assertDeepEqual(actual.paramPresets, [{ id: 7, name: 'legacy' }], 'should map legacy presets field');
    assertEqual(actual.activePresetId, 7, 'should map legacy current preset id');
    assertEqual(actual.currentChatSessionId, 11, 'should map legacy current session id');
    assertDeepEqual(actual.favorites, [{ id: 3 }], 'should preserve favorites');
});

addTest('migrateAppImportData tracks included sections for partial exports', () => {
    const actual = context.migrateAppImportData({
        schemaVersion: 2,
        exportScope: 'favorites',
        favorites: [{ id: 8 }]
    });

    assertEqual(actual.exportScope, 'favorites', 'should preserve export scope');
    assertDeepEqual(actual.includedSections, {
        providers: false,
        presets: false,
        genTemplates: false,
        sessions: false,
        favorites: true
    }, 'should mark only favorites as included');
});

addTest('parseAppImportText reports invalid json clearly', () => {
    let caught = null;
    try {
        context.parseAppImportText('{bad json');
    } catch (error) {
        caught = error;
    }
    assertEqual(caught && caught.message, '文件不是有效的 JSON', 'should report invalid json input');
});

addTest('parseAppImportText preserves migration errors', () => {
    let caught = null;
    try {
        context.parseAppImportText(JSON.stringify({
            schemaVersion: 99,
            providers: []
        }));
    } catch (error) {
        caught = error;
    }
    assertEqual(caught && caught.message, '暂不支持导入 schemaVersion=99', 'should keep migration error details');
});

addTest('parseAppImportText rejects payloads without usable sections', () => {
    let caught = null;
    try {
        context.parseAppImportText(JSON.stringify({ schemaVersion: 2 }));
    } catch (error) {
        caught = error;
    }
    assertEqual(caught && caught.message, '导入文件不包含可用数据', 'should reject empty import payloads');
});

addTest('requestChatCompletion handles non-streaming responses', async () => {
    context.fetch = async (url, options) => {
        assertEqual(url, 'https://example.com/v1/chat/completions', 'should hit normalized chat completions url');
        assertEqual(options.method, 'POST', 'should use POST for chat completions');
        return createJsonResponse({
            body: {
                choices: [{ message: { content: 'chat reply' } }]
            }
        });
    };

    const actual = await context.requestChatCompletion({
        apiUrl: 'https://example.com/v1',
        apiKey: 'sk-test',
        body: { model: 'demo', messages: [] },
        stream: false
    });
    assertEqual(actual, 'chat reply', 'should return parsed chat reply');
});

addTest('requestChatCompletion handles streaming responses', async () => {
    const seen = [];
    context.fetch = async () => createStreamResponse([
        'data: {"choices":[{"delta":{"content":"hello "}}]}\n',
        'data: {"choices":[{"delta":{"content":"world"}}]}\n',
        'data: [DONE]\n'
    ]);

    const actual = await context.requestChatCompletion({
        apiUrl: 'https://example.com/v1',
        apiKey: 'sk-test',
        body: { model: 'demo', messages: [], stream: true },
        stream: true,
        onDelta: (full) => seen.push(full)
    });
    assertEqual(actual, 'hello world', 'should combine stream deltas');
    assertDeepEqual(seen, ['hello ', 'hello world'], 'should report cumulative streamed text');
});

addTest('requestImageGeneration normalizes image responses', async () => {
    context.fetch = async (url) => {
        assertEqual(url, 'https://example.com/v1/images/generations', 'should hit image generations url');
        return createJsonResponse({
            body: {
                images: [
                    { image_url: 'https://img/1.png' },
                    { image_base64: 'abc', mime_type: 'image/png' }
                ]
            }
        });
    };

    const actual = await context.requestImageGeneration({
        apiUrl: 'https://example.com/v1',
        apiKey: 'sk-test',
        body: { model: 'img-model', prompt: 'cat' }
    });
    assertDeepEqual(actual, [
        { url: 'https://img/1.png' },
        { b64: 'abc', type: 'image/png' }
    ], 'should normalize image generation entries');
});

addTest('requestModelList normalizes model list responses', async () => {
    context.fetch = async (url, options) => {
        assertEqual(url, 'https://example.com/v1/models', 'should hit models url');
        assertEqual(options.method, 'GET', 'should use GET for model list');
        return createJsonResponse({
            body: {
                results: [
                    { id: 'gpt-4.1-mini' },
                    { name: 'flux-pro', modality: 'image' }
                ]
            }
        });
    };

    const actual = await context.requestModelList({
        apiUrl: 'https://example.com/v1',
        apiKey: 'sk-test'
    });
    assertDeepEqual(actual, [
        { id: 'gpt-4.1-mini', type: '' },
        { id: 'flux-pro', type: 'image' }
    ], 'should normalize model list results');
});

addTest('requestJsonApi surfaces provider error messages', async () => {
    context.fetch = async () => createJsonResponse({
        ok: false,
        status: 401,
        body: { error: { message: 'invalid api key' } }
    });

    let caught = null;
    try {
        await context.requestModelList({
            apiUrl: 'https://example.com/v1',
            apiKey: 'bad-key'
        });
    } catch (error) {
        caught = error;
    }
    assertEqual(caught && caught.message, 'invalid api key', 'should throw normalized provider error');
});

addTest('assistant version helpers delete and shift state correctly', () => {
    context.setSessionsState([
        {
            id: 1,
            type: 'chat',
            title: 'demo',
            messages: [
                { role: 'user', content: 'hi' },
                {
                    role: 'assistant',
                    content: 'base',
                    thought: 'tb',
                    model: 'mb',
                    versions: [
                        { content: 'v0', thought: 't0', model: 'm0', presetId: 1 },
                        { content: 'v1', thought: 't1', model: 'm1', isHtml: true }
                    ]
                }
            ]
        }
    ], 1, null);

    context.deleteAssistantMessageVersion(1, 1);
    const afterDelete = context.getSessionById(1).messages[1];
    assertEqual(afterDelete.content, 'v1', 'should restore the latest version when deleting the base view');
    assertEqual(afterDelete.displayVersionIdx, undefined, 'should remove display index when returning to base');
    assertDeepEqual(afterDelete.versions, [{ content: 'v0', thought: 't0', model: 'm0', presetId: 1 }], 'should drop the most recent snapshot');

    context.setSessionsState([
        {
            id: 2,
            type: 'chat',
            title: 'demo2',
            messages: [
                {
                    role: 'assistant',
                    content: 'base2',
                    versions: [
                        { content: 'x0' },
                        { content: 'x1' }
                    ]
                }
            ]
        }
    ], 2, null);

    context.shiftAssistantMessageVersion(2, 0, 1);
    const afterShift = context.getSessionById(2).messages[0];
    assertEqual(afterShift.displayVersionIdx, 1, 'should advance display index');
});

addTest('patchSessionById updates session metadata immutably', () => {
    context.setSessionsState([
        {
            id: 3,
            type: 'chat',
            title: 'before',
            tags: ['old'],
            pinned: false,
            presetId: 1,
            messages: []
        }
    ], 3, null);

    const before = context.getSessionById(3);
    const updated = context.patchSessionById(3, {
        title: 'after',
        tags: ['new', 'tag'],
        pinned: true,
        presetId: 2
    });

    assertEqual(before.title, 'before', 'should not mutate the previous session object');
    assertEqual(updated.title, 'after', 'should update the title');
    assertDeepEqual(updated.tags, ['new', 'tag'], 'should replace tags');
    assertEqual(updated.pinned, true, 'should update pinned state');
    assertEqual(updated.presetId, 2, 'should update preset association');
});

addTest('favorite helpers update tags immutably', () => {
    context.setFavoritesList([
        { id: 10, prompt: 'p', imageSrc: 'img', tags: ['old'] }
    ]);

    const before = context.getFavoriteById(10);
    const updated = context.patchFavoriteById(10, { tags: [...before.tags, 'new'] });

    assertDeepEqual(before.tags, ['old'], 'should not mutate previous favorite tags');
    assertDeepEqual(updated.tags, ['old', 'new'], 'should append new favorite tags');
});

addTest('pruneFavoriteSelectionIds keeps valid unique favorite ids', () => {
    const actual = context.pruneFavoriteSelectionIds(
        [2, '3', 3, 99, 'x'],
        [{ id: 1 }, { id: 2 }, { id: 3 }]
    );

    assertDeepEqual(actual, [2, 3], 'should keep only existing unique numeric favorite ids');
});

addTest('buildFavoriteSelectionSummary reports visible and hidden selection counts', () => {
    const actual = context.buildFavoriteSelectionSummary([1, 2, 3], [2, 3, 8]);

    assertDeepEqual(actual, {
        visibleCount: 3,
        selectedCount: 3,
        selectedVisibleCount: 2,
        hiddenSelectedCount: 1,
        hasSelection: true,
        allVisibleSelected: false
    }, 'should summarize current visible and total selected favorites');
});

addTest('buildFavoriteSelectionSummary detects full visible selection', () => {
    const actual = context.buildFavoriteSelectionSummary([5, 6], [6, 5, 5]);

    assertDeepEqual(actual, {
        visibleCount: 2,
        selectedCount: 2,
        selectedVisibleCount: 2,
        hiddenSelectedCount: 0,
        hasSelection: true,
        allVisibleSelected: true
    }, 'should treat duplicate ids as a single selection and detect full coverage');
});

addTest('favoriteMatchesQuery checks prompt and tags case-insensitively', () => {
    const favorite = {
        prompt: 'Blue mountain lake',
        tags: ['风景', '旅行']
    };

    assertEqual(context.favoriteMatchesQuery(favorite, 'mountain'), true, 'should match prompt text');
    assertEqual(context.favoriteMatchesQuery(favorite, '旅行'), true, 'should match tag text');
    assertEqual(context.favoriteMatchesQuery(favorite, 'portrait'), false, 'should reject unrelated query');
});

addTest('sortFavoritesList supports time and prompt ordering', () => {
    const favoritesList = [
        { id: 1, prompt: 'Beta', addedAt: 10 },
        { id: 2, prompt: 'alpha', addedAt: 30 },
        { id: 3, prompt: 'Gamma', addedAt: 20 }
    ];

    assertDeepEqual(
        context.sortFavoritesList(favoritesList, 'newest').map((item) => item.id),
        [2, 3, 1],
        'should sort newest first by default'
    );
    assertDeepEqual(
        context.sortFavoritesList(favoritesList, 'oldest').map((item) => item.id),
        [1, 3, 2],
        'should sort oldest first when requested'
    );
    assertDeepEqual(
        context.sortFavoritesList(favoritesList, 'prompt-asc').map((item) => item.id),
        [2, 1, 3],
        'should sort prompts ascending'
    );
});

addTest('filterFavoritesList combines tag, query, and sort mode', () => {
    const actual = context.filterFavoritesList([
        { id: 1, prompt: 'Sunset beach', tags: ['风景'], addedAt: 10 },
        { id: 2, prompt: 'Beach portrait', tags: ['人物'], addedAt: 20 },
        { id: 3, prompt: 'Forest trail', tags: ['风景'], addedAt: 30 }
    ], {
        tag: '风景',
        query: 'beach',
        sortMode: 'oldest'
    });

    assertDeepEqual(actual.map((item) => item.id), [1], 'should keep only favorites that match all filters');
});

addTest('parseFavoriteTagInput normalizes, splits, and deduplicates tags', () => {
    const actual = context.parseFavoriteTagInput(' 风景,旅行， 风景 \n灵感 ');

    assertDeepEqual(actual, ['风景', '旅行', '灵感'], 'should normalize multi-tag input consistently');
});

addTest('applyFavoriteTagsBatch adds missing tags only to selected favorites', () => {
    const actual = context.applyFavoriteTagsBatch([
        { id: 1, tags: ['风景'] },
        { id: 2, tags: ['旅行'] },
        { id: 3, tags: [] }
    ], [1, 3], '旅行,灵感');

    assertEqual(actual.changedCount, 2, 'should update each selected favorite that gains tags');
    assertDeepEqual(actual.nextList.map((item) => item.tags), [
        ['风景', '旅行', '灵感'],
        ['旅行'],
        ['旅行', '灵感']
    ], 'should append only missing tags while preserving others');
});

addTest('removeFavoriteTagsBatch removes only requested tags from selected favorites', () => {
    const actual = context.removeFavoriteTagsBatch([
        { id: 1, tags: ['风景', '旅行'] },
        { id: 2, tags: ['旅行'] },
        { id: 3, tags: ['灵感'] }
    ], [1, 2], '旅行,不存在');

    assertEqual(actual.changedCount, 2, 'should update selected favorites that contain removable tags');
    assertDeepEqual(actual.nextList.map((item) => item.tags), [
        ['风景'],
        [],
        ['灵感']
    ], 'should leave unselected favorites untouched');
});

addTest('sessionMatchesSidebarQuery checks title and tags case-insensitively', () => {
    const session = {
        title: '旅行灵感',
        tags: ['风景', '摄影']
    };

    assertEqual(context.sessionMatchesSidebarQuery(session, '旅行'), true, 'should match title text');
    assertEqual(context.sessionMatchesSidebarQuery(session, '摄影'), true, 'should match tag text');
    assertEqual(context.sessionMatchesSidebarQuery(session, '代码'), false, 'should reject unmatched query');
});

addTest('filterSessionList combines tag and query filters', () => {
    const actual = context.filterSessionList([
        { id: 1, title: '旅行计划', tags: ['风景'] },
        { id: 2, title: '摄影灵感', tags: ['风景', '摄影'] },
        { id: 3, title: '工作记录', tags: ['办公'] }
    ], {
        tag: '风景',
        query: '摄影'
    });

    assertDeepEqual(actual.map((item) => item.id), [2], 'should keep only sessions that match both sidebar filters');
});

addTest('parseSessionTagInput normalizes and deduplicates session tags', () => {
    const actual = context.parseSessionTagInput(' 灵感,摄影 摄影\n工作 ');

    assertDeepEqual(actual, ['灵感', '摄影', '工作'], 'should normalize batch session tag input consistently');
});

addTest('applySessionTagsBatch adds missing tags only to selected sessions', () => {
    const actual = context.applySessionTagsBatch([
        { id: 1, tags: ['灵感'] },
        { id: 2, tags: ['工作'] },
        { id: 3, tags: [] }
    ], [1, 3], '摄影,归档');

    assertEqual(actual.changedCount, 2, 'should update selected sessions that gain tags');
    assertDeepEqual(actual.nextList.map((item) => item.tags), [
        ['灵感', '摄影', '归档'],
        ['工作'],
        ['摄影', '归档']
    ], 'should append only missing session tags');
});

addTest('removeSessionTagsBatch removes only requested tags from selected sessions', () => {
    const actual = context.removeSessionTagsBatch([
        { id: 1, tags: ['灵感', '摄影'] },
        { id: 2, tags: ['摄影'] },
        { id: 3, tags: ['工作'] }
    ], [1, 2], '摄影,不存在');

    assertEqual(actual.changedCount, 2, 'should update selected sessions that contain removable tags');
    assertDeepEqual(actual.nextList.map((item) => item.tags), [
        ['灵感'],
        [],
        ['工作']
    ], 'should leave unselected sessions untouched');
});

addTest('preset helpers update preset fields immutably', () => {
    context.setPresetsState([
        { id: 20, name: 'before', stream: true, temperature: 0.7 }
    ], 20);

    const before = context.getPresetById(20);
    const updated = context.patchPresetById(20, {
        name: 'after',
        stream: false,
        temperature: 0.2
    });

    assertEqual(before.name, 'before', 'should not mutate previous preset object');
    assertEqual(updated.name, 'after', 'should update preset name');
    assertEqual(updated.stream, false, 'should update preset stream flag');
    assertEqual(updated.temperature, 0.2, 'should update preset temperature');
});

addTest('gen template helpers update settings immutably', () => {
    context.setGenTemplatesState([
        { id: 30, name: 'before', settings: { steps: '9' }, updatedAt: 1 }
    ], 30);

    const before = context.getGenTemplateById(30);
    const updated = context.patchGenTemplateById(30, {
        settings: { steps: '12' },
        updatedAt: 2
    });

    assertEqual(before.settings.steps, '9', 'should not mutate previous template settings');
    assertEqual(updated.settings.steps, '12', 'should update template settings');
    assertEqual(updated.updatedAt, 2, 'should update template timestamp');
});

addTest('provider helpers update provider fields immutably', () => {
    context.setProvidersState([
        {
            id: 40,
            name: 'before',
            apiUrl: 'https://example.com/v1',
            apiKey: 'old',
            models: [{ id: 'chat-a', type: 'chat' }]
        }
    ], 40, 'chat-a');

    const before = context.getProviderById(40);
    const updated = context.patchProviderById(40, {
        name: 'after',
        apiKey: 'new',
        models: [...before.models, { id: 'img-a', type: 'gen' }]
    });

    assertEqual(before.name, 'before', 'should not mutate previous provider object');
    assertEqual(before.models.length, 1, 'should not mutate previous provider models');
    assertEqual(updated.name, 'after', 'should update provider name');
    assertEqual(updated.apiKey, 'new', 'should update provider api key');
    assertEqual(updated.models.length, 2, 'should replace provider models');
});

addTest('provider selection helpers update active provider and model', () => {
    context.setProvidersState([], null, '');
    context.setActiveProviderSelection(88, 'chat-x');
    assertEqual(context.activeProviderId, 88, 'should set active provider id');
    assertEqual(context.activeModel, 'chat-x', 'should set active model');

    context.patchActiveProviderSelection({ activeModel: 'gen-y' });
    assertEqual(context.activeProviderId, 88, 'should preserve provider id when patching model only');
    assertEqual(context.activeModel, 'gen-y', 'should patch active model');
});

addTest('mode helpers update image and favorites flags', () => {
    context.setModeState(true, false);
    assertEqual(context.imageGenMode, true, 'should enable image generation mode');
    assertEqual(context.favMode, false, 'should disable favorites mode');

    context.patchModeState({ favMode: true });
    assertEqual(context.imageGenMode, true, 'should preserve image mode when patching favorites mode');
    assertEqual(context.favMode, true, 'should patch favorites mode');
});

addTest('business state mutations stay inside app-state helpers', () => {
    const violations = [];

    STATIC_STATE_GUARD_FILES.forEach((file) => {
        const content = fs.readFileSync(path.join(__dirname, file), 'utf8');
        const lines = content.split('\n');
        lines.forEach((line, index) => {
            STATIC_STATE_GUARD_PATTERNS.forEach(({ description, regex }) => {
                if (regex.test(line)) {
                    violations.push(`${file}:${index + 1} ${description}: ${line.trim()}`);
                }
            });
        });
    });

    if (violations.length > 0) {
        throw new Error(violations.join('\n'));
    }
});

let passed = 0;

run();

function awaitMaybe(value) {
    if (value && typeof value.then === 'function') return value;
    return Promise.resolve(value);
}

async function run() {
    for (const test of tests) {
        try {
            await awaitMaybe(test.fn());
            passed += 1;
            console.log(`PASS ${test.name}`);
        } catch (error) {
            console.error(`FAIL ${test.name}`);
            console.error(error.message);
            process.exitCode = 1;
        }
    }

    if (process.exitCode) {
        console.error(`\n${passed}/${tests.length} checks passed`);
        process.exit(process.exitCode);
    }

    console.log(`\n${passed}/${tests.length} checks passed`);
}
