let favFilterTag = null;
let favTagInputCardId = null;
let favSelectionMode = false;
let selectedFavoriteIds = new Set();
let favSearchKeyword = '';
let favSortMode = 'newest';
let favBatchTagInput = '';
let lastFavoriteRemovalRollback = null;

function getFavoriteCardImagePlaceholder() {
    return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="150"><rect fill="#ddd" width="200" height="150"/><text x="50%" y="50%" text-anchor="middle" dy=".3em" fill="#999" font-size="12">图片失效</text></svg>');
}

function createFavoriteViewStateSnapshot() {
    return {
        favorites: deepClone(Array.isArray(favorites) ? favorites : []),
        selectedFavoriteIds: Array.from(selectedFavoriteIds),
        favSelectionMode,
        favFilterTag,
        favSearchKeyword,
        favSortMode,
        favBatchTagInput
    };
}

function rememberLastFavoriteRemovalRollback() {
    lastFavoriteRemovalRollback = createFavoriteViewStateSnapshot();
}

function restoreFavoriteViewStateSnapshot(snapshot) {
    const nextFavorites = Array.isArray(snapshot?.favorites) ? deepClone(snapshot.favorites) : [];
    setFavoritesList(nextFavorites);
    favSelectionMode = snapshot?.favSelectionMode === true;
    favFilterTag = typeof snapshot?.favFilterTag === 'string' && snapshot.favFilterTag ? snapshot.favFilterTag : null;
    favSearchKeyword = String(snapshot?.favSearchKeyword || '');
    favSortMode = normalizeFavoriteSortMode(snapshot?.favSortMode);
    favBatchTagInput = String(snapshot?.favBatchTagInput || '');
    selectedFavoriteIds = new Set(pruneFavoriteSelectionIds(snapshot?.selectedFavoriteIds || [], nextFavorites));
    syncFavoriteSelectionState();
}

function syncFavoriteSelectionState() {
    selectedFavoriteIds = new Set(pruneFavoriteSelectionIds(Array.from(selectedFavoriteIds), favorites));
    if (!favorites.length) {
        favSelectionMode = false;
        selectedFavoriteIds = new Set();
    }
}

function setFavoriteSelectionMode(enabled) {
    favSelectionMode = enabled === true;
    closeFavTagInput();
    if (!favSelectionMode) {
        selectedFavoriteIds = new Set();
    }
}

function setFavoriteSearchKeyword(value) {
    favSearchKeyword = String(value || '');
}

function setFavoriteSortMode(value) {
    favSortMode = normalizeFavoriteSortMode(value);
}

function setFavoriteBatchTagInput(value) {
    favBatchTagInput = String(value || '');
}

function getFilteredFavoriteIds(list = getFilteredFavorites()) {
    return list
        .map((favorite) => Number(favorite && favorite.id))
        .filter((id) => Number.isFinite(id));
}

function getFavoriteSelectionSummary(filteredFavorites = getFilteredFavorites()) {
    return buildFavoriteSelectionSummary(getFilteredFavoriteIds(filteredFavorites), Array.from(selectedFavoriteIds));
}

function toggleFavoriteSelection(id) {
    const favoriteId = Number(id);
    if (!Number.isFinite(favoriteId) || !favSelectionMode) return;

    const nextSelected = new Set(selectedFavoriteIds);
    if (nextSelected.has(favoriteId)) {
        nextSelected.delete(favoriteId);
    } else {
        nextSelected.add(favoriteId);
    }
    selectedFavoriteIds = new Set(pruneFavoriteSelectionIds(Array.from(nextSelected), favorites));
    renderFavorites();
}

function toggleSelectVisibleFavorites() {
    const visibleIds = getFilteredFavoriteIds();
    if (!visibleIds.length) return;

    const summary = buildFavoriteSelectionSummary(visibleIds, Array.from(selectedFavoriteIds));
    const nextSelected = new Set(selectedFavoriteIds);
    if (summary.allVisibleSelected) {
        visibleIds.forEach((id) => nextSelected.delete(id));
    } else {
        visibleIds.forEach((id) => nextSelected.add(id));
    }
    selectedFavoriteIds = new Set(pruneFavoriteSelectionIds(Array.from(nextSelected), favorites));
    renderFavorites();
}

function removeSelectedFavorites() {
    syncFavoriteSelectionState();
    if (selectedFavoriteIds.size === 0) {
        showToast('请先选择收藏');
        return;
    }

    rememberLastFavoriteRemovalRollback();
    const removedIds = new Set(selectedFavoriteIds);
    const nextFavorites = favorites.filter((favorite) => !removedIds.has(Number(favorite && favorite.id)));
    const removedCount = favorites.length - nextFavorites.length;
    setFavoritesList(nextFavorites);
    saveFavorites();
    selectedFavoriteIds = new Set();
    if (!nextFavorites.length) {
        favSelectionMode = false;
    }
    renderFavorites();
    showToast(`已删除 ${removedCount} 项收藏`, {
        actionLabel: '撤销',
        onAction: () => {
            undoLastFavoriteRemoval();
        },
        duration: 5000
    });
}

function undoLastFavoriteRemoval() {
    if (!lastFavoriteRemovalRollback) return;
    const snapshot = lastFavoriteRemovalRollback;
    lastFavoriteRemovalRollback = null;
    restoreFavoriteViewStateSnapshot(snapshot);
    saveFavorites();
    renderFavorites();
    showToast('已撤销上一次收藏删除');
}

function applyBatchFavoriteTags(mode) {
    syncFavoriteSelectionState();
    if (selectedFavoriteIds.size === 0) {
        showToast('请先选择收藏');
        return;
    }

    const tagInput = favBatchTagInput;
    const parsedTags = parseFavoriteTagInput(tagInput);
    if (parsedTags.length === 0) {
        showToast('请输入标签');
        return;
    }

    const result = mode === 'remove'
        ? removeFavoriteTagsBatch(favorites, Array.from(selectedFavoriteIds), tagInput)
        : applyFavoriteTagsBatch(favorites, Array.from(selectedFavoriteIds), tagInput);

    if (result.changedCount === 0) {
        showToast(mode === 'remove' ? '所选收藏没有这些标签' : '所选收藏已包含这些标签');
        return;
    }

    setFavoritesList(result.nextList);
    saveFavorites();
    renderFavorites();
    showToast(
        mode === 'remove'
            ? `已从 ${result.changedCount} 项收藏移除标签`
            : `已为 ${result.changedCount} 项收藏添加标签`
    );
}

function normalizeFavoritesState() {
    setFavoritesList((Array.isArray(favorites) ? favorites : []).filter(Boolean).map((favorite, index) => ({
        ...favorite,
        id: favorite.id != null ? Number(favorite.id) : (Date.now() + index),
        prompt: typeof favorite.prompt === 'string' ? favorite.prompt : '',
        imageSrc: typeof favorite.imageSrc === 'string' ? favorite.imageSrc : '',
        imageType: favorite.imageType || 'url',
        tags: Array.isArray(favorite.tags) ? favorite.tags.filter(tag => typeof tag === 'string' && tag.trim()) : [],
        addedAt: favorite.addedAt || Date.now()
    })));
}

async function loadFavorites() {
    try {
        const saved = await favoritesRepo.load();
        if (saved && Array.isArray(saved)) setFavoritesList(saved);
    } catch(e) {}
    normalizeFavoritesState();
}

async function saveFavorites() {
    try { await favoritesRepo.save(favorites); } catch(e) {}
}

function addFavorite(src, prompt, type) {
    if (favorites.some(f => f.imageSrc === src && f.prompt === prompt)) {
        showToast('已收藏过此图片');
        return;
    }
    appendFavoriteItem({
        id: Date.now(),
        prompt: prompt,
        imageSrc: src,
        imageType: type || 'url',
        tags: [],
        addedAt: Date.now()
    });
    saveFavorites();
    showToast('已收藏');
}

function removeFavorite(id) {
    const numId = Number(id);
    rememberLastFavoriteRemovalRollback();
    removeFavoriteById(numId);
    selectedFavoriteIds.delete(numId);
    saveFavorites();
    renderFavorites();
    showToast('已取消收藏', {
        actionLabel: '撤销',
        onAction: () => {
            undoLastFavoriteRemoval();
        },
        duration: 5000
    });
}

function addTagToFavorite(favId, tag) {
    tag = normalizeFavoriteTag(tag);
    if (!tag) return;
    const fav = getFavoriteById(favId);
    if (!fav) return;
    const tags = Array.isArray(fav.tags) ? fav.tags : [];
    if (tags.includes(tag)) { showToast('标签已存在'); return; }
    patchFavoriteById(favId, { tags: [...tags, tag] });
    saveFavorites();
    renderFavorites();
}

function removeTagFromFavorite(favId, tag) {
    const fav = getFavoriteById(favId);
    if (!fav) return;
    if (!fav.tags) return;
    patchFavoriteById(favId, { tags: fav.tags.filter(t => t !== tag) });
    saveFavorites();
    renderFavorites();
}

function showFavTagInput(cardEl) {
    closeFavTagInput();
    const favId = Number(cardEl.getAttribute('data-fav-id'));
    favTagInputCardId = favId;
    const fav = getFavoriteById(favId);
    const currentTags = (fav && fav.tags) ? fav.tags : [];

    const allTags = {};
    favorites.forEach(f => {
        if (f.tags) f.tags.forEach(t => { allTags[t] = (allTags[t] || 0) + 1; });
    });
    const suggested = Object.entries(allTags)
        .filter(([t]) => !currentTags.includes(t))
        .sort((a, b) => b[1] - a[1])
        .map(([t]) => t);

    const popup = document.createElement('div');
    popup.className = 'fav-tag-input-popup';
    popup.id = 'favTagInputPopup';
    popup.onclick = (e) => e.stopPropagation();

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = '输入或选择标签';
    input.maxLength = 20;

    const suggestList = document.createElement('div');
    suggestList.className = 'fav-tag-suggest-list';

    function renderSuggestions(filter) {
        suggestList.innerHTML = '';
        const list = filter ? suggested.filter(t => t.toLowerCase().includes(filter.toLowerCase())) : suggested;
        if (list.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'fav-tag-suggest-empty';
            empty.textContent = filter ? '按下 Enter 创建新标签' : '暂无已有标签';
            suggestList.appendChild(empty);
        } else {
            list.forEach(tag => {
                const item = document.createElement('div');
                item.className = 'fav-tag-suggest-item';
                item.textContent = tag;
                item.onclick = () => {
                    addTagToFavorite(favId, tag);
                    closeFavTagInput();
                };
                suggestList.appendChild(item);
            });
        }
    }

    input.onkeydown = function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            const val = input.value.trim().replace(/\s+/g, '');
            const normalizedVal = normalizeFavoriteTag(val);
            if (normalizedVal) {
                if (currentTags.includes(normalizedVal)) { showToast('标签已存在'); closeFavTagInput(); return; }
                addTagToFavorite(favId, normalizedVal);
            }
            closeFavTagInput();
        }
        if (e.key === 'Escape') { closeFavTagInput(); }
        e.stopPropagation();
    };
    input.oninput = () => renderSuggestions(input.value.trim());

    popup.appendChild(input);
    popup.appendChild(suggestList);
    cardEl.appendChild(popup);

    renderSuggestions('');
    setTimeout(() => input.focus(), 50);
}

function closeFavTagInput() {
    const p = document.getElementById('favTagInputPopup');
    if (p) p.remove();
    favTagInputCardId = null;
}

document.addEventListener('click', function(e) {
    if (favTagInputCardId !== null && !e.target.closest('#favTagInputPopup') && !e.target.closest('.fav-tag-add-btn')) {
        closeFavTagInput();
    }
});

function filterByTag(tag) {
    if (favFilterTag === tag) {
        favFilterTag = null;
    } else {
        favFilterTag = tag;
    }
    renderFavorites();
}

function getFilteredFavorites() {
    return filterFavoritesList(favorites, {
        tag: favFilterTag,
        query: favSearchKeyword,
        sortMode: favSortMode
    });
}

function renderFavTagBar() {
    const bar = document.getElementById('favTagBar');
    if (!bar) return;
    bar.innerHTML = '';
    if (favorites.length === 0) return;

    const tagCounts = {};
    favorites.forEach(f => {
        if (f.tags) f.tags.forEach(t => {
            tagCounts[t] = (tagCounts[t] || 0) + 1;
        });
    });
    const sorted = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]);
    if (sorted.length === 0) return;

    sorted.forEach(([tag, count]) => {
        const chip = document.createElement('span');
        chip.className = 'fav-tag-chip' + (favFilterTag === tag ? ' active' : '');
        chip.textContent = tag + '（' + count + '）';
        chip.onclick = () => filterByTag(tag);
        bar.appendChild(chip);
    });

    if (favFilterTag) {
        const clear = document.createElement('span');
        clear.className = 'fav-tag-chip';
        clear.textContent = '✕ 全部';
        clear.onclick = () => filterByTag(favFilterTag);
        bar.appendChild(clear);
    }
}

function renderFavSelectionToolbar(filteredFavorites = getFilteredFavorites()) {
    const toolbar = document.getElementById('favToolbar');
    if (!toolbar) return;

    toolbar.innerHTML = '';
    toolbar.className = 'fav-toolbar';
    if (!favorites.length) return;
    if (favSelectionMode) toolbar.className += ' is-selection-mode';

    const filters = document.createElement('div');
    filters.className = 'fav-toolbar-filters';

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'fav-toolbar-search';
    searchInput.placeholder = '搜索提示词或标签';
    searchInput.value = favSearchKeyword;
    searchInput.oninput = function() {
        setFavoriteSearchKeyword(this.value);
        renderFavorites();
    };
    filters.appendChild(searchInput);

    const sortSelect = document.createElement('select');
    sortSelect.className = 'fav-toolbar-select';
    [
        ['newest', '最新收藏'],
        ['oldest', '最早收藏'],
        ['prompt-asc', '提示词 A-Z'],
        ['prompt-desc', '提示词 Z-A']
    ].forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        option.selected = favSortMode === value;
        sortSelect.appendChild(option);
    });
    sortSelect.onchange = function() {
        setFavoriteSortMode(this.value);
        renderFavorites();
    };
    filters.appendChild(sortSelect);

    if (favSearchKeyword.trim()) {
        const clearSearchBtn = document.createElement('button');
        clearSearchBtn.type = 'button';
        clearSearchBtn.className = 'fav-toolbar-btn ghost';
        clearSearchBtn.textContent = '清空搜索';
        clearSearchBtn.onclick = function() {
            setFavoriteSearchKeyword('');
            renderFavorites();
        };
        filters.appendChild(clearSearchBtn);
    }

    toolbar.appendChild(filters);

    const summary = getFavoriteSelectionSummary(filteredFavorites);
    const meta = document.createElement('div');
    meta.className = 'fav-toolbar-meta';
    const hasSearch = !!normalizeFavoriteSearchQuery(favSearchKeyword);
    if (!favSelectionMode) {
        meta.textContent = (favFilterTag || hasSearch)
            ? `显示 ${filteredFavorites.length} / ${favorites.length} 项收藏`
            : `共 ${favorites.length} 项收藏`;
    } else if (favFilterTag) {
        meta.textContent = `已选 ${summary.selectedCount} 项，当前筛选 ${summary.selectedVisibleCount}/${summary.visibleCount}`;
    } else if (hasSearch) {
        meta.textContent = `已选 ${summary.selectedCount} 项，当前结果 ${summary.selectedVisibleCount}/${summary.visibleCount}`;
    } else {
        meta.textContent = `已选 ${summary.selectedCount} 项`;
    }
    toolbar.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'fav-toolbar-actions';

    if (!favSelectionMode) {
        const enterBtn = document.createElement('button');
        enterBtn.type = 'button';
        enterBtn.className = 'fav-toolbar-btn';
        enterBtn.textContent = '批量选择';
        enterBtn.onclick = function() {
            setFavoriteSelectionMode(true);
            renderFavorites();
        };
        actions.appendChild(enterBtn);
    } else {
        const tagEditor = document.createElement('div');
        tagEditor.className = 'fav-toolbar-tag-editor';

        const tagInput = document.createElement('input');
        tagInput.type = 'text';
        tagInput.className = 'fav-toolbar-search';
        tagInput.placeholder = '批量标签，逗号分隔';
        tagInput.value = favBatchTagInput;
        tagInput.oninput = function() {
            setFavoriteBatchTagInput(this.value);
        };
        tagInput.onkeydown = function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                applyBatchFavoriteTags('add');
            }
        };
        tagEditor.appendChild(tagInput);

        const addTagBtn = document.createElement('button');
        addTagBtn.type = 'button';
        addTagBtn.className = 'fav-toolbar-btn';
        addTagBtn.textContent = '添加标签';
        addTagBtn.disabled = !summary.hasSelection;
        addTagBtn.onclick = function() {
            applyBatchFavoriteTags('add');
        };
        tagEditor.appendChild(addTagBtn);

        const removeTagBtn = document.createElement('button');
        removeTagBtn.type = 'button';
        removeTagBtn.className = 'fav-toolbar-btn ghost';
        removeTagBtn.textContent = '移除标签';
        removeTagBtn.disabled = !summary.hasSelection;
        removeTagBtn.onclick = function() {
            applyBatchFavoriteTags('remove');
        };
        tagEditor.appendChild(removeTagBtn);

        actions.appendChild(tagEditor);

        const selectVisibleBtn = document.createElement('button');
        selectVisibleBtn.type = 'button';
        selectVisibleBtn.className = 'fav-toolbar-btn';
        selectVisibleBtn.textContent = summary.allVisibleSelected ? '取消全选当前' : '全选当前';
        selectVisibleBtn.disabled = summary.visibleCount === 0;
        selectVisibleBtn.onclick = toggleSelectVisibleFavorites;

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'fav-toolbar-btn danger';
        deleteBtn.textContent = '删除所选';
        deleteBtn.disabled = !summary.hasSelection;
        deleteBtn.onclick = removeSelectedFavorites;

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'fav-toolbar-btn ghost';
        cancelBtn.textContent = '取消';
        cancelBtn.onclick = function() {
            setFavoriteSelectionMode(false);
            renderFavorites();
        };

        actions.appendChild(selectVisibleBtn);
        actions.appendChild(deleteBtn);
        actions.appendChild(cancelBtn);
    }

    toolbar.appendChild(actions);
}

function downloadFavImage(imageSrc) {
    if (!isSafeRenderedUrl(imageSrc, true)) {
        showToast('图片地址无效');
        return;
    }
    const a = document.createElement('a');
    a.href = imageSrc;
    a.download = 'favorite-image.png';
    a.click();
}

function copyFavPrompt(prompt) {
    navigator.clipboard.writeText(prompt).then(() => {
        showToast('提示词已复制');
    }).catch(() => {
        showToast('复制失败');
    });
}

function renderFavorites() {
    const waterfall = document.getElementById('favWaterfall');
    if (!waterfall) return;

    syncFavoriteSelectionState();
    closeFavTagInput();
    renderFavTagBar();
    const filteredFavorites = getFilteredFavorites();
    renderFavSelectionToolbar(filteredFavorites);

    if (favorites.length === 0) {
        waterfall.innerHTML = `
            <div class="fav-empty">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
                <h3>暂无收藏</h3>
                <p>在生图模式下点击图片旁的 ❤ 即可收藏</p>
            </div>`;
        return;
    }

    waterfall.innerHTML = '';
    if (filteredFavorites.length === 0) {
        const emptyMessage = favFilterTag || normalizeFavoriteSearchQuery(favSearchKeyword)
            ? '没有符合当前筛选条件的收藏'
            : '暂无收藏';
        waterfall.innerHTML = `<div class="fav-empty"><h3>${emptyMessage}</h3></div>`;
        return;
    }

    const batchSize = 10;
    let i = 0;

    function renderBatch() {
        const batch = filteredFavorites.slice(i, i + batchSize);
        i += batchSize;
        batch.forEach((fav, idx) => {
            const realIdx = i - batchSize + idx;
            const safeFavSrc = getSafeImageSrc(fav.imageSrc);
            const isSelected = selectedFavoriteIds.has(Number(fav.id));
            const card = document.createElement('div');
            card.className = 'fav-card' + (favSelectionMode ? ' selection-mode' : '') + (isSelected ? ' selected' : '');
            card.style.animationDelay = (realIdx * 0.05) + 's';
            card.setAttribute('data-fav-id', fav.id);
            card.setAttribute('data-fav-prompt', fav.prompt);
            card.setAttribute('data-fav-src', safeFavSrc);
            card.onclick = function() {
                if (favSelectionMode) {
                    toggleFavoriteSelection(fav.id);
                    return;
                }
                if (safeFavSrc) previewGenImage(safeFavSrc);
            };

            if (favSelectionMode) {
                const selectionBadge = document.createElement('div');
                selectionBadge.className = 'fav-card-check';
                selectionBadge.textContent = isSelected ? '已选' : '选择';
                card.appendChild(selectionBadge);
            } else {
                const overlay = document.createElement('div');
                overlay.className = 'fav-card-overlay';

                const downloadBtn = document.createElement('button');
                downloadBtn.title = '下载图片';
                downloadBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>';
                downloadBtn.onclick = function(e) {
                    e.stopPropagation();
                    downloadFavImage(card.getAttribute('data-fav-src'));
                };

                const copyBtn = document.createElement('button');
                copyBtn.title = '复制提示词';
                copyBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
                copyBtn.onclick = function(e) {
                    e.stopPropagation();
                    copyFavPrompt(card.getAttribute('data-fav-prompt'));
                };

                const unfavBtn = document.createElement('button');
                unfavBtn.title = '取消收藏';
                unfavBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" style="fill:none;pointer-events:none;"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>';
                unfavBtn.onclick = function(e) {
                    e.stopPropagation();
                    removeFavorite(card.getAttribute('data-fav-id'));
                };

                overlay.appendChild(downloadBtn);
                overlay.appendChild(copyBtn);
                overlay.appendChild(unfavBtn);
                card.appendChild(overlay);
            }

            const tagsDiv = document.createElement('div');
            tagsDiv.className = 'fav-card-tags';

            if (!favSelectionMode) {
                const tagAddBtn = document.createElement('div');
                tagAddBtn.className = 'fav-tag-add-btn';
                tagAddBtn.textContent = '+';
                tagAddBtn.title = '添加标签';
                tagAddBtn.onclick = function(e) {
                    e.stopPropagation();
                    showFavTagInput(card);
                };
                tagsDiv.appendChild(tagAddBtn);
            }

            if (fav.tags && fav.tags.length > 0) {
                fav.tags.forEach(tag => {
                    const badge = document.createElement('span');
                    badge.className = 'fav-card-tag-badge';
                    badge.appendChild(document.createTextNode(tag));

                    if (!favSelectionMode) {
                        const removeBtn = document.createElement('span');
                        removeBtn.className = 'fav-tag-x';
                        removeBtn.textContent = '×';
                        removeBtn.onclick = function(e) {
                            e.stopPropagation();
                            removeTagFromFavorite(fav.id, tag);
                        };
                        badge.appendChild(removeBtn);
                    }

                    tagsDiv.appendChild(badge);
                });
            }

            const img = document.createElement('img');
            img.src = safeFavSrc || getFavoriteCardImagePlaceholder();
            img.loading = 'lazy';
            img.alt = '';
            img.onerror = function() {
                this.src = getFavoriteCardImagePlaceholder();
            };

            card.appendChild(tagsDiv);
            card.appendChild(img);
            waterfall.appendChild(card);
        });
        if (i < filteredFavorites.length) {
            requestAnimationFrame(renderBatch);
        }
    }

    renderBatch();
}
