function escapeHtmlString(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeHtml(str) {
    return escapeHtmlString(str);
}

function getApiBaseUrl(url) {
    if (!url) return url;
    const trimmed = url.trim().replace(/\/+$/, '');
    const suffixes = [
        '/chat/completions',
        '/images/generations',
        '/responses',
        '/models'
    ];
    for (const suffix of suffixes) {
        if (trimmed.endsWith(suffix)) {
            return trimmed.slice(0, -suffix.length);
        }
    }
    return trimmed;
}

function normalizeApiUrl(url) {
    const baseUrl = getApiBaseUrl(url);
    if (!baseUrl) return baseUrl;
    if (!baseUrl.endsWith('/chat/completions')) {
        return baseUrl + '/chat/completions';
    }
    return baseUrl;
}

function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
}

function buildToastViewModel(message, options = {}) {
    const duration = Number(options.duration);
    return {
        message: String(message || ''),
        actionLabel: typeof options.actionLabel === 'string' ? options.actionLabel : '',
        duration: Number.isFinite(duration) && duration > 0 ? duration : 2500
    };
}

function renderToastElement(toast, viewModel, onAction, documentRef = document) {
    if (!toast || !documentRef || typeof documentRef.createElement !== 'function') return;
    toast.innerHTML = '';

    const messageSpan = documentRef.createElement('span');
    messageSpan.textContent = viewModel.message;
    toast.appendChild(messageSpan);

    if (viewModel.actionLabel && typeof onAction === 'function') {
        const actionBtn = documentRef.createElement('button');
        actionBtn.className = 'toast-action';
        actionBtn.type = 'button';
        actionBtn.textContent = viewModel.actionLabel;
        actionBtn.onclick = onAction;
        toast.appendChild(actionBtn);
    }
}

function pruneFavoriteSelectionIds(selectedIds, favoritesList) {
    const validIds = new Set(
        (Array.isArray(favoritesList) ? favoritesList : [])
            .map((favorite) => Number(favorite && favorite.id))
            .filter((id) => Number.isFinite(id))
    );
    const seen = new Set();
    return (Array.isArray(selectedIds) ? selectedIds : [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && validIds.has(id) && !seen.has(id) && seen.add(id));
}

function buildFavoriteSelectionSummary(visibleFavoriteIds, selectedIds) {
    const visibleIds = Array.from(new Set(
        (Array.isArray(visibleFavoriteIds) ? visibleFavoriteIds : [])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id))
    ));
    const selectionIds = Array.from(new Set(
        (Array.isArray(selectedIds) ? selectedIds : [])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id))
    ));
    const visibleSet = new Set(visibleIds);
    const selectedSet = new Set(selectionIds);
    let selectedVisibleCount = 0;

    visibleSet.forEach((id) => {
        if (selectedSet.has(id)) selectedVisibleCount += 1;
    });

    return {
        visibleCount: visibleIds.length,
        selectedCount: selectionIds.length,
        selectedVisibleCount,
        hiddenSelectedCount: Math.max(selectionIds.length - selectedVisibleCount, 0),
        hasSelection: selectionIds.length > 0,
        allVisibleSelected: visibleIds.length > 0 && selectedVisibleCount === visibleIds.length
    };
}

function normalizeFavoriteSortMode(sortMode) {
    const value = String(sortMode || '').trim().toLowerCase();
    if (['oldest', 'prompt-asc', 'prompt-desc'].includes(value)) return value;
    return 'newest';
}

function normalizeFavoriteSearchQuery(query) {
    return String(query || '').trim().toLowerCase();
}

function favoriteMatchesQuery(favorite, query) {
    const normalizedQuery = normalizeFavoriteSearchQuery(query);
    if (!normalizedQuery) return true;
    const prompt = typeof favorite?.prompt === 'string' ? favorite.prompt.toLowerCase() : '';
    const tags = Array.isArray(favorite?.tags) ? favorite.tags.join(' ').toLowerCase() : '';
    return prompt.includes(normalizedQuery) || tags.includes(normalizedQuery);
}

function sortFavoritesList(list, sortMode) {
    const normalizedSortMode = normalizeFavoriteSortMode(sortMode);
    const favoritesList = Array.isArray(list) ? list.slice() : [];
    return favoritesList.sort((left, right) => {
        if (normalizedSortMode === 'prompt-asc' || normalizedSortMode === 'prompt-desc') {
            const leftPrompt = typeof left?.prompt === 'string' ? left.prompt : '';
            const rightPrompt = typeof right?.prompt === 'string' ? right.prompt : '';
            const result = leftPrompt.localeCompare(rightPrompt, 'zh-Hans-CN-u-co-pinyin', { sensitivity: 'base' });
            return normalizedSortMode === 'prompt-desc' ? -result : result;
        }
        const leftTime = Number(left?.addedAt) || 0;
        const rightTime = Number(right?.addedAt) || 0;
        return normalizedSortMode === 'oldest' ? leftTime - rightTime : rightTime - leftTime;
    });
}

function filterFavoritesList(list, options = {}) {
    const tag = typeof options.tag === 'string' && options.tag.trim() ? options.tag : null;
    const query = normalizeFavoriteSearchQuery(options.query);
    const filtered = (Array.isArray(list) ? list : []).filter((favorite) => {
        if (tag && !(Array.isArray(favorite?.tags) && favorite.tags.includes(tag))) return false;
        return favoriteMatchesQuery(favorite, query);
    });
    return sortFavoritesList(filtered, options.sortMode);
}

function normalizeFavoriteTag(tag) {
    return String(tag || '').trim().replace(/\s+/g, '');
}

function parseFavoriteTagInput(rawInput) {
    const seen = new Set();
    return String(rawInput || '')
        .split(/[,\n，]+/)
        .map((tag) => normalizeFavoriteTag(tag))
        .filter((tag) => tag && !seen.has(tag) && seen.add(tag));
}

function applyFavoriteTagsBatch(list, favoriteIds, tagsToApply) {
    const idSet = new Set(
        (Array.isArray(favoriteIds) ? favoriteIds : [])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id))
    );
    const tags = parseFavoriteTagInput(tagsToApply);
    let changedCount = 0;

    const nextList = (Array.isArray(list) ? list : []).map((favorite) => {
        if (!idSet.has(Number(favorite?.id))) return favorite;
        const currentTags = Array.isArray(favorite?.tags) ? favorite.tags : [];
        const nextTags = [...currentTags];
        let changed = false;

        tags.forEach((tag) => {
            if (!nextTags.includes(tag)) {
                nextTags.push(tag);
                changed = true;
            }
        });

        if (!changed) return favorite;
        changedCount += 1;
        return {
            ...favorite,
            tags: nextTags
        };
    });

    return {
        tags,
        changedCount,
        nextList
    };
}

function removeFavoriteTagsBatch(list, favoriteIds, tagsToRemove) {
    const idSet = new Set(
        (Array.isArray(favoriteIds) ? favoriteIds : [])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id))
    );
    const tags = parseFavoriteTagInput(tagsToRemove);
    if (!tags.length) {
        return {
            tags,
            changedCount: 0,
            nextList: Array.isArray(list) ? list.slice() : []
        };
    }

    const tagSet = new Set(tags);
    let changedCount = 0;

    const nextList = (Array.isArray(list) ? list : []).map((favorite) => {
        if (!idSet.has(Number(favorite?.id))) return favorite;
        const currentTags = Array.isArray(favorite?.tags) ? favorite.tags : [];
        const nextTags = currentTags.filter((tag) => !tagSet.has(tag));
        if (nextTags.length === currentTags.length) return favorite;
        changedCount += 1;
        return {
            ...favorite,
            tags: nextTags
        };
    });

    return {
        tags,
        changedCount,
        nextList
    };
}

function normalizeSessionSearchQuery(query) {
    return String(query || '').trim().toLowerCase();
}

function sessionMatchesSidebarQuery(session, query) {
    const normalizedQuery = normalizeSessionSearchQuery(query);
    if (!normalizedQuery) return true;
    const title = typeof session?.title === 'string' ? session.title.toLowerCase() : '';
    const tags = Array.isArray(session?.tags) ? session.tags.join(' ').toLowerCase() : '';
    return title.includes(normalizedQuery) || tags.includes(normalizedQuery);
}

function filterSessionList(list, options = {}) {
    const tag = typeof options.tag === 'string' && options.tag.trim() ? options.tag : null;
    const query = normalizeSessionSearchQuery(options.query);
    return (Array.isArray(list) ? list : []).filter((session) => {
        if (tag && !(Array.isArray(session?.tags) && session.tags.includes(tag))) return false;
        return sessionMatchesSidebarQuery(session, query);
    });
}

function normalizeSessionTag(tag) {
    return String(tag || '').trim();
}

function parseSessionTagInput(rawInput) {
    const seen = new Set();
    return String(rawInput || '')
        .split(/[\s,\n，]+/)
        .map((tag) => normalizeSessionTag(tag))
        .filter((tag) => tag && !seen.has(tag) && seen.add(tag));
}

function applySessionTagsBatch(list, sessionIds, tagsToApply) {
    const idSet = new Set(
        (Array.isArray(sessionIds) ? sessionIds : [])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id))
    );
    const tags = parseSessionTagInput(tagsToApply);
    let changedCount = 0;

    const nextList = (Array.isArray(list) ? list : []).map((session) => {
        if (!idSet.has(Number(session?.id))) return session;
        const currentTags = Array.isArray(session?.tags) ? session.tags : [];
        const nextTags = [...currentTags];
        let changed = false;

        tags.forEach((tag) => {
            if (!nextTags.includes(tag)) {
                nextTags.push(tag);
                changed = true;
            }
        });

        if (!changed) return session;
        changedCount += 1;
        return {
            ...session,
            tags: nextTags
        };
    });

    return {
        tags,
        changedCount,
        nextList
    };
}

function removeSessionTagsBatch(list, sessionIds, tagsToRemove) {
    const idSet = new Set(
        (Array.isArray(sessionIds) ? sessionIds : [])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id))
    );
    const tags = parseSessionTagInput(tagsToRemove);
    if (!tags.length) {
        return {
            tags,
            changedCount: 0,
            nextList: Array.isArray(list) ? list.slice() : []
        };
    }

    const tagSet = new Set(tags);
    let changedCount = 0;

    const nextList = (Array.isArray(list) ? list : []).map((session) => {
        if (!idSet.has(Number(session?.id))) return session;
        const currentTags = Array.isArray(session?.tags) ? session.tags : [];
        const nextTags = currentTags.filter((tag) => !tagSet.has(tag));
        if (nextTags.length === currentTags.length) return session;
        changedCount += 1;
        return {
            ...session,
            tags: nextTags
        };
    });

    return {
        tags,
        changedCount,
        nextList
    };
}

function createAppStateSnapshot(state = {}) {
    return deepClone({
        providers: Array.isArray(state.providers) ? state.providers : [],
        activeProviderId: state.activeProviderId ?? null,
        activeModel: typeof state.activeModel === 'string' ? state.activeModel : '',
        paramPresets: Array.isArray(state.paramPresets) ? state.paramPresets : [],
        activePresetId: state.activePresetId ?? null,
        genTemplates: Array.isArray(state.genTemplates) ? state.genTemplates : [],
        activeGenTemplateId: state.activeGenTemplateId ?? null,
        sessions: Array.isArray(state.sessions) ? state.sessions : [],
        currentChatSessionId: state.currentChatSessionId ?? null,
        currentGenSessionId: state.currentGenSessionId ?? null,
        favorites: Array.isArray(state.favorites) ? state.favorites : []
    });
}

function getProviderSelectionLabel(providers, providerId, modelId) {
    const provider = (Array.isArray(providers) ? providers : []).find((item) => item && item.id === providerId);
    const providerName = provider && provider.name ? provider.name : (providerId != null ? `运营商#${providerId}` : '未选择');
    const labelModel = modelId || '未选择模型';
    return `${providerName} / ${labelModel}`;
}

function getNamedSelectionLabel(items, id, fallbackPrefix, nameKey = 'name') {
    if (id == null) return '未选择';
    const item = (Array.isArray(items) ? items : []).find((entry) => entry && entry.id === id);
    if (item && item[nameKey]) return String(item[nameKey]);
    return `${fallbackPrefix}#${id}`;
}

const APP_EXPORT_SCHEMA_VERSION = 2;
const APP_DATA_SCOPE_FULL = 'full';
const APP_DATA_SCOPE_CONFIG = 'config';
const APP_DATA_SCOPE_SESSIONS = 'sessions';
const APP_DATA_SCOPE_FAVORITES = 'favorites';
const APP_IMPORT_MODE_OVERWRITE = 'overwrite';
const APP_IMPORT_MODE_MERGE = 'merge';

function sanitizeProvidersForExport(providers, options = {}) {
    const includeApiKeys = options.includeApiKeys === true;
    return (Array.isArray(providers) ? providers : []).map((provider) => ({
        ...provider,
        apiKey: includeApiKeys ? (provider.apiKey || '') : ''
    }));
}

function normalizeAppDataScope(scope) {
    const value = String(scope || '').trim().toLowerCase();
    if ([APP_DATA_SCOPE_CONFIG, APP_DATA_SCOPE_SESSIONS, APP_DATA_SCOPE_FAVORITES].includes(value)) {
        return value;
    }
    return APP_DATA_SCOPE_FULL;
}

function getAppDataScopeLabel(scope) {
    switch (normalizeAppDataScope(scope)) {
        case APP_DATA_SCOPE_CONFIG:
            return '仅配置';
        case APP_DATA_SCOPE_SESSIONS:
            return '仅会话';
        case APP_DATA_SCOPE_FAVORITES:
            return '仅收藏';
        default:
            return '完整数据';
    }
}

function normalizeAppImportMode(mode) {
    return String(mode || '').trim().toLowerCase() === APP_IMPORT_MODE_MERGE
        ? APP_IMPORT_MODE_MERGE
        : APP_IMPORT_MODE_OVERWRITE;
}

function getAppImportModeLabel(mode) {
    return normalizeAppImportMode(mode) === APP_IMPORT_MODE_MERGE ? '合并导入' : '覆盖导入';
}

function getAppDataScopeSections(scope) {
    switch (normalizeAppDataScope(scope)) {
        case APP_DATA_SCOPE_CONFIG:
            return { providers: true, presets: true, genTemplates: true, sessions: false, favorites: false };
        case APP_DATA_SCOPE_SESSIONS:
            return { providers: false, presets: false, genTemplates: false, sessions: true, favorites: false };
        case APP_DATA_SCOPE_FAVORITES:
            return { providers: false, presets: false, genTemplates: false, sessions: false, favorites: true };
        default:
            return { providers: true, presets: true, genTemplates: true, sessions: true, favorites: true };
    }
}

function createAppExportData(state = {}, options = {}) {
    const scope = normalizeAppDataScope(options.scope);
    const sections = getAppDataScopeSections(scope);
    const data = {
        schemaVersion: APP_EXPORT_SCHEMA_VERSION,
        exportScope: scope,
        exportedAt: state.exportedAt || new Date().toISOString()
    };

    if (sections.providers) {
        data.providers = sanitizeProvidersForExport(state.providers, options);
        data.activeProviderId = state.activeProviderId ?? null;
        data.activeModel = typeof state.activeModel === 'string' ? state.activeModel : '';
    }
    if (sections.presets) {
        data.paramPresets = Array.isArray(state.paramPresets) ? state.paramPresets : [];
        data.activePresetId = state.activePresetId ?? null;
    }
    if (sections.genTemplates) {
        data.genTemplates = Array.isArray(state.genTemplates) ? state.genTemplates : [];
        data.activeGenTemplateId = state.activeGenTemplateId ?? null;
    }
    if (sections.sessions) {
        data.sessions = Array.isArray(state.sessions) ? state.sessions : [];
        data.currentChatSessionId = state.currentChatSessionId ?? null;
        data.currentGenSessionId = state.currentGenSessionId ?? null;
    }
    if (sections.favorites) {
        data.favorites = Array.isArray(state.favorites) ? state.favorites : [];
    }

    return data;
}

function migrateAppImportData(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('无效格式');
    }

    const schemaVersion = Number(raw.schemaVersion) || 1;
    if (schemaVersion > APP_EXPORT_SCHEMA_VERSION) {
        throw new Error(`暂不支持导入 schemaVersion=${schemaVersion}`);
    }

    const exportScope = normalizeAppDataScope(raw.exportScope);
    const sections = getAppDataScopeSections(exportScope);
    const hasOwn = (key) => Object.prototype.hasOwnProperty.call(raw, key);

    const includedSections = {
        providers: sections.providers && (hasOwn('providers') || hasOwn('activeProviderId') || hasOwn('activeModel')),
        presets: sections.presets && (hasOwn('paramPresets') || hasOwn('presets') || hasOwn('activePresetId') || hasOwn('currentPresetId')),
        genTemplates: sections.genTemplates && (hasOwn('genTemplates') || hasOwn('activeGenTemplateId')),
        sessions: sections.sessions && (hasOwn('sessions') || hasOwn('currentChatSessionId') || hasOwn('currentGenSessionId') || hasOwn('currentSessionId')),
        favorites: sections.favorites && hasOwn('favorites')
    };

    if (!Object.values(includedSections).some(Boolean)) {
        throw new Error('导入文件不包含可用数据');
    }

    return {
        schemaVersion: APP_EXPORT_SCHEMA_VERSION,
        exportScope,
        includedSections,
        providers: Array.isArray(raw.providers) ? raw.providers : [],
        activeProviderId: raw.activeProviderId ?? null,
        activeModel: typeof raw.activeModel === 'string' ? raw.activeModel : '',
        paramPresets: Array.isArray(raw.paramPresets) ? raw.paramPresets : (Array.isArray(raw.presets) ? raw.presets : []),
        activePresetId: raw.activePresetId ?? raw.currentPresetId ?? null,
        genTemplates: Array.isArray(raw.genTemplates) ? raw.genTemplates : [],
        activeGenTemplateId: raw.activeGenTemplateId ?? null,
        sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
        currentChatSessionId: raw.currentChatSessionId ?? raw.currentSessionId ?? null,
        currentGenSessionId: raw.currentGenSessionId ?? null,
        favorites: Array.isArray(raw.favorites) ? raw.favorites : [],
        exportedAt: typeof raw.exportedAt === 'string' && raw.exportedAt ? raw.exportedAt : new Date().toISOString()
    };
}

function parseAppImportText(rawText) {
    let parsed;
    try {
        parsed = JSON.parse(rawText);
    } catch (error) {
        throw new Error('文件不是有效的 JSON');
    }
    return migrateAppImportData(parsed);
}

function getImportErrorMessage(error) {
    const message = error && typeof error.message === 'string' ? error.message.trim() : '';
    return message || '未知导入错误';
}

function buildCollectionIdContext(items) {
    const used = new Set();
    let maxId = 0;
    (Array.isArray(items) ? items : []).forEach((item) => {
        const id = Number(item && item.id);
        if (Number.isFinite(id)) {
            used.add(id);
            if (id > maxId) maxId = id;
        }
    });
    return {
        nextId() {
            maxId += 1;
            while (used.has(maxId)) maxId += 1;
            used.add(maxId);
            return maxId;
        },
        reserve(id) {
            const numericId = Number(id);
            if (!Number.isFinite(numericId)) return this.nextId();
            if (used.has(numericId)) return this.nextId();
            used.add(numericId);
            if (numericId > maxId) maxId = numericId;
            return numericId;
        }
    };
}

function mergeProviderCollections(currentProviders, importedProviders) {
    const currentList = Array.isArray(currentProviders) ? currentProviders.map((provider) => ({ ...provider })) : [];
    const importedList = Array.isArray(importedProviders) ? importedProviders : [];
    const idContext = buildCollectionIdContext(currentList);
    const fingerprintToIndex = new Map();
    const buildFingerprint = (provider) => `${String(provider?.name || '').trim().toLowerCase()}::${String(provider?.apiUrl || '').trim().toLowerCase()}`;

    currentList.forEach((provider, index) => {
        fingerprintToIndex.set(buildFingerprint(provider), index);
    });

    importedList.forEach((provider) => {
        const fingerprint = buildFingerprint(provider);
        const existingIndex = fingerprintToIndex.get(fingerprint);
        if (existingIndex != null) {
            const existing = currentList[existingIndex];
            const existingModels = Array.isArray(existing.models) ? existing.models : [];
            const importedModels = Array.isArray(provider.models) ? provider.models : [];
            const modelById = new Map(existingModels.map((model) => [String(model.id), model]));
            importedModels.forEach((model) => {
                const id = String(model && model.id || '');
                if (!id) return;
                if (!modelById.has(id)) modelById.set(id, model);
            });
            currentList[existingIndex] = {
                ...existing,
                ...provider,
                id: existing.id,
                apiKey: existing.apiKey || provider.apiKey || '',
                models: Array.from(modelById.values())
            };
            return;
        }

        currentList.push({
            ...provider,
            id: idContext.reserve(provider && provider.id)
        });
    });

    return currentList;
}

function mergeNamedCollections(currentItems, importedItems, nameKey = 'name') {
    const currentList = Array.isArray(currentItems) ? currentItems.map((item) => ({ ...item })) : [];
    const importedList = Array.isArray(importedItems) ? importedItems : [];
    const idContext = buildCollectionIdContext(currentList);
    const nameToIndex = new Map();

    currentList.forEach((item, index) => {
        const key = String(item && item[nameKey] || '').trim().toLowerCase();
        if (key) nameToIndex.set(key, index);
    });

    importedList.forEach((item) => {
        const key = String(item && item[nameKey] || '').trim().toLowerCase();
        const existingIndex = key ? nameToIndex.get(key) : undefined;
        if (existingIndex != null) {
            const existing = currentList[existingIndex];
            currentList[existingIndex] = {
                ...existing,
                ...item,
                id: existing.id
            };
            return;
        }

        const nextItem = {
            ...item,
            id: idContext.reserve(item && item.id)
        };
        currentList.push(nextItem);
        if (key) nameToIndex.set(key, currentList.length - 1);
    });

    return currentList;
}

function mergeSessionCollections(currentSessions, importedSessions) {
    const currentList = Array.isArray(currentSessions) ? currentSessions.map((session) => ({ ...session })) : [];
    const importedList = Array.isArray(importedSessions) ? importedSessions : [];
    const idContext = buildCollectionIdContext(currentList);

    importedList.forEach((session) => {
        currentList.push({
            ...session,
            id: idContext.reserve(session && session.id)
        });
    });

    return currentList;
}

function mergeFavoriteCollections(currentFavorites, importedFavorites) {
    const currentList = Array.isArray(currentFavorites) ? currentFavorites.map((favorite) => ({ ...favorite })) : [];
    const importedList = Array.isArray(importedFavorites) ? importedFavorites : [];
    const idContext = buildCollectionIdContext(currentList);
    const fingerprints = new Set(currentList.map((favorite) => `${String(favorite?.imageSrc || '')}::${String(favorite?.prompt || '')}`));

    importedList.forEach((favorite) => {
        const fingerprint = `${String(favorite?.imageSrc || '')}::${String(favorite?.prompt || '')}`;
        if (fingerprints.has(fingerprint)) return;
        fingerprints.add(fingerprint);
        currentList.push({
            ...favorite,
            id: idContext.reserve(favorite && favorite.id)
        });
    });

    return currentList;
}

function buildProviderMergeStats(currentProviders, importedProviders) {
    const currentList = Array.isArray(currentProviders) ? currentProviders : [];
    const importedList = Array.isArray(importedProviders) ? importedProviders : [];
    const buildFingerprint = (provider) => `${String(provider?.name || '').trim().toLowerCase()}::${String(provider?.apiUrl || '').trim().toLowerCase()}`;
    const currentFingerprints = new Set(currentList.map(buildFingerprint));
    let updated = 0;
    importedList.forEach((provider) => {
        if (currentFingerprints.has(buildFingerprint(provider))) updated += 1;
    });
    return {
        added: importedList.length - updated,
        updated,
        skipped: 0
    };
}

function buildNamedMergeStats(currentItems, importedItems, nameKey = 'name') {
    const currentList = Array.isArray(currentItems) ? currentItems : [];
    const importedList = Array.isArray(importedItems) ? importedItems : [];
    const currentNames = new Set(currentList.map((item) => String(item && item[nameKey] || '').trim().toLowerCase()).filter(Boolean));
    let updated = 0;
    importedList.forEach((item) => {
        if (currentNames.has(String(item && item[nameKey] || '').trim().toLowerCase())) updated += 1;
    });
    return {
        added: importedList.length - updated,
        updated,
        skipped: 0
    };
}

function buildSessionMergeStats(currentSessions, importedSessions) {
    return {
        added: Array.isArray(importedSessions) ? importedSessions.length : 0,
        updated: 0,
        skipped: 0
    };
}

function buildFavoriteMergeStats(currentFavorites, importedFavorites) {
    const currentList = Array.isArray(currentFavorites) ? currentFavorites : [];
    const importedList = Array.isArray(importedFavorites) ? importedFavorites : [];
    const fingerprints = new Set(currentList.map((favorite) => `${String(favorite?.imageSrc || '')}::${String(favorite?.prompt || '')}`));
    let skipped = 0;
    importedList.forEach((favorite) => {
        const fingerprint = `${String(favorite?.imageSrc || '')}::${String(favorite?.prompt || '')}`;
        if (fingerprints.has(fingerprint)) {
            skipped += 1;
        } else {
            fingerprints.add(fingerprint);
        }
    });
    return {
        added: importedList.length - skipped,
        updated: 0,
        skipped
    };
}

function resolveAppImportData(currentState, importedData, options = {}) {
    const mode = normalizeAppImportMode(options.mode);
    const current = currentState || {};
    const incoming = importedData || {};
    const includedSections = incoming.includedSections || {};

    const next = {
        providers: Array.isArray(current.providers) ? current.providers : [],
        activeProviderId: current.activeProviderId ?? null,
        activeModel: typeof current.activeModel === 'string' ? current.activeModel : '',
        paramPresets: Array.isArray(current.paramPresets) ? current.paramPresets : [],
        activePresetId: current.activePresetId ?? null,
        genTemplates: Array.isArray(current.genTemplates) ? current.genTemplates : [],
        activeGenTemplateId: current.activeGenTemplateId ?? null,
        sessions: Array.isArray(current.sessions) ? current.sessions : [],
        currentChatSessionId: current.currentChatSessionId ?? null,
        currentGenSessionId: current.currentGenSessionId ?? null,
        favorites: Array.isArray(current.favorites) ? current.favorites : []
    };
    const mergeStats = {};

    if (includedSections.providers) {
        if (mode === APP_IMPORT_MODE_MERGE) {
            mergeStats.providers = buildProviderMergeStats(next.providers, incoming.providers);
        }
        next.providers = mode === APP_IMPORT_MODE_MERGE
            ? mergeProviderCollections(next.providers, incoming.providers)
            : (Array.isArray(incoming.providers) ? incoming.providers : []);
        if (mode === APP_IMPORT_MODE_OVERWRITE) {
            next.activeProviderId = incoming.activeProviderId ?? null;
            next.activeModel = typeof incoming.activeModel === 'string' ? incoming.activeModel : '';
        }
    }
    if (includedSections.presets) {
        if (mode === APP_IMPORT_MODE_MERGE) {
            mergeStats.presets = buildNamedMergeStats(next.paramPresets, incoming.paramPresets, 'name');
        }
        next.paramPresets = mode === APP_IMPORT_MODE_MERGE
            ? mergeNamedCollections(next.paramPresets, incoming.paramPresets, 'name')
            : (Array.isArray(incoming.paramPresets) ? incoming.paramPresets : []);
        if (mode === APP_IMPORT_MODE_OVERWRITE) {
            next.activePresetId = incoming.activePresetId ?? null;
        }
    }
    if (includedSections.genTemplates) {
        if (mode === APP_IMPORT_MODE_MERGE) {
            mergeStats.genTemplates = buildNamedMergeStats(next.genTemplates, incoming.genTemplates, 'name');
        }
        next.genTemplates = mode === APP_IMPORT_MODE_MERGE
            ? mergeNamedCollections(next.genTemplates, incoming.genTemplates, 'name')
            : (Array.isArray(incoming.genTemplates) ? incoming.genTemplates : []);
        if (mode === APP_IMPORT_MODE_OVERWRITE) {
            next.activeGenTemplateId = incoming.activeGenTemplateId ?? null;
        }
    }
    if (includedSections.sessions) {
        if (mode === APP_IMPORT_MODE_MERGE) {
            mergeStats.sessions = buildSessionMergeStats(next.sessions, incoming.sessions);
        }
        next.sessions = mode === APP_IMPORT_MODE_MERGE
            ? mergeSessionCollections(next.sessions, incoming.sessions)
            : (Array.isArray(incoming.sessions) ? incoming.sessions : []);
        if (mode === APP_IMPORT_MODE_OVERWRITE) {
            next.currentChatSessionId = incoming.currentChatSessionId ?? null;
            next.currentGenSessionId = incoming.currentGenSessionId ?? null;
        }
    }
    if (includedSections.favorites) {
        if (mode === APP_IMPORT_MODE_MERGE) {
            mergeStats.favorites = buildFavoriteMergeStats(next.favorites, incoming.favorites);
        }
        next.favorites = mode === APP_IMPORT_MODE_MERGE
            ? mergeFavoriteCollections(next.favorites, incoming.favorites)
            : (Array.isArray(incoming.favorites) ? incoming.favorites : []);
    }

    return {
        ...incoming,
        importMode: mode,
        currentState: createAppStateSnapshot(current),
        mergeStats,
        nextState: next
    };
}

function summarizeAppImportData(data) {
    const includedSections = data && data.includedSections ? data.includedSections : {};
    const lines = [
        `导入范围：${getAppDataScopeLabel(data && data.exportScope)}`,
        `导入方式：${getAppImportModeLabel(data && data.importMode)}`
    ];
    const overwriteLabels = [];

    if (includedSections.providers) {
        lines.push(`运营商：${Array.isArray(data.providers) ? data.providers.length : 0} 个`);
        overwriteLabels.push('运营商配置');
        const stats = data && data.mergeStats && data.mergeStats.providers;
        if (stats && normalizeAppImportMode(data && data.importMode) === APP_IMPORT_MODE_MERGE) {
            lines.push(`· 新增 ${stats.added} / 更新 ${stats.updated}`);
        }
    }
    if (includedSections.presets) {
        lines.push(`参数预设：${Array.isArray(data.paramPresets) ? data.paramPresets.length : 0} 个`);
        overwriteLabels.push('参数预设');
        const stats = data && data.mergeStats && data.mergeStats.presets;
        if (stats && normalizeAppImportMode(data && data.importMode) === APP_IMPORT_MODE_MERGE) {
            lines.push(`· 新增 ${stats.added} / 更新 ${stats.updated}`);
        }
    }
    if (includedSections.genTemplates) {
        lines.push(`生图模板：${Array.isArray(data.genTemplates) ? data.genTemplates.length : 0} 个`);
        overwriteLabels.push('生图模板');
        const stats = data && data.mergeStats && data.mergeStats.genTemplates;
        if (stats && normalizeAppImportMode(data && data.importMode) === APP_IMPORT_MODE_MERGE) {
            lines.push(`· 新增 ${stats.added} / 更新 ${stats.updated}`);
        }
    }
    if (includedSections.sessions) {
        lines.push(`会话：${Array.isArray(data.sessions) ? data.sessions.length : 0} 个`);
        overwriteLabels.push('会话数据');
        const stats = data && data.mergeStats && data.mergeStats.sessions;
        if (stats && normalizeAppImportMode(data && data.importMode) === APP_IMPORT_MODE_MERGE) {
            lines.push(`· 新增 ${stats.added}`);
        }
    }
    if (includedSections.favorites) {
        lines.push(`收藏：${Array.isArray(data.favorites) ? data.favorites.length : 0} 个`);
        overwriteLabels.push('收藏数据');
        const stats = data && data.mergeStats && data.mergeStats.favorites;
        if (stats && normalizeAppImportMode(data && data.importMode) === APP_IMPORT_MODE_MERGE) {
            lines.push(`· 新增 ${stats.added} / 跳过重复 ${stats.skipped}`);
        }
    }
    if (data && typeof data.exportedAt === 'string' && data.exportedAt) {
        lines.push(`导出时间：${data.exportedAt}`);
    }

    return {
        scope: normalizeAppDataScope(data && data.exportScope),
        scopeLabel: getAppDataScopeLabel(data && data.exportScope),
        lines,
        overwriteLabels
    };
}

function summarizeAppImportSelectionChanges(data) {
    const currentState = data && data.currentState ? data.currentState : {};
    const nextState = data && data.nextState ? data.nextState : {};
    const includedSections = data && data.includedSections ? data.includedSections : {};
    const lines = [];

    if (includedSections.providers) {
        const before = getProviderSelectionLabel(currentState.providers, currentState.activeProviderId, currentState.activeModel);
        const after = getProviderSelectionLabel(nextState.providers, nextState.activeProviderId, nextState.activeModel);
        if (before !== after) {
            lines.push(`当前模型：${before} -> ${after}`);
        }
    }
    if (includedSections.presets) {
        const before = getNamedSelectionLabel(currentState.paramPresets, currentState.activePresetId, '预设');
        const after = getNamedSelectionLabel(nextState.paramPresets, nextState.activePresetId, '预设');
        if (before !== after) {
            lines.push(`当前预设：${before} -> ${after}`);
        }
    }
    if (includedSections.genTemplates) {
        const before = getNamedSelectionLabel(currentState.genTemplates, currentState.activeGenTemplateId, '模板');
        const after = getNamedSelectionLabel(nextState.genTemplates, nextState.activeGenTemplateId, '模板');
        if (before !== after) {
            lines.push(`当前模板：${before} -> ${after}`);
        }
    }
    if (includedSections.sessions) {
        const beforeChat = getNamedSelectionLabel(currentState.sessions, currentState.currentChatSessionId, '会话', 'title');
        const afterChat = getNamedSelectionLabel(nextState.sessions, nextState.currentChatSessionId, '会话', 'title');
        if (beforeChat !== afterChat) {
            lines.push(`当前对话会话：${beforeChat} -> ${afterChat}`);
        }
        const beforeGen = getNamedSelectionLabel(currentState.sessions, currentState.currentGenSessionId, '生图会话', 'title');
        const afterGen = getNamedSelectionLabel(nextState.sessions, nextState.currentGenSessionId, '生图会话', 'title');
        if (beforeGen !== afterGen) {
            lines.push(`当前生图会话：${beforeGen} -> ${afterGen}`);
        }
    }

    return lines;
}

function getAppImportEffectMessage(data) {
    const summary = summarizeAppImportData(data);
    const mergeMode = normalizeAppImportMode(data && data.importMode) === APP_IMPORT_MODE_MERGE;
    return summary.overwriteLabels.length > 0
        ? `${mergeMode ? '这会把导入数据合并到当前的' : '这会覆盖当前的'}${summary.overwriteLabels.join('、')}。`
        : (mergeMode ? '这会把导入数据合并到当前已有数据。' : '这会覆盖当前已有数据。');
}

function buildAppImportConfirmationMessage(data) {
    const summary = summarizeAppImportData(data);
    return [
        '将导入以下数据：',
        ...summary.lines,
        '',
        getAppImportEffectMessage(data),
        '是否继续？'
    ].join('\n');
}

function buildImportPreviewViewModel(data) {
    const summary = summarizeAppImportData(data);
    return {
        modeLine: `${summary.scopeLabel} · ${getAppImportModeLabel(data && data.importMode)}`,
        summaryLines: summary.lines,
        effectMessage: getAppImportEffectMessage(data),
        selectionChanges: summarizeAppImportSelectionChanges(data)
    };
}

function buildDataTransferHint(scope, importMode) {
    const normalizedScope = normalizeAppDataScope(scope);
    const normalizedMode = normalizeAppImportMode(importMode);
    const scopeLabel = getAppDataScopeLabel(normalizedScope);
    const modeLabel = getAppImportModeLabel(normalizedMode);

    let scopeDetail = '导出或导入全部配置、会话和收藏。';
    if (normalizedScope === APP_DATA_SCOPE_CONFIG) {
        scopeDetail = '只处理运营商、参数预设和生图模板，不影响会话与收藏。';
    } else if (normalizedScope === APP_DATA_SCOPE_SESSIONS) {
        scopeDetail = '只处理会话数据，适合迁移聊天记录。';
    } else if (normalizedScope === APP_DATA_SCOPE_FAVORITES) {
        scopeDetail = '只处理收藏图片与提示词，不影响其它设置。';
    }

    const modeDetail = normalizedMode === APP_IMPORT_MODE_MERGE
        ? '导入时尽量保留当前数据，并把新数据合并进来。'
        : '导入时使用文件中的数据覆盖对应范围内的当前内容。';

    return {
        title: `${scopeLabel} · ${modeLabel}`,
        lines: [
            scopeDetail,
            modeDetail,
            '默认导出不包含 API Key；如需一起迁移，请使用“导出含密钥”。',
            '导入成功后可直接用顶部按钮或提示中的“撤销”回退一次。'
        ]
    };
}

function renderImportPreviewElements(elements, viewModel) {
    if (!elements || !viewModel) return;
    const { modeEl, listEl, effectEl, changesEl } = elements;

    if (modeEl) {
        modeEl.textContent = viewModel.modeLine;
    }
    if (listEl) {
        listEl.innerHTML = viewModel.summaryLines.map((line) => `<div>${escapeHtmlString(line)}</div>`).join('');
    }
    if (effectEl) {
        effectEl.textContent = viewModel.effectMessage;
    }
    if (changesEl) {
        if (!Array.isArray(viewModel.selectionChanges) || viewModel.selectionChanges.length === 0) {
            changesEl.style.display = 'none';
            changesEl.innerHTML = '';
        } else {
            changesEl.style.display = 'flex';
            changesEl.innerHTML = [
                '<div style="font-size:12px;color:var(--text-muted);font-weight:600;">导入后将切换</div>',
                ...viewModel.selectionChanges.map((line) => `<div>${escapeHtmlString(line)}</div>`)
            ].join('');
        }
    }
}

function extractTextFromUnknownContent(value) {
    if (typeof value === 'string') return value;
    if (value == null) return '';
    if (Array.isArray(value)) {
        return value.map((item) => extractTextFromUnknownContent(item)).filter(Boolean).join('');
    }
    if (typeof value !== 'object') return String(value);
    if (typeof value.text === 'string') return value.text;
    if (typeof value.output_text === 'string') return value.output_text;
    if (value.text && typeof value.text.value === 'string') return value.text.value;
    if (value.message) return extractTextFromUnknownContent(value.message.content || value.message);
    if (value.content) return extractTextFromUnknownContent(value.content);
    if (value.delta) return extractTextFromUnknownContent(value.delta.content || value.delta.text || value.delta);
    return '';
}

function extractApiErrorMessage(rawText, status, fallbackPrefix = 'HTTP') {
    const fallback = `${fallbackPrefix} ${status}`;
    if (!rawText) return fallback;
    try {
        const parsed = JSON.parse(rawText);
        const candidates = [
            parsed?.error?.message,
            parsed?.error?.detail,
            parsed?.message,
            parsed?.detail,
            parsed?.msg
        ];
        const found = candidates.find((item) => typeof item === 'string' && item.trim());
        if (found) return found.trim();
    } catch (e) {}
    const plain = rawText.trim();
    return plain ? plain.slice(0, 200) : fallback;
}

function extractChatReply(data) {
    if (!data || typeof data !== 'object') return '';
    if (typeof data.output_text === 'string' && data.output_text.trim()) return data.output_text;
    if (typeof data.response?.output_text === 'string' && data.response.output_text.trim()) return data.response.output_text;
    const choices = Array.isArray(data.choices) ? data.choices : [];
    const firstChoice = choices[0];
    if (firstChoice) {
        const fromChoice = extractTextFromUnknownContent(
            firstChoice.message?.content ?? firstChoice.delta?.content ?? firstChoice.text ?? firstChoice.message ?? firstChoice.delta
        );
        if (fromChoice) return fromChoice;
    }
    const output = Array.isArray(data.output) ? data.output : [];
    for (const item of output) {
        const fromOutput = extractTextFromUnknownContent(item);
        if (fromOutput) return fromOutput;
    }
    return extractTextFromUnknownContent(data.message?.content || data.content);
}

function extractStreamDeltaText(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
    if (choice) {
        const delta = extractTextFromUnknownContent(choice.delta?.content ?? choice.delta?.text ?? choice.text ?? choice.delta);
        if (delta) return delta;
    }
    if (payload.type === 'response.output_text.delta' && typeof payload.delta === 'string') return payload.delta;
    return extractTextFromUnknownContent(payload.delta?.content ?? payload.delta?.text ?? payload.output_text ?? payload.content);
}

function extractGeneratedImageEntries(data) {
    const candidates = [
        data?.data,
        data?.images,
        data?.output,
        Array.isArray(data) ? data : null
    ];
    const list = candidates.find((item) => Array.isArray(item)) || [];
    return list.map((item) => {
        if (!item) return null;
        if (typeof item === 'string') return { url: item };
        const url = item.url || item.image_url || item.src;
        const b64 = item.b64_json || item.b64 || item.base64 || item.image_base64;
        if (url) return { url };
        if (b64) return { b64, type: item.type || item.mime_type || 'image/png' };
        return null;
    }).filter(Boolean);
}

function extractModelEntries(data) {
    const candidates = [
        data?.data,
        data?.models,
        data?.results,
        data?.list,
        Array.isArray(data) ? data : null
    ];
    const list = candidates.find((item) => Array.isArray(item)) || [];
    return list.map((item) => {
        if (typeof item === 'string') return item;
        if (!item || typeof item !== 'object') return null;
        const id = item.id || item.name || item.model;
        if (!id) return null;
        return {
            id,
            type: item.type || item.model_type || item.modality || item.mode || ''
        };
    }).filter(Boolean);
}

function isSafeRenderedUrl(value, allowImageData = false) {
    if (!value) return false;
    const normalized = value.trim();
    if (!normalized) return false;
    if (allowImageData && /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon);/i.test(normalized)) return true;
    if (/^blob:/i.test(normalized)) return true;
    if (/^(https?:|mailto:|tel:)/i.test(normalized)) return true;
    if (/^(\/|\.\/|\.\.\/|#|\?)/.test(normalized)) return true;
    return false;
}

function getSafeImageSrc(value) {
    return isSafeRenderedUrl(value, true) ? value : '';
}

function extractGenPromptFromHtml(html) {
    if (!html) return '';
    const template = document.createElement('template');
    template.innerHTML = html;
    const strong = template.content.querySelector('strong');
    return strong ? (strong.textContent || '').trim() : '';
}

function sanitizeMessageHtml(html) {
    const template = document.createElement('template');
    template.innerHTML = html || '';

    const blockedTags = new Set([
        'script', 'iframe', 'object', 'embed', 'link', 'meta', 'base',
        'form', 'input', 'button', 'textarea', 'select', 'option'
    ]);

    const walk = (node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tagName = node.tagName.toLowerCase();
        if (blockedTags.has(tagName)) {
            node.remove();
            return;
        }

        Array.from(node.attributes).forEach((attr) => {
            const name = attr.name.toLowerCase();
            const value = attr.value || '';
            if (name.startsWith('on') || name === 'srcdoc') {
                node.removeAttribute(attr.name);
                return;
            }
            if (name === 'href') {
                if (!isSafeRenderedUrl(value, false)) {
                    node.removeAttribute(attr.name);
                }
                return;
            }
            if (name === 'src' || name === 'data-gen-src' || name === 'xlink:href') {
                if (!isSafeRenderedUrl(value, true)) {
                    node.removeAttribute(attr.name);
                }
                return;
            }
            if (name === 'target' && value === '_blank') {
                node.setAttribute('rel', 'noopener noreferrer');
            }
        });

        Array.from(node.children).forEach(walk);
    };

    Array.from(template.content.children).forEach(walk);
    return template.innerHTML;
}

function renderLogoHtml(logo, sizeSmall = false) {
    if (!logo) return sizeSmall ? '' : '<span class="model-logo-fallback">AI</span>';
    const s = sizeSmall ? ' style="width:14px;height:14px;border-radius:3px;"' : '';
    return `<img class="model-logo" src="${logo}" alt="" onerror="this.style.display='none'"${s}>`;
}
