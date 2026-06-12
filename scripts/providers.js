let providersBackup = null;
let editingProviderId = null;
let retryBlockEl = null;
let importPreviewResolver = null;
let lastImportRollback = null;
const modelDropdown = document.getElementById('modelDropdown');

const IMAGE_MODEL_PATTERNS = [
    /\bz-image\b/i,
    /\bgpt-image\b/i,
    /\bdall[-\s]?e\b/i,
    /\bflux\b/i,
    /\bstable[\s-]?diffusion\b/i,
    /\bsd(?:xl|3|3\.5)?\b/i,
    /\bmidjourney\b/i,
    /\bplayground\b/i,
    /\bimagen\b/i,
    /\bimage[-\s_]?gen/i,
    /\bimage[-\s_]?generation\b/i,
    /\bqwen[-\s_]?image\b/i,
    /\bjanus\b/i
];

function getModelId(model) {
    if (typeof model === 'string') return model;
    if (!model || typeof model !== 'object') return '';
    return String(model.id || model.name || model.model || '').trim();
}

function normalizeModelType(type, modelId = '') {
    const raw = String(type || '').trim().toLowerCase();
    if (['gen', 'image', 'image-gen', 'image_generation', 'image-generation'].includes(raw)) return 'gen';
    if (['chat', 'text', 'llm'].includes(raw)) return 'chat';
    return inferModelType(modelId);
}

function inferModelType(modelId) {
    const name = String(modelId || '').trim();
    if (!name) return 'chat';
    return IMAGE_MODEL_PATTERNS.some((pattern) => pattern.test(name)) ? 'gen' : 'chat';
}

function normalizeProviderModel(model) {
    const id = getModelId(model);
    if (!id) return null;
    const explicitType = model && typeof model === 'object' ? model.type : '';
    return {
        id,
        type: normalizeModelType(explicitType, id)
    };
}

function normalizeProvider(provider) {
    const normalized = { ...provider };
    if (normalized.model && !normalized.models) {
        normalized.models = [normalized.model];
        delete normalized.model;
    }
    const seen = new Set();
    normalized.models = (Array.isArray(normalized.models) ? normalized.models : [])
        .map(normalizeProviderModel)
        .filter((model) => model && !seen.has(model.id) && seen.add(model.id));
    return normalized;
}

function getProviderModelIds(provider) {
    return (provider?.models || []).map(getModelId).filter(Boolean);
}

function getProviderFirstModelId(provider) {
    return getProviderModelIds(provider)[0] || '';
}

async function loadProviders() {
    try {
        const saved = await providersRepo.load();
        if (saved) {
            setProvidersState(
                (saved.providers || []).map(normalizeProvider),
                saved.activeProviderId || null,
                saved.activeModel || ''
            );
        }
    } catch (e) {}

    if (providers.length === 0) {
        const defaultId = Date.now();
        setProvidersState([
            normalizeProvider({ id: defaultId, name: '默认', apiUrl: 'https://token-plan-cn.xiaomimimo.com/v1', apiKey: '', models: ['mimo-v2.5-pro', 'mimo-v2.5'] }),
            normalizeProvider({ id: defaultId + 1, name: 'Gitee AI', apiUrl: 'https://ai.gitee.com/v1', apiKey: '', models: [{ id: 'z-image-turbo', type: 'gen' }] })
        ], defaultId, 'mimo-v2.5-pro');
    } else {
        if (!providers.find((provider) => provider.id === activeProviderId)) {
            setActiveProviderSelection(providers[0]?.id || null, getProviderFirstModelId(providers[0]));
        }
        if (!activeModel) {
            const activeProvider = providers.find((provider) => provider.id === activeProviderId);
            patchActiveProviderSelection({ activeModel: getProviderFirstModelId(activeProvider) });
        }
    }

    syncActiveProviderSelection();
    saveProvidersToStorage();
}

async function saveProvidersToStorage() {
    try {
        await providersRepo.save({ providers, activeProviderId, activeModel });
    } catch (e) {}
}

function getActiveProvider() {
    return providers.find((provider) => provider.id === activeProviderId) || providers[0] || null;
}

function syncActiveProviderSelection() {
    if (providers.length === 0) {
        setActiveProviderSelection(null, '');
        return;
    }
    const activeProvider = providers.find((provider) => provider.id === activeProviderId) || providers[0];
    patchActiveProviderSelection({ activeProviderId: activeProvider.id });
    const modelIds = getProviderModelIds(activeProvider);
    if (!modelIds.includes(activeModel)) {
        patchActiveProviderSelection({ activeModel: modelIds[0] || '' });
    }
}

function isGenModel(model) {
    if (model && typeof model === 'object') {
        return normalizeModelType(model.type, getModelId(model)) === 'gen';
    }
    return inferModelType(model) === 'gen';
}

function updateModelDisplay() {
    const el = document.getElementById('displayModelName');
    if (!el) return;
    const logo = getActiveLogo();
    const logoHtml = renderLogoHtml(logo);
    el.innerHTML = `${logoHtml}<span class="model-info-text">${escapeHtml(activeModel || getProviderFirstModelId(getActiveProvider()) || '未配置')}</span>`;
}

function renderModelDropdown() {
    if (!modelDropdown) return;
    modelDropdown.innerHTML = '';
    const filtered = [];
    providers.forEach((provider) => {
        (provider.models || []).forEach((modelEntry) => {
            const modelId = getModelId(modelEntry);
            const genModel = isGenModel(modelEntry);
            if (imageGenMode ? genModel : !genModel) {
                filtered.push({
                    pid: provider.id,
                    pname: provider.name,
                    model: modelId,
                    logo: getModelDevLogo(provider.name, provider.apiUrl, modelId)
                });
            }
        });
    });
    if (filtered.length === 0) return;

    filtered.forEach((item) => {
        const isActive = item.pid === activeProviderId && item.model === activeModel;
        const div = document.createElement('div');
        div.className = 'model-dropdown-item' + (isActive ? ' active' : '');
        div.innerHTML = `<div class="dropdown-left">${renderLogoHtml(item.logo)}<span>${escapeHtml(item.model)}</span></div><span class="provider-name">${escapeHtml(item.pname)}</span>`;
        div.onclick = (event) => {
            event.stopPropagation();
            switchModel(item.pid, item.model);
        };
        modelDropdown.appendChild(div);
    });
}

function switchModel(pid, model) {
    setActiveProviderSelection(pid, model);
    saveProvidersToStorage();
    updateModelDisplay();
    renderModelDropdown();
    closeModelDropdown();
    const provider = getActiveProvider();
    if (retryBlockEl) {
        const block = retryBlockEl;
        retryBlockEl = null;
        regenerateMessage(block);
    } else if (provider) {
        showToast(`已切换到 ${provider.name} / ${model}`);
    }
}

function retryWithDropdown(blockEl) {
    retryBlockEl = blockEl;
    toggleModelDropdown();
}

function toggleModelDropdown() {
    let total = 0;
    providers.forEach((provider) => {
        (provider.models || []).forEach((modelEntry) => {
            if (imageGenMode ? isGenModel(modelEntry) : !isGenModel(modelEntry)) total++;
        });
    });
    if (total === 0) {
        showToast('当前模式无可用的模型');
        return;
    }
    modelDropdown.classList.toggle('show');
    if (modelDropdown.classList.contains('show')) {
        document.body.appendChild(modelDropdown);
        renderModelDropdown();
        const btn = document.querySelector('.model-info');
        if (btn) {
            const rect = btn.getBoundingClientRect();
            modelDropdown.style.right = (window.innerWidth - rect.right) + 'px';
            modelDropdown.style.bottom = (window.innerHeight - rect.top + 8) + 'px';
        }
    } else {
        const switcher = document.querySelector('.model-switcher');
        if (switcher) switcher.appendChild(modelDropdown);
        modelDropdown.style.right = '';
        modelDropdown.style.bottom = '';
    }
}

function closeModelDropdown() {
    if (!modelDropdown || !modelDropdown.classList.contains('show')) return;
    modelDropdown.classList.remove('show');
    modelDropdown.style.right = '';
    modelDropdown.style.bottom = '';
    const switcher = document.querySelector('.model-switcher');
    if (switcher) switcher.appendChild(modelDropdown);
}

document.addEventListener('click', (event) => {
    if (!event.target.closest('.model-switcher') && !event.target.closest('.model-dropdown')) {
        closeModelDropdown();
    }
});

function getModelDevLogo(providerName, apiUrl, modelName) {
    const key = (providerName || '').toLowerCase() + '|' + (apiUrl || '').toLowerCase() + '|' + (modelName || '').toLowerCase();
    const candidates = [
        ['openai', ['openai', 'gpt-', 'chatgpt', 'o1', 'o3', 'o4']],
        ['anthropic', ['anthropic', 'claude']],
        ['google', ['google', 'gemini', 'gemma', 'generativelanguage', 'palm']],
        ['deepseek', ['deepseek']],
        ['mistral', ['mistral', 'ministral', 'codestral']],
        ['meta', ['meta', 'llama', 'llama3', 'llama4']],
        ['alibaba', ['alibaba', 'qwen', 'tongyi', 'dashscope']],
        ['zhipuai', ['zhipu', 'glm', 'chatglm', 'bigmodel']],
        ['moonshot', ['moonshot', 'kimi']],
        ['xai', ['x.ai', 'xai', 'grok']],
        ['minimax', ['minimax']],
        ['baidu', ['baidu', 'ernie', 'wenxin', 'qianfan']],
        ['bytedance', ['bytedance', 'doubao', 'volcengine', 'volc', 'ark']],
        ['cohere', ['cohere', 'command']],
        ['groq', ['groq']],
        ['fireworks', ['fireworks']],
        ['perplexity', ['perplexity', 'pplx', 'sonar']],
        ['replicate', ['replicate']],
        ['together', ['together']],
        ['cerebras', ['cerebras']],
        ['upstage', ['upstage', 'solar']],
        ['xiaomi', ['xiaomi', 'xiaomimimo', 'mimo']],
        ['nvidia', ['nvidia', 'nvapi', 'nemotron']],
        ['iflowcn', ['iflow']],
        ['stepfun', ['stepfun', 'step-']],
        ['huggingface', ['huggingface', 'hf.co']],
        ['tencent', ['tencent', 'hunyuan', 'hy', 'tencentcloud']]
    ];
    for (const [pid, patterns] of candidates) {
        for (const pattern of patterns) {
            if (key.includes(pattern)) {
                return `https://models.dev/logos/${encodeURIComponent(pid)}.svg`;
            }
        }
    }
    return null;
}

function getLogoForModel(modelName) {
    for (const provider of providers) {
        if ((provider.models || []).some((model) => getModelId(model) === modelName)) {
            return getModelDevLogo(provider.name, provider.apiUrl, modelName);
        }
    }
    return null;
}

function getActiveLogo() {
    const provider = getActiveProvider();
    if (!provider) return null;
    return getModelDevLogo(provider.name, provider.apiUrl, activeModel);
}

function flushEditingProvider() {
    const provider = getProviderById(editingProviderId);
    if (!provider) return;
    const nameEl = document.getElementById('editPname');
    const urlEl = document.getElementById('editPurl');
    const keyEl = document.getElementById('editPkey');
    patchProviderById(editingProviderId, {
        name: nameEl ? (nameEl.value.trim() || provider.name) : provider.name,
        apiUrl: urlEl ? urlEl.value.trim() : provider.apiUrl,
        apiKey: keyEl ? keyEl.value.trim() : provider.apiKey
    });
}

function toggleModelTypeInEditing(idx) {
    flushEditingProvider();
    const provider = getProviderById(editingProviderId);
    if (!provider || !provider.models || !provider.models[idx]) return;
    const model = normalizeProviderModel(provider.models[idx]);
    if (!model) return;
    const models = [...provider.models];
    models[idx] = {
        ...model,
        type: model.type === 'gen' ? 'chat' : 'gen'
    };
    patchProviderById(editingProviderId, { models });
    renderSettingsRight();
    updateSettingsDirtyState();
}

function renderSettingsLeft() {
    const list = document.getElementById('settingsLeftList');
    if (!list) return;
    list.innerHTML = '';
    providers.forEach((provider) => {
        const item = document.createElement('div');
        const isEditing = provider.id === editingProviderId;
        const isActive = provider.id === activeProviderId;
        item.className = 'provider-nav-item' + (isEditing ? ' selected' : '') + (isActive && !isEditing ? ' active' : '');
        item.innerHTML = `<span>${escapeHtml(provider.name)}</span>${isActive ? '<span class="nav-badge">当前</span>' : ''}`;
        item.title = provider.name;
        item.onclick = () => selectProviderForEdit(provider.id);
        list.appendChild(item);
    });
}

function renderSettingsRight() {
    const panel = document.getElementById('settingsRightPanel');
    if (!panel) return;
    const provider = providers.find((item) => item.id === editingProviderId);
    if (!provider) {
        panel.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding-top:60px;">请从左侧选择一个运营商</div>';
        return;
    }
    const isActive = provider.id === activeProviderId;
    const modelsHtml = (provider.models || []).map((model, i) => {
        const modelId = getModelId(model);
        const modelType = isGenModel(model) ? 'gen' : 'chat';
        const logoHtml = renderLogoHtml(getModelDevLogo(provider.name, provider.apiUrl, modelId), true);
        const typeLabel = modelType === 'gen' ? '生图' : '对话';
        const typeTitle = modelType === 'gen' ? '点击切换为对话模型' : '点击切换为生图模型';
        return `<span class="model-tag">${logoHtml}${escapeHtml(modelId)}<span onclick="toggleModelTypeInEditing(${i})" title="${typeTitle}" style="margin-left:6px;padding:0 6px;border-radius:999px;border:1px solid var(--border-color);font-size:10px;line-height:18px;cursor:pointer;color:var(--text-muted);">${typeLabel}</span><span class="tag-x" onclick="removeModelFromEditing(${i})">×</span></span>`;
    }).join('');

    panel.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px;">
            <label style="margin:0;white-space:nowrap;">运营商名称</label>
            <input type="text" id="editPname" value="${escapeHtml(provider.name)}" placeholder="运营商名称" style="flex:1;">
            ${isActive ? '<span style="font-size:11px;color:var(--text-muted);white-space:nowrap;">✓ 当前使用</span>' : '<button class="set-active-from-modal" onclick="setActiveFromModal()">设为当前</button>'}
        </div>
        <label>API URL</label>
        <input type="text" id="editPurl" value="${escapeHtml(provider.apiUrl || '')}" placeholder="API 端点地址">
        <label>API Key</label>
        <input type="password" id="editPkey" value="${escapeHtml(provider.apiKey || '')}" placeholder="sk-...">
        <div style="display:flex;justify-content:space-between;align-items:center;">
            <label style="margin:0;">模型列表</label>
            <button class="set-active-from-modal" onclick="fetchModels()" style="font-size:11px;padding:2px 10px;">获取模型</button>
        </div>
        <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">点击模型后的“对话/生图”标签可切换类型</div>
        <div class="models-section">
            <div class="models-list" id="editModelsList">
                ${modelsHtml}
                <button class="tag-add-btn" onclick="showAddModelInput()">+ 添加</button>
            </div>
        </div>
        <div class="settings-right-actions">
            <button class="del-btn" onclick="deleteProviderFromModal()" ${providers.length <= 1 ? 'disabled' : ''}>删除此运营商</button>
        </div>
    `;
}

function selectProviderForEdit(id) {
    flushEditingProvider();
    editingProviderId = id;
    renderSettingsLeft();
    renderSettingsRight();
    updateSettingsDirtyState();
}

function addModelToEditing() {
    const provider = getProviderById(editingProviderId);
    if (!provider) return;
    patchProviderById(editingProviderId, {
        models: [...(provider.models || []), { id: '', type: 'chat' }]
    });
    renderSettingsRight();
    updateSettingsDirtyState();
}

function removeModelFromEditing(idx) {
    flushEditingProvider();
    const provider = getProviderById(editingProviderId);
    if (!provider || !provider.models) return;
    patchProviderById(editingProviderId, {
        models: provider.models.filter((_, modelIndex) => modelIndex !== idx)
    });
    renderSettingsRight();
    updateSettingsDirtyState();
}

function showAddModelInput() {
    const list = document.getElementById('editModelsList');
    if (!list) return;
    const btn = list.querySelector('.tag-add-btn');
    if (btn) btn.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'tag-add-input';
    input.placeholder = '输入模型名';
    let committed = false;
    const commit = () => {
        if (committed) return;
        committed = true;
        commitNewModel(input);
    };
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commit();
        }
    });
    input.addEventListener('blur', () => {
        setTimeout(commit, 120);
    });
    list.appendChild(input);
    input.focus();
}

function commitNewModel(input) {
    flushEditingProvider();
    const value = input.value.trim();
    if (value) {
        const provider = getProviderById(editingProviderId);
        if (provider) {
            const nextModel = normalizeProviderModel(value);
            if (nextModel) {
                patchProviderById(editingProviderId, {
                    models: [...(provider.models || []), nextModel]
                });
            }
        }
    }
    renderSettingsRight();
    updateSettingsDirtyState();
}

async function fetchModels() {
    flushEditingProvider();
    const provider = getProviderById(editingProviderId);
    if (!provider) {
        showToast('请先选择一个运营商');
        return;
    }
    const baseUrl = getApiBaseUrl(provider.apiUrl);
    if (!baseUrl) {
        showToast('请先填写 API URL');
        return;
    }
    try {
        let fetchedModels = (await requestModelList({
            apiUrl: provider.apiUrl,
            apiKey: provider.apiKey || ''
        })).map((item) => normalizeProviderModel(item)).filter(Boolean);
        if (fetchedModels.length === 0) {
            showToast('未获取到模型列表');
            return;
        }
        const existingById = new Map((provider.models || []).map((model) => [getModelId(model), normalizeProviderModel(model)]));
        fetchedModels = fetchedModels.map((model) => {
            const existing = existingById.get(model.id);
            return existing ? { id: model.id, type: existing.type } : model;
        });
        const fetchedIds = fetchedModels.map((model) => model.id);
        const existing = (provider.models || [])
            .map(normalizeProviderModel)
            .filter((model) => model && !fetchedIds.includes(model.id));
        patchProviderById(editingProviderId, {
            models: [...fetchedModels, ...existing]
        });
        renderSettingsRight();
        updateSettingsDirtyState();
        showToast(`已获取 ${fetchedModels.length} 个模型`);
    } catch (err) {
        showToast('获取失败: ' + (err.message || '未知错误'));
    }
}

function setActiveFromModal() {
    if (!editingProviderId) return;
    const provider = getProviderById(editingProviderId);
    setActiveProviderSelection(editingProviderId, getProviderFirstModelId(provider));
    renderSettingsLeft();
    renderSettingsRight();
    updateModelDisplay();
    updateSettingsDirtyState();
}

function deleteProviderFromModal() {
    if (providers.length <= 1) return;
    removeProviderById(editingProviderId);
    syncActiveProviderSelection();
    editingProviderId = providers[0]?.id || null;
    renderSettingsLeft();
    renderSettingsRight();
    updateModelDisplay();
    updateSettingsDirtyState();
}

function addProviderInModal() {
    const newId = Date.now();
    appendProvider(normalizeProvider({ id: newId, name: '新运营商', apiUrl: '', apiKey: '', models: [] }));
    editingProviderId = newId;
    renderSettingsLeft();
    renderSettingsRight();
    updateSettingsDirtyState();
}

function getSettingsSnapshot() {
    return deepClone({ providers, activeProviderId, activeModel });
}

function hasUnsavedSettingsChanges() {
    if (!providersBackup) return false;
    if (editingProviderId != null) flushEditingProvider();
    return JSON.stringify(getSettingsSnapshot()) !== JSON.stringify(providersBackup);
}

function updateSettingsDirtyState() {
    const dirtyHint = document.getElementById('settingsDirtyHint');
    const saveBtn = document.getElementById('saveSettingsBtn');
    const isDirty = hasUnsavedSettingsChanges();

    if (dirtyHint) {
        dirtyHint.style.display = isDirty ? 'inline' : 'none';
    }
    if (saveBtn) {
        saveBtn.textContent = isDirty ? '保存配置*' : '保存配置';
    }
}

function openSettings() {
    providersBackup = getSettingsSnapshot();
    editingProviderId = activeProviderId || providers[0]?.id || null;
    renderSettingsLeft();
    renderSettingsRight();
    document.getElementById('settingsModal').style.display = 'flex';
    updateDataTransferHint();
    updateSettingsDirtyState();
}

function closeSettings() {
    if (hasUnsavedSettingsChanges() && !window.confirm('当前有未保存的配置更改，确定要放弃吗？')) {
        return;
    }
    if (providersBackup) {
        const restored = deepClone(providersBackup);
        setProvidersState(restored.providers, restored.activeProviderId, restored.activeModel);
        providersBackup = null;
        updateModelDisplay();
        renderModelDropdown();
    }
    document.getElementById('settingsModal').style.display = 'none';
    updateSettingsDirtyState();
}

function saveSettings() {
    flushEditingProvider();
    syncActiveProviderSelection();
    providersBackup = null;
    saveProvidersToStorage();
    updateModelDisplay();
    renderModelDropdown();
    document.getElementById('settingsModal').style.display = 'none';
    updateSettingsDirtyState();
    showToast('配置已保存');
}

function getSelectedDataScope() {
    const select = document.getElementById('dataScopeSelect');
    return normalizeAppDataScope(select ? select.value : APP_DATA_SCOPE_FULL);
}

function getSelectedImportMode() {
    const select = document.getElementById('importModeSelect');
    return normalizeAppImportMode(select ? select.value : APP_IMPORT_MODE_OVERWRITE);
}

function updateDataTransferHint() {
    const titleEl = document.getElementById('settingsTransferTitle');
    const listEl = document.getElementById('settingsTransferList');
    if (!titleEl || !listEl) return;
    const hint = buildDataTransferHint(getSelectedDataScope(), getSelectedImportMode());
    titleEl.textContent = hint.title;
    listEl.innerHTML = hint.lines.map((line) => `<div>${escapeHtml(line)}</div>`).join('');
}

function getFullAppStateSnapshot() {
    return createAppStateSnapshot({
        providers,
        activeProviderId,
        activeModel,
        paramPresets,
        activePresetId,
        genTemplates,
        activeGenTemplateId,
        sessions,
        currentChatSessionId,
        currentGenSessionId,
        favorites
    });
}

function updateImportUndoState() {
    const undoBtn = document.getElementById('undoImportBtn');
    if (!undoBtn) return;
    undoBtn.disabled = !lastImportRollback;
}

function exportProviders(includeApiKeys = false) {
    flushEditingProvider();
    const scope = getSelectedDataScope();
    const data = createAppExportData({
        providers,
        activeProviderId,
        activeModel,
        paramPresets,
        activePresetId,
        genTemplates,
        activeGenTemplateId,
        sessions: deepClone(sessions),
        favorites,
        currentChatSessionId,
        currentGenSessionId,
        exportedAt: new Date().toISOString()
    }, {
        includeApiKeys,
        scope
    });
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'chat-' + scope + '-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已导出${includeApiKeys ? '（含密钥）' : '（不含密钥）'} · ${getAppDataScopeLabel(scope)}`);
}

function renderImportPreviewModal(data) {
    const viewModel = buildImportPreviewViewModel(data);
    renderImportPreviewElements({
        modeEl: document.getElementById('importPreviewMode'),
        listEl: document.getElementById('importPreviewList'),
        effectEl: document.getElementById('importPreviewEffect'),
        changesEl: document.getElementById('importPreviewChanges')
    }, viewModel);
}

function openImportPreviewModal(data) {
    renderImportPreviewModal(data);
    document.getElementById('importPreviewModal').style.display = 'flex';
    return new Promise((resolve) => {
        importPreviewResolver = resolve;
    });
}

function closeImportPreviewModal(confirmed) {
    document.getElementById('importPreviewModal').style.display = 'none';
    if (importPreviewResolver) {
        const resolve = importPreviewResolver;
        importPreviewResolver = null;
        resolve(confirmed === true);
    }
}

function confirmImportPreview() {
    closeImportPreviewModal(true);
}

function cancelImportPreview() {
    closeImportPreviewModal(false);
}

document.addEventListener('keydown', function(event) {
    const modal = document.getElementById('importPreviewModal');
    if (!modal || modal.style.display !== 'flex') return;
    if (event.key === 'Escape') {
        event.preventDefault();
        cancelImportPreview();
        return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        confirmImportPreview();
    }
});

async function applyImportedData(resolved) {
    const sections = resolved.includedSections || {};
    const nextState = resolved.nextState || {};

    if (sections.providers) {
        if (!Array.isArray(nextState.providers)) throw new Error('配置数据格式无效');
        const nextProviders = nextState.providers.map(normalizeProvider);
        setProvidersState(
            nextProviders,
            nextState.activeProviderId || nextProviders[0]?.id || null,
            nextState.activeModel || getProviderFirstModelId(nextProviders[0]) || ''
        );
        syncActiveProviderSelection();
        editingProviderId = activeProviderId;
        providersBackup = getSettingsSnapshot();
        renderSettingsLeft();
        renderSettingsRight();
        updateModelDisplay();
        renderModelDropdown();
        saveProvidersToStorage();
    }

    if (sections.presets && nextState.paramPresets && Array.isArray(nextState.paramPresets)) {
        setPresetsState(
            nextState.paramPresets,
            nextState.activePresetId || nextState.paramPresets[0]?.id || null
        );
        if (!paramPresets.find((preset) => preset.id === activePresetId)) {
            setActivePresetIdValue(paramPresets[0]?.id || null);
        }
        savePresets();
        renderPresetTags();
    }

    if (sections.genTemplates && Array.isArray(nextState.genTemplates)) {
        setGenTemplatesState(nextState.genTemplates, nextState.activeGenTemplateId || null);
        normalizeGenTemplatesState();
        await saveGenTemplatesToStorage();
        renderGenTemplateControls();
    }

    if (sections.sessions && nextState.sessions && Array.isArray(nextState.sessions)) {
        setSessionsState(
            nextState.sessions,
            nextState.currentChatSessionId || nextState.sessions[0]?.id || null,
            nextState.currentGenSessionId || null
        );
        normalizeSessionState();
        saveSessionsToStorage();
        switchChat(getCurrentId());
    }

    if (sections.favorites && nextState.favorites && Array.isArray(nextState.favorites)) {
        setFavoritesList(nextState.favorites);
        normalizeFavoritesState();
        saveFavorites();
        if (favMode) renderFavorites();
    }

    updateSettingsDirtyState();
    showToast(`已导入 · ${getAppDataScopeLabel(resolved.exportScope)} · ${getAppImportModeLabel(resolved.importMode)}`, {
        actionLabel: '撤销',
        onAction: () => {
            undoLastImport();
        },
        duration: 5000
    });
}

async function undoLastImport() {
    if (!lastImportRollback) return;
    const snapshot = createAppStateSnapshot(lastImportRollback);
    lastImportRollback = null;

    setProvidersState(
        (snapshot.providers || []).map(normalizeProvider),
        snapshot.activeProviderId || null,
        snapshot.activeModel || ''
    );
    syncActiveProviderSelection();
    setPresetsState(snapshot.paramPresets || [], snapshot.activePresetId || null);
    setGenTemplatesState(snapshot.genTemplates || [], snapshot.activeGenTemplateId || null);
    normalizeGenTemplatesState();
    setSessionsState(snapshot.sessions || [], snapshot.currentChatSessionId || null, snapshot.currentGenSessionId || null);
    normalizeSessionState();
    setFavoritesList(snapshot.favorites || []);
    normalizeFavoritesState();

    await saveProvidersToStorage();
    await savePresets();
    await saveGenTemplatesToStorage();
    await saveSessionsToStorage();
    await saveFavorites();

    editingProviderId = activeProviderId || providers[0]?.id || null;
    providersBackup = getSettingsSnapshot();
    renderSettingsLeft();
    renderSettingsRight();
    renderPresetTags();
    renderGenTemplateControls();
    updateModelDisplay();
    renderModelDropdown();
    renderSidebar();
    if (favMode) {
        renderFavorites();
    } else {
        renderChatArea();
    }
    updateSettingsDirtyState();
    updateImportUndoState();
    showToast('已撤销上一次导入');
}

function importProviders(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
        try {
            const data = parseAppImportText(event.target.result);
            const resolved = resolveAppImportData({
                providers,
                activeProviderId,
                activeModel,
                paramPresets,
                activePresetId,
                genTemplates,
                activeGenTemplateId,
                sessions,
                currentChatSessionId,
                currentGenSessionId,
                favorites
            }, data, {
                mode: getSelectedImportMode()
            });
            const confirmed = await openImportPreviewModal(resolved);
            if (!confirmed) {
                input.value = '';
                return;
            }
            lastImportRollback = getFullAppStateSnapshot();
            await applyImportedData(resolved);
            updateImportUndoState();
        } catch (err) {
            showToast('导入失败: ' + getImportErrorMessage(err));
        }
    };
    reader.readAsText(file);
    input.value = '';
}

document.addEventListener('input', function(event) {
    if (event.target.closest('#settingsModal')) {
        updateSettingsDirtyState();
    }
});

document.addEventListener('change', function(event) {
    if (event.target.closest('#settingsModal')) {
        if (event.target.id === 'dataScopeSelect' || event.target.id === 'importModeSelect') {
            updateDataTransferHint();
        }
        updateSettingsDirtyState();
    }
});
