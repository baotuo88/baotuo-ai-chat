const appState = {
    providers: {
        list: [],
        activeProviderId: null,
        activeModel: ''
    },
    favorites: {
        items: []
    },
    mode: {
        imageGenMode: false,
        favMode: false
    },
    genTemplates: {
        items: [],
        activeId: null
    },
    sessions: {
        list: [],
        currentChatSessionId: null,
        currentGenSessionId: null
    },
    presets: {
        items: [],
        activeId: null
    }
};

function bindStateGlobal(name, target, key) {
    Object.defineProperty(globalThis, name, {
        configurable: true,
        enumerable: true,
        get() {
            return target[key];
        },
        set(value) {
            target[key] = value;
        }
    });
}

bindStateGlobal('providers', appState.providers, 'list');
bindStateGlobal('activeProviderId', appState.providers, 'activeProviderId');
bindStateGlobal('activeModel', appState.providers, 'activeModel');

bindStateGlobal('favorites', appState.favorites, 'items');

bindStateGlobal('imageGenMode', appState.mode, 'imageGenMode');
bindStateGlobal('favMode', appState.mode, 'favMode');

bindStateGlobal('genTemplates', appState.genTemplates, 'items');
bindStateGlobal('activeGenTemplateId', appState.genTemplates, 'activeId');

bindStateGlobal('sessions', appState.sessions, 'list');
bindStateGlobal('currentChatSessionId', appState.sessions, 'currentChatSessionId');
bindStateGlobal('currentGenSessionId', appState.sessions, 'currentGenSessionId');

bindStateGlobal('paramPresets', appState.presets, 'items');
bindStateGlobal('activePresetId', appState.presets, 'activeId');

function setProvidersState(list, activeProviderIdValue, activeModelValue) {
    appState.providers.list = list;
    appState.providers.activeProviderId = activeProviderIdValue;
    appState.providers.activeModel = activeModelValue;
}

function setProviderList(list) {
    appState.providers.list = list;
}

function setActiveProviderSelection(providerId, modelId) {
    appState.providers.activeProviderId = providerId;
    appState.providers.activeModel = modelId;
}

function patchActiveProviderSelection(patch = {}) {
    if (Object.prototype.hasOwnProperty.call(patch, 'activeProviderId')) {
        appState.providers.activeProviderId = patch.activeProviderId;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'activeModel')) {
        appState.providers.activeModel = patch.activeModel;
    }
}

function setModeState(imageGenModeValue, favModeValue) {
    appState.mode.imageGenMode = imageGenModeValue;
    appState.mode.favMode = favModeValue;
}

function patchModeState(patch = {}) {
    if (Object.prototype.hasOwnProperty.call(patch, 'imageGenMode')) {
        appState.mode.imageGenMode = patch.imageGenMode;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'favMode')) {
        appState.mode.favMode = patch.favMode;
    }
}

function findProviderIndexById(id) {
    return appState.providers.list.findIndex((provider) => provider.id === id);
}

function getProviderById(id) {
    return appState.providers.list.find((provider) => provider.id === id) || null;
}

function updateProviderById(id, updater) {
    const index = findProviderIndexById(id);
    if (index === -1) return null;
    const current = appState.providers.list[index];
    const next = updater(current);
    if (!next) return current;
    const nextList = [...appState.providers.list];
    nextList[index] = next;
    appState.providers.list = nextList;
    return next;
}

function patchProviderById(id, patch) {
    return updateProviderById(id, (provider) => ({
        ...provider,
        ...patch
    }));
}

function setGenTemplatesState(items, activeId) {
    appState.genTemplates.items = items;
    appState.genTemplates.activeId = activeId;
}

function setGenTemplateItems(items) {
    appState.genTemplates.items = items;
}

function setActiveGenTemplateIdValue(id) {
    appState.genTemplates.activeId = id;
}

function appendGenTemplateItem(template) {
    appState.genTemplates.items = [...appState.genTemplates.items, template];
}

function removeGenTemplateById(id) {
    appState.genTemplates.items = appState.genTemplates.items.filter((template) => template.id !== id);
}

function findGenTemplateIndexById(id) {
    return appState.genTemplates.items.findIndex((template) => template.id === id);
}

function getGenTemplateById(id) {
    return appState.genTemplates.items.find((template) => template.id === id) || null;
}

function updateGenTemplateById(id, updater) {
    const index = findGenTemplateIndexById(id);
    if (index === -1) return null;
    const current = appState.genTemplates.items[index];
    const next = updater(current);
    if (!next) return current;
    const nextList = [...appState.genTemplates.items];
    nextList[index] = next;
    appState.genTemplates.items = nextList;
    return next;
}

function patchGenTemplateById(id, patch) {
    return updateGenTemplateById(id, (template) => ({
        ...template,
        ...patch
    }));
}

function appendProvider(provider) {
    appState.providers.list = [...appState.providers.list, provider];
}

function removeProviderById(id) {
    appState.providers.list = appState.providers.list.filter((provider) => provider.id !== id);
}

function setFavoritesList(list) {
    appState.favorites.items = list;
}

function appendFavoriteItem(favorite) {
    appState.favorites.items = [...appState.favorites.items, favorite];
}

function removeFavoriteById(id) {
    appState.favorites.items = appState.favorites.items.filter((favorite) => favorite.id !== id);
}

function findFavoriteIndexById(id) {
    return appState.favorites.items.findIndex((favorite) => favorite.id === id);
}

function getFavoriteById(id) {
    return appState.favorites.items.find((favorite) => favorite.id === id) || null;
}

function updateFavoriteById(id, updater) {
    const index = findFavoriteIndexById(id);
    if (index === -1) return null;
    const current = appState.favorites.items[index];
    const next = updater(current);
    if (!next) return current;
    const nextList = [...appState.favorites.items];
    nextList[index] = next;
    appState.favorites.items = nextList;
    return next;
}

function patchFavoriteById(id, patch) {
    return updateFavoriteById(id, (favorite) => ({
        ...favorite,
        ...patch
    }));
}

function setSessionsState(list, currentChatId, currentGenId) {
    appState.sessions.list = list;
    appState.sessions.currentChatSessionId = currentChatId;
    appState.sessions.currentGenSessionId = currentGenId;
}

function setSessionList(list) {
    appState.sessions.list = list;
}

function prependSession(session) {
    appState.sessions.list = [session, ...appState.sessions.list];
}

function removeSessionById(id) {
    appState.sessions.list = appState.sessions.list.filter((session) => session.id !== id);
}

function setCurrentSessionIdByType(type, id) {
    if (type === 'gen') {
        appState.sessions.currentGenSessionId = id;
    } else {
        appState.sessions.currentChatSessionId = id;
    }
}

function findSessionIndexById(id) {
    return appState.sessions.list.findIndex((session) => session.id === id);
}

function getSessionById(id) {
    return appState.sessions.list.find((session) => session.id === id) || null;
}

function updateSessionById(id, updater) {
    const index = findSessionIndexById(id);
    if (index === -1) return null;
    const current = appState.sessions.list[index];
    const next = updater(current);
    if (!next) return current;
    const nextList = [...appState.sessions.list];
    nextList[index] = next;
    appState.sessions.list = nextList;
    return next;
}

function patchSessionById(id, patch) {
    return updateSessionById(id, (session) => ({
        ...session,
        ...patch
    }));
}

function replaceSessionMessages(sessionId, messages) {
    return updateSessionById(sessionId, (session) => ({
        ...session,
        messages
    }));
}

function appendSessionMessage(sessionId, message) {
    return updateSessionById(sessionId, (session) => ({
        ...session,
        messages: [...session.messages, message]
    }));
}

function patchLastSessionMessage(sessionId, patch) {
    return updateSessionById(sessionId, (session) => {
        if (session.messages.length === 0) return session;
        const messages = [...session.messages];
        messages[messages.length - 1] = {
            ...messages[messages.length - 1],
            ...patch
        };
        return {
            ...session,
            messages
        };
    });
}

function mapSessionMessages(sessionId, mapper) {
    return updateSessionById(sessionId, (session) => ({
        ...session,
        messages: session.messages.map(mapper)
    }));
}

function updateSessionMessageAt(sessionId, index, updater) {
    return updateSessionById(sessionId, (session) => {
        if (index < 0 || index >= session.messages.length) return session;
        const messages = [...session.messages];
        messages[index] = updater(messages[index]);
        return {
            ...session,
            messages
        };
    });
}

function removeSessionMessageRange(sessionId, start, count) {
    return updateSessionById(sessionId, (session) => {
        const messages = [...session.messages];
        messages.splice(start, count);
        return {
            ...session,
            messages
        };
    });
}

function truncateSessionMessages(sessionId, endExclusive) {
    return updateSessionById(sessionId, (session) => ({
        ...session,
        messages: session.messages.slice(0, endExclusive)
    }));
}

function setPresetsState(items, activeId) {
    appState.presets.items = items;
    appState.presets.activeId = activeId;
}

function setPresetItems(items) {
    appState.presets.items = items;
}

function setActivePresetIdValue(id) {
    appState.presets.activeId = id;
}

function appendPresetItem(preset) {
    appState.presets.items = [...appState.presets.items, preset];
}

function removePresetById(id) {
    appState.presets.items = appState.presets.items.filter((preset) => preset.id !== id);
}

function findPresetIndexById(id) {
    return appState.presets.items.findIndex((preset) => preset.id === id);
}

function getPresetById(id) {
    return appState.presets.items.find((preset) => preset.id === id) || null;
}

function updatePresetById(id, updater) {
    const index = findPresetIndexById(id);
    if (index === -1) return null;
    const current = appState.presets.items[index];
    const next = updater(current);
    if (!next) return current;
    const nextList = [...appState.presets.items];
    nextList[index] = next;
    appState.presets.items = nextList;
    return next;
}

function patchPresetById(id, patch) {
    return updatePresetById(id, (preset) => ({
        ...preset,
        ...patch
    }));
}

function normalizeAssistantVersionedMessage(message) {
    const next = { ...message };
    if (!Array.isArray(next.versions) || next.versions.length === 0) {
        delete next.versions;
    }
    if (!next.displayVersionIdx) {
        delete next.displayVersionIdx;
    }
    return next;
}

function restoreAssistantSnapshot(message, snapshot) {
    return {
        ...message,
        ...snapshot
    };
}

function deleteAssistantMessageVersion(sessionId, index) {
    return updateSessionMessageAt(sessionId, index, (message) => {
        if (!message || !Array.isArray(message.versions) || message.versions.length === 0) return message;
        const currentDisplayIdx = message.displayVersionIdx || 0;

        if (currentDisplayIdx === 0) {
            const versions = message.versions.slice();
            const last = versions.pop();
            return normalizeAssistantVersionedMessage(restoreAssistantSnapshot({
                ...message,
                versions,
                displayVersionIdx: 0
            }, last));
        }

        const versions = message.versions.slice();
        versions.splice(currentDisplayIdx - 1, 1);
        return normalizeAssistantVersionedMessage({
            ...message,
            versions,
            displayVersionIdx: Math.min(currentDisplayIdx, versions.length)
        });
    });
}

function shiftAssistantMessageVersion(sessionId, index, direction) {
    return updateSessionMessageAt(sessionId, index, (message) => {
        if (!message || !Array.isArray(message.versions) || message.versions.length === 0) return message;
        const maxIdx = message.versions.length;
        const currentDisplayIdx = message.displayVersionIdx || 0;
        const nextDisplayIdx = Math.max(0, Math.min(maxIdx, currentDisplayIdx + direction));
        return normalizeAssistantVersionedMessage({
            ...message,
            displayVersionIdx: nextDisplayIdx
        });
    });
}
