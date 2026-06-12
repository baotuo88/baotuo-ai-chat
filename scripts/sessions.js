let renamingSessionId = null;
let sessionFilterTag = null;
let lastSessionDeletionRollback = null;
let sessionSearchQuery = null;
let sessionSelectionMode = false;
let selectedSessionIds = new Set();
let sessionBatchTagInput = '';

function parseSessionTagsInput(raw) {
    return parseSessionTagInput(raw);
}

function createSessionViewStateSnapshot() {
    return {
        sessions: deepClone(Array.isArray(sessions) ? sessions : []),
        currentChatSessionId,
        currentGenSessionId,
        sessionFilterTag,
        sessionSearchQuery,
        sessionSelectionMode,
        selectedSessionIds: Array.from(selectedSessionIds),
        sessionBatchTagInput,
        imageGenMode,
        activePresetId
    };
}

function rememberLastSessionDeletionRollback() {
    lastSessionDeletionRollback = createSessionViewStateSnapshot();
}

function restoreSessionViewStateSnapshot(snapshot) {
    setSessionsState(
        Array.isArray(snapshot?.sessions) ? deepClone(snapshot.sessions) : [],
        snapshot?.currentChatSessionId ?? null,
        snapshot?.currentGenSessionId ?? null
    );
    sessionFilterTag = typeof snapshot?.sessionFilterTag === 'string' && snapshot.sessionFilterTag ? snapshot.sessionFilterTag : null;
    sessionSearchQuery = normalizeSessionSearchQuery(snapshot?.sessionSearchQuery) || null;
    sessionSelectionMode = snapshot?.sessionSelectionMode === true;
    sessionBatchTagInput = String(snapshot?.sessionBatchTagInput || '');
    if (snapshot?.activePresetId != null) {
        setActivePresetIdValue(snapshot.activePresetId);
    }
    normalizeSessionState();
    syncSessionSelectionState(snapshot?.selectedSessionIds || []);
}

function undoLastSessionDeletion() {
    if (!lastSessionDeletionRollback) return;
    const snapshot = lastSessionDeletionRollback;
    lastSessionDeletionRollback = null;
    restoreSessionViewStateSnapshot(snapshot);
    saveSessionsToStorage();
    renderSidebar();
    if (favMode) {
        renderFavorites();
    } else {
        switchChat(snapshot.imageGenMode ? currentGenSessionId : currentChatSessionId);
    }
    showToast('已撤销上一次会话删除');
}

function openRenameModal(id, currentTitle, event) {
    event.stopPropagation();
    renamingSessionId = id;
    document.getElementById('renameInput').value = currentTitle;
    const session = sessions.find(s => s.id === id);
    document.getElementById('renameTagsInput').value = session && Array.isArray(session.tags) ? session.tags.join(', ') : '';
    document.getElementById('renameModal').style.display = 'flex';
    setTimeout(() => document.getElementById('renameInput').focus(), 50);
}

function closeRenameModal() {
    document.getElementById('renameModal').style.display = 'none';
    renamingSessionId = null;
}

function saveRename() {
    const newTitle = document.getElementById('renameInput').value.trim();
    const newTags = parseSessionTagsInput(document.getElementById('renameTagsInput').value);
    if (newTitle && renamingSessionId !== null) {
        const session = patchSessionById(renamingSessionId, {
            title: newTitle,
            tags: newTags
        });
        if (session) {
            renderSidebar();
            saveSessionsToStorage();
            showToast('会话已更新');
        }
    }
    closeRenameModal();
}

function filterSessionsByTag(tag) {
    sessionFilterTag = sessionFilterTag === tag ? null : tag;
    renderSidebar();
}

function setSessionSearchQuery(query) {
    sessionSearchQuery = normalizeSessionSearchQuery(query) || null;
}

function setSessionBatchTagInput(value) {
    sessionBatchTagInput = String(value || '');
}

function syncSessionSelectionState(seedIds) {
    const sourceIds = Array.isArray(seedIds) ? seedIds : Array.from(selectedSessionIds);
    selectedSessionIds = new Set(pruneFavoriteSelectionIds(sourceIds, getCurrentModeSessions()));
    if (getCurrentModeSessions().length === 0) {
        sessionSelectionMode = false;
        selectedSessionIds = new Set();
    }
}

function setSessionSelectionMode(enabled) {
    sessionSelectionMode = enabled === true;
    if (!sessionSelectionMode) {
        selectedSessionIds = new Set();
    } else {
        syncSessionSelectionState();
    }
}

function getFilteredSidebarSessionIds(list = getFilteredSidebarSessions()) {
    return list
        .map((session) => Number(session && session.id))
        .filter((id) => Number.isFinite(id));
}

function getSessionSelectionSummary(filteredSessions = getFilteredSidebarSessions()) {
    return buildFavoriteSelectionSummary(getFilteredSidebarSessionIds(filteredSessions), Array.from(selectedSessionIds));
}

function toggleSessionSelection(id) {
    const sessionId = Number(id);
    if (!Number.isFinite(sessionId) || !sessionSelectionMode) return;
    const nextSelected = new Set(selectedSessionIds);
    if (nextSelected.has(sessionId)) {
        nextSelected.delete(sessionId);
    } else {
        nextSelected.add(sessionId);
    }
    selectedSessionIds = new Set(pruneFavoriteSelectionIds(Array.from(nextSelected), getCurrentModeSessions()));
    renderSidebar();
}

function toggleSelectVisibleSessions() {
    const visibleIds = getFilteredSidebarSessionIds();
    if (!visibleIds.length) return;
    const summary = buildFavoriteSelectionSummary(visibleIds, Array.from(selectedSessionIds));
    const nextSelected = new Set(selectedSessionIds);
    if (summary.allVisibleSelected) {
        visibleIds.forEach((id) => nextSelected.delete(id));
    } else {
        visibleIds.forEach((id) => nextSelected.add(id));
    }
    selectedSessionIds = new Set(pruneFavoriteSelectionIds(Array.from(nextSelected), getCurrentModeSessions()));
    renderSidebar();
}

function removeSelectedSessions() {
    syncSessionSelectionState();
    if (selectedSessionIds.size === 0) {
        showToast('请先选择会话');
        return;
    }

    rememberLastSessionDeletionRollback();
    const removedIds = new Set(selectedSessionIds);
    setSessionList(sessions.filter((session) => !removedIds.has(Number(session && session.id))));
    selectedSessionIds = new Set();
    sessionSelectionMode = false;
    normalizeSessionState();
    saveSessionsToStorage();
    if (favMode) {
        renderSidebar();
        renderFavorites();
    } else {
        switchChat(getCurrentId());
    }
    showToast(`已删除 ${removedIds.size} 个会话`, {
        actionLabel: '撤销',
        onAction: () => {
            undoLastSessionDeletion();
        },
        duration: 5000
    });
}

function applyBatchSessionTags(mode) {
    syncSessionSelectionState();
    if (selectedSessionIds.size === 0) {
        showToast('请先选择会话');
        return;
    }

    const tagInput = sessionBatchTagInput;
    const parsedTags = parseSessionTagInput(tagInput);
    if (parsedTags.length === 0) {
        showToast('请输入标签');
        return;
    }

    const result = mode === 'remove'
        ? removeSessionTagsBatch(sessions, Array.from(selectedSessionIds), tagInput)
        : applySessionTagsBatch(sessions, Array.from(selectedSessionIds), tagInput);

    if (result.changedCount === 0) {
        showToast(mode === 'remove' ? '所选会话没有这些标签' : '所选会话已包含这些标签');
        return;
    }

    setSessionList(result.nextList);
    saveSessionsToStorage();
    renderSidebar();
    showToast(
        mode === 'remove'
            ? `已从 ${result.changedCount} 个会话移除标签`
            : `已为 ${result.changedCount} 个会话添加标签`
    );
}

function updateSidebarSessionSearch(input) {
    setSessionSearchQuery(input && typeof input.value === 'string' ? input.value : '');
    renderSidebar();
}

function clearSidebarSessionSearch() {
    setSessionSearchQuery('');
    const input = document.getElementById('sessionSearchInput');
    if (input) {
        input.value = '';
        input.focus();
    }
    renderSidebar();
}

document.addEventListener('keydown', function(e) {
    if (document.getElementById('renameModal').style.display !== 'flex') return;
    if (e.key === 'Escape') {
        e.preventDefault();
        closeRenameModal();
        return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        saveRename();
    }
});

function openSearchModal() {
    document.getElementById('searchModal').style.display = 'flex';
    document.getElementById('searchInput').value = '';
    document.getElementById('searchResults').innerHTML = '<div style="color:var(--text-muted);padding:20px 0;font-size:13px;text-align:center;">输入关键词搜索会话</div>';
    document.getElementById('searchClearBtn').style.display = 'none';
    document.getElementById('searchStats').style.display = 'none';
    setTimeout(() => document.getElementById('searchInput').focus(), 100);
}

function closeSearchModal() {
    document.getElementById('searchModal').style.display = 'none';
}

document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && document.getElementById('searchModal').style.display === 'flex') {
        closeSearchModal();
    }
});

function clearSearch() {
    const input = document.getElementById('searchInput');
    input.value = '';
    input.focus();
    performSearch();
}

function performSearch() {
    const query = document.getElementById('searchInput').value.trim().toLowerCase();
    const resultsDiv = document.getElementById('searchResults');
    const clearBtn = document.getElementById('searchClearBtn');
    const statsDiv = document.getElementById('searchStats');

    clearBtn.style.display = query ? 'block' : 'none';

    if (!query) {
        resultsDiv.innerHTML = '<div style="color:var(--text-muted);padding:20px 0;font-size:13px;text-align:center;">输入关键词搜索会话</div>';
        statsDiv.style.display = 'none';
        return;
    }

    const results = [];
    sessions.forEach(session => {
        const titleMatch = (session.title || '').toLowerCase().includes(query);
        const tagText = Array.isArray(session.tags) ? session.tags.join(' ') : '';
        const tagMatch = tagText.toLowerCase().includes(query);
        if (titleMatch) {
            results.push({ sessionId: session.id, title: session.title, isTitleMatch: true, matchType: 'title' });
        } else if (tagMatch) {
            results.push({
                sessionId: session.id,
                title: session.title,
                isTitleMatch: false,
                matchType: 'tag',
                preview: `标签：${(session.tags || []).join('、')}`
            });
        }
        session.messages.forEach(msg => {
            let text = '';
            if (Array.isArray(msg.content)) {
                text = msg.content.filter(c => c.type === 'text').map(c => c.text).join(' ');
            } else if (typeof msg.content === 'string') {
                text = msg.content;
            }
            const idx = text.toLowerCase().indexOf(query);
            if (idx !== -1) {
                const existing = results.find(r => r.sessionId === session.id && (r.role || r.matchType === 'tag'));
                if (!existing) {
                    const summaryIdx = results.findIndex(r => r.sessionId === session.id && (r.matchType === 'title' || r.matchType === 'tag'));
                    if (summaryIdx !== -1) results.splice(summaryIdx, 1);
                    const start = Math.max(0, idx - 40);
                    const end = Math.min(text.length, idx + query.length + 50);
                    let preview = (start > 0 ? '…' : '') + text.substring(start, end) + (end < text.length ? '…' : '');
                    results.push({ sessionId: session.id, title: session.title, preview, isTitleMatch: false, role: msg.role, matchType: 'message' });
                }
            }
        });
    });

    if (results.length === 0) {
        resultsDiv.innerHTML = '<div style="color:var(--text-muted);padding:20px 0;font-size:13px;text-align:center;">未找到匹配结果</div>';
        statsDiv.style.display = 'none';
        return;
    }

    resultsDiv.innerHTML = results.map(r => {
        const iconHTML = r.matchType === 'title'
            ? '<div class="search-result-icon" style="font-weight:700;">#</div>'
            : (r.matchType === 'tag'
                ? '<div class="search-result-icon"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41L11 3H4v7l9.59 9.59a2 2 0 0 0 2.82 0l4.18-4.18a2 2 0 0 0 0-2.82z"></path><circle cx="7.5" cy="7.5" r="1.5"></circle></svg></div>'
                : (r.role === 'user'
                    ? '<div class="search-result-icon"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/></svg></div>'
                    : '<div class="search-result-icon"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg></div>'));
        const roleTag = r.matchType === 'message'
            ? `<span class="search-result-role">${r.role === 'user' ? '你' : 'AI'}</span>`
            : (r.matchType === 'tag' ? '<span class="search-result-role">标签</span>' : '');
        const previewHTML = r.matchType === 'title' ? ''
            : `<div class="search-result-preview">${highlightText(escapeHtml(r.preview), query)}</div>`;
        return `
            <div class="search-result-item" onclick="navigateToSession('${r.sessionId}')">
                <div class="search-result-header">
                    ${iconHTML}
                    <span class="search-result-title">${highlightText(escapeHtml(r.title), query)}</span>
                    ${roleTag}
                </div>
                ${previewHTML}
            </div>`;
    }).join('');

    statsDiv.style.display = 'flex';
    statsDiv.innerHTML = `
        <span class="stats-count">找到 ${results.length} 条结果</span>
        <span class="stats-close" onclick="closeSearchModal()">Esc 关闭</span>`;
}

function highlightText(text, query) {
    if (!query) return text;
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return text.replace(new RegExp(`(${escaped})`, 'gi'), '<mark>$1</mark>');
}

function navigateToSession(id) {
    closeSearchModal();
    const numId = Number(id);
    const s = sessions.find(s => s.id === numId);
    if (!s) return;
    if (s.type === 'gen' && !imageGenMode) {
        setCurrentSessionIdByType('gen', numId);
        setMode('gen');
    } else if (s.type === 'chat' && imageGenMode) {
        setCurrentSessionIdByType('chat', numId);
        setMode('chat');
    } else {
        switchChat(numId);
    }
}

function getCurrentId() {
    return imageGenMode ? currentGenSessionId : currentChatSessionId;
}

async function saveSessionsToStorage() {
    try {
        await sessionsRepo.save({ sessions, currentChatSessionId, currentGenSessionId });
    } catch(e) {}
}

function normalizeSessionState() {
    setSessionList((Array.isArray(sessions) ? sessions : []).filter(Boolean).map((session, index) => ({
        ...session,
        id: session.id != null ? session.id : (Date.now() + index),
        title: typeof session.title === 'string' && session.title.trim() ? session.title : '新会话',
        messages: Array.isArray(session.messages) ? session.messages : [],
        pinned: Boolean(session.pinned),
        tags: Array.isArray(session.tags) ? session.tags.filter(tag => typeof tag === 'string' && tag.trim()) : [],
        type: session.type === 'gen' ? 'gen' : 'chat'
    })));
    const hasChat = sessions.some(s => s.type === 'chat');
    const hasGen = sessions.some(s => s.type === 'gen');
    if (!hasChat) {
        const id = Date.now();
        prependSession({ id, title: '新会话', messages: [], presetId: activePresetId, pinned: false, type: 'chat' });
        setCurrentSessionIdByType('chat', id);
    }
    if (!hasGen) {
        const id = Date.now() + 1;
        prependSession({ id, title: '新会话', messages: [], presetId: null, pinned: false, type: 'gen' });
        setCurrentSessionIdByType('gen', id);
    }
    if (!sessions.find(s => s.id === currentChatSessionId)) {
        setCurrentSessionIdByType('chat', sessions.find(s => s.type === 'chat')?.id || null);
    }
    if (!sessions.find(s => s.id === currentGenSessionId)) {
        setCurrentSessionIdByType('gen', sessions.find(s => s.type === 'gen')?.id || null);
    }
}

async function loadSessionsFromStorage() {
    try {
        const saved = await sessionsRepo.load();
        if (saved) {
            setSessionsState(
                saved.sessions || [],
                saved.currentChatSessionId || null,
                saved.currentGenSessionId || null
            );
        }
    } catch(e) {}
    normalizeSessionState();
}

function createNewChat() {
    const newId = Date.now();
    const sType = imageGenMode ? 'gen' : 'chat';
    prependSession({ id: newId, title: '新会话', messages: [], presetId: sType === 'chat' ? activePresetId : null, pinned: false, type: sType });
    switchChat(newId);
    saveSessionsToStorage();
    closeSidebarOnMobile();
}

function deleteChat(id, event) {
    event.stopPropagation();
    rememberLastSessionDeletionRollback();
    removeSessionById(id);
    const modeSessions = sessions.filter(s => s.type === (imageGenMode ? 'gen' : 'chat'));
    if (modeSessions.length === 0) createNewChat();
    else if (getCurrentId() === id) switchChat(modeSessions[0].id);
    else renderSidebar();
    saveSessionsToStorage();
    showToast('会话已删除', {
        actionLabel: '撤销',
        onAction: () => {
            undoLastSessionDeletion();
        },
        duration: 5000
    });
}

function togglePin(id, event) {
    event.stopPropagation();
    const session = getSessionById(id);
    if (!session) return;
    patchSessionById(id, { pinned: !session.pinned });
    saveSessionsToStorage();
    renderSidebar();
    showToast(!session.pinned ? '已置顶' : '已取消置顶');
}

function switchChat(id) {
    if (favMode) {
        const s = sessions.find(s => s.id === id);
        if (s) setMode(s.type === 'gen' ? 'gen' : 'chat');
        else setMode('chat');
        return;
    }
    const s = sessions.find(s => s.id === id);
    if (s) {
        setCurrentSessionIdByType(s.type, id);
    }
    saveSessionsToStorage();
    if (s && s.presetId != null && paramPresets.find(p => p.id === s.presetId)) {
        setActivePresetIdValue(s.presetId);
        savePresets();
        renderPresetTags();
    }
    renderSidebar();
    renderChatArea();
    closeSidebarOnMobile();
}

function closeSidebarOnMobile() {
    if (window.innerWidth <= 768) {
        const mobileOverlay = document.getElementById('sidebarMobileOverlay');
        if (!sidebar.classList.contains('hidden')) {
            sidebar.classList.add('hidden');
        }
        if (mobileOverlay) mobileOverlay.classList.remove('show');
    }
}

function getCurrentModeSessions() {
    const modeType = imageGenMode ? 'gen' : 'chat';
    return sessions.filter(s => s.type === modeType);
}

function getFilteredSidebarSessions() {
    const modeSessions = getCurrentModeSessions();
    return filterSessionList(modeSessions, {
        tag: sessionFilterTag,
        query: sessionSearchQuery
    });
}

function renderSessionBatchBar(filteredSessions = getFilteredSidebarSessions()) {
    const bar = document.getElementById('sessionBatchBar');
    if (!bar) return;

    bar.innerHTML = '';
    bar.className = 'session-batch-bar';
    const currentModeSessions = getCurrentModeSessions();
    if (!currentModeSessions.length) return;

    syncSessionSelectionState();
    if (sessionSelectionMode) bar.className += ' is-selection-mode';

    const summary = getSessionSelectionSummary(filteredSessions);
    const meta = document.createElement('div');
    meta.className = 'session-batch-meta';
    meta.textContent = sessionSelectionMode
        ? `已选 ${summary.selectedCount} 个`
        : `${currentModeSessions.length} 个会话`;
    bar.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'session-batch-actions';

    if (!sessionSelectionMode) {
        const enterBtn = document.createElement('button');
        enterBtn.type = 'button';
        enterBtn.className = 'session-batch-btn';
        enterBtn.textContent = '批量选择';
        enterBtn.onclick = function() {
            setSessionSelectionMode(true);
            renderSidebar();
        };
        actions.appendChild(enterBtn);
    } else {
        const tagEditor = document.createElement('div');
        tagEditor.className = 'session-batch-tag-editor';

        const tagInput = document.createElement('input');
        tagInput.type = 'text';
        tagInput.className = 'session-batch-input';
        tagInput.placeholder = '批量标签，空格或逗号分隔';
        tagInput.value = sessionBatchTagInput;
        tagInput.oninput = function() {
            setSessionBatchTagInput(this.value);
        };
        tagInput.onkeydown = function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                applyBatchSessionTags('add');
            }
        };
        tagEditor.appendChild(tagInput);

        const addTagBtn = document.createElement('button');
        addTagBtn.type = 'button';
        addTagBtn.className = 'session-batch-btn';
        addTagBtn.textContent = '添加标签';
        addTagBtn.disabled = !summary.hasSelection;
        addTagBtn.onclick = function() {
            applyBatchSessionTags('add');
        };
        tagEditor.appendChild(addTagBtn);

        const removeTagBtn = document.createElement('button');
        removeTagBtn.type = 'button';
        removeTagBtn.className = 'session-batch-btn ghost';
        removeTagBtn.textContent = '移除标签';
        removeTagBtn.disabled = !summary.hasSelection;
        removeTagBtn.onclick = function() {
            applyBatchSessionTags('remove');
        };
        tagEditor.appendChild(removeTagBtn);

        actions.appendChild(tagEditor);

        const selectBtn = document.createElement('button');
        selectBtn.type = 'button';
        selectBtn.className = 'session-batch-btn';
        selectBtn.textContent = summary.allVisibleSelected ? '取消全选当前' : '全选当前';
        selectBtn.disabled = summary.visibleCount === 0;
        selectBtn.onclick = toggleSelectVisibleSessions;

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'session-batch-btn danger';
        deleteBtn.textContent = '删除所选';
        deleteBtn.disabled = !summary.hasSelection;
        deleteBtn.onclick = removeSelectedSessions;

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'session-batch-btn ghost';
        cancelBtn.textContent = '取消';
        cancelBtn.onclick = function() {
            setSessionSelectionMode(false);
            renderSidebar();
        };

        actions.appendChild(selectBtn);
        actions.appendChild(deleteBtn);
        actions.appendChild(cancelBtn);
    }

    bar.appendChild(actions);
}

function renderSessionTagBar() {
    const bar = document.getElementById('sessionTagBar');
    if (!bar) return;
    bar.innerHTML = '';

    const modeSessions = getCurrentModeSessions();
    const tagCounts = {};
    modeSessions.forEach(session => {
        (session.tags || []).forEach(tag => {
            tagCounts[tag] = (tagCounts[tag] || 0) + 1;
        });
    });

    if (sessionFilterTag && !tagCounts[sessionFilterTag]) {
        sessionFilterTag = null;
    }

    const entries = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) {
        bar.style.display = 'none';
        return;
    }

    bar.style.display = '';
    entries.forEach(([tag, count]) => {
        const chip = document.createElement('span');
        chip.className = 'sidebar-tag-chip' + (sessionFilterTag === tag ? ' active' : '');
        chip.textContent = `${tag}（${count}）`;
        chip.onclick = () => filterSessionsByTag(tag);
        bar.appendChild(chip);
    });

    if (sessionFilterTag) {
        const clear = document.createElement('span');
        clear.className = 'sidebar-tag-chip';
        clear.textContent = '✕ 全部';
        clear.onclick = () => filterSessionsByTag(sessionFilterTag);
        bar.appendChild(clear);
    }
}

function renderSidebar() {
    const list = document.getElementById('chatList');
    const searchInput = document.getElementById('sessionSearchInput');
    const clearBtn = document.getElementById('sessionSearchClearBtn');
    syncSessionSelectionState();
    if (searchInput && searchInput.value !== (sessionSearchQuery || '')) {
        searchInput.value = sessionSearchQuery || '';
    }
    if (clearBtn) clearBtn.style.display = sessionSearchQuery ? 'block' : 'none';
    list.innerHTML = '';
    const modeSessions = getFilteredSidebarSessions();
    renderSessionBatchBar(modeSessions);
    renderSessionTagBar();
    const sortedSessions = [...modeSessions].sort((a, b) => {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        return 0;
    });
    if (sortedSessions.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'chat-list-empty';
        empty.textContent = sessionFilterTag || sessionSearchQuery ? '没有符合当前筛选条件的会话' : '暂无会话';
        list.appendChild(empty);
        return;
    }
    sortedSessions.forEach(session => {
        const item = document.createElement('div');
        const isSelected = selectedSessionIds.has(Number(session.id));
        item.className = `chat-history-item ${session.id === getCurrentId() ? 'active' : ''}${sessionSelectionMode ? ' selection-mode' : ''}${isSelected ? ' selected' : ''}`;
        item.onclick = () => {
            if (sessionSelectionMode) {
                toggleSessionSelection(session.id);
                return;
            }
            switchChat(session.id);
        };

        const main = document.createElement('div');
        main.className = 'chat-history-main';

        if (sessionSelectionMode) {
            const badge = document.createElement('span');
            badge.className = 'chat-select-badge';
            badge.textContent = isSelected ? '已选' : '选择';
            main.appendChild(badge);
        }

        const title = document.createElement('span');
        title.className = 'chat-title';
        title.textContent = session.title;

        main.appendChild(title);

        if (session.tags && session.tags.length > 0) {
            const tagsPreview = document.createElement('div');
            tagsPreview.className = 'chat-tags-preview';
            session.tags.slice(0, 3).forEach(tag => {
                const badge = document.createElement('span');
                badge.className = 'chat-tag-badge';
                badge.textContent = tag;
                badge.onclick = (e) => {
                    e.stopPropagation();
                    filterSessionsByTag(tag);
                };
                tagsPreview.appendChild(badge);
            });
            if (session.tags.length > 3) {
                const more = document.createElement('span');
                more.className = 'chat-tag-badge';
                more.textContent = `+${session.tags.length - 3}`;
                tagsPreview.appendChild(more);
            }
            main.appendChild(tagsPreview);
        }

        item.appendChild(main);
        if (!sessionSelectionMode) {
            const actionsDiv = document.createElement('div');
            actionsDiv.className = 'chat-history-icons';

            const pinIcon = document.createElement('div');
            const isPinned = session.pinned;
            pinIcon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" style="color:${isPinned ? '#d4a017' : 'inherit'}"><path d="M16 3v5c0 .8.3 1.6.9 2.2l1.1 1.1V13H6v-1.7l1.1-1.1c.6-.6.9-1.3.9-2.2V3h8z"></path><line x1="12" y1="13" x2="12" y2="21"></line><line x1="8" y1="21" x2="16" y2="21"></line></svg>`;
            pinIcon.style.cursor = 'pointer';
            pinIcon.title = isPinned ? '取消置顶' : '置顶';
            pinIcon.onclick = (e) => togglePin(session.id, e);

            const editIcon = document.createElement('div');
            editIcon.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>';
            editIcon.onclick = (e) => openRenameModal(session.id, session.title, e);

            const delIcon = document.createElement('div');
            delIcon.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>';
            delIcon.onclick = (e) => deleteChat(session.id, e);

            actionsDiv.appendChild(pinIcon);
            actionsDiv.appendChild(editIcon);
            actionsDiv.appendChild(delIcon);
            item.appendChild(actionsDiv);
        }
        list.appendChild(item);
    });
}
