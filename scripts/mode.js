function getStoredMode() {
    try {
        const mode = localStorage.getItem('chatGenMode');
        if (mode === 'gen' || mode === 'fav') return mode;
    } catch (e) {}
    return 'chat';
}

function applyModeUI(mode, options = {}) {
    const navigate = options.navigate !== false;

    setModeState(mode === 'gen', mode === 'fav');
    document.documentElement.setAttribute('data-mode', mode);

    const btnChat = document.getElementById('modeBtnChat');
    const btnGen = document.getElementById('modeBtnGen');
    const btnFav = document.getElementById('modeBtnFav');
    const panel = document.getElementById('genControlsPanel');
    const favPage = document.getElementById('favPage');

    if (btnChat) btnChat.classList.toggle('active', mode === 'chat');
    if (btnGen) btnGen.classList.toggle('active', mode === 'gen');
    if (btnFav) btnFav.classList.toggle('active', mode === 'fav');
    if (panel) panel.classList.toggle('show', mode === 'gen');
    if (favPage) favPage.classList.toggle('show', mode === 'fav');

    if (mode === 'fav') {
        userInput.placeholder = '收藏页面';
        clearImagePreview();
        if (navigate) renderFavorites();
    } else if (mode === 'gen') {
        loadGenSettings();
        renderGenTemplateControls();
        restoreGenCollapse();
        updateGenControlUploadVisibility();
        userInput.placeholder = '输入图片描述词，Enter 发送';
        clearImagePreview();
        if (!isGenModel(activeModel)) autoSelectGenModel();
    } else {
        saveGenSettings();
        userInput.placeholder = '输入你的问题，Enter 发送，Shift+Enter 换行';
        clearGenControlImage();
        if (isGenModel(activeModel)) autoSelectChatModel();
    }

    renderModelDropdown();
    updateModelDisplay();
    if (navigate && mode !== 'fav') switchChat(getCurrentId());
}

function setMode(mode) {
    applyModeUI(mode);
    try {
        localStorage.setItem('chatGenMode', mode);
    } catch (e) {}
    if (mode === 'fav') renderSidebar();
}

function findFirstModelByType(isGen) {
    for (const p of providers) {
        for (const m of (p.models || [])) {
            if (isGenModel(m) === isGen) return { pid: p.id, model: getModelId(m) };
        }
    }
    return null;
}

function autoSelectGenModel() {
    const found = findFirstModelByType(true);
    if (found) {
        setActiveProviderSelection(found.pid, found.model);
        saveProvidersToStorage();
    }
}

function autoSelectChatModel() {
    const found = findFirstModelByType(false);
    if (found) {
        setActiveProviderSelection(found.pid, found.model);
        saveProvidersToStorage();
    }
}

function loadImageGenMode() {
    applyModeUI(getStoredMode(), { navigate: false });
}

function toggleGenControls(save = true) {
    const body = document.getElementById('genCollapseBody');
    const arrow = document.getElementById('genCollapseArrow');
    const sum = document.getElementById('genCollapseSummary');
    if (!body || !arrow) return;
    body.classList.toggle('collapsed');
    const collapsed = body.classList.contains('collapsed');
    arrow.textContent = collapsed ? '▼' : '▲';
    if (collapsed && sum) {
        sum.style.display = '';
        sum.textContent = buildGenSummary();
    } else if (sum) {
        sum.style.display = 'none';
    }
    if (save) try {
        localStorage.setItem('chatGenCollapsed', collapsed ? '1' : '0');
    } catch (e) {}
}

function setGenCollapsed(collapsed) {
    const body = document.getElementById('genCollapseBody');
    const arrow = document.getElementById('genCollapseArrow');
    const sum = document.getElementById('genCollapseSummary');
    if (!body || !arrow) return;
    if (collapsed) {
        body.classList.add('collapsed');
        arrow.textContent = '▼';
        if (sum) {
            sum.style.display = '';
            sum.textContent = buildGenSummary();
        }
    } else {
        body.classList.remove('collapsed');
        arrow.textContent = '▲';
        if (sum) sum.style.display = 'none';
    }
}

function buildGenSummary() {
    const parts = [];
    parts.push(getGenSize());
    const steps = document.getElementById('genSteps').value;
    if (steps != 9) parts.push('步' + steps);
    const gs = document.getElementById('genGuidanceScale').value;
    if (gs != 1) parts.push('引导' + gs);
    const ctrl = document.getElementById('genControlMode').value;
    if (ctrl) parts.push(ctrl);
    return parts.join(', ');
}

function restoreGenCollapse() {
    try {
        const wantCollapsed = localStorage.getItem('chatGenCollapsed') === '1';
        setGenCollapsed(wantCollapsed);
    } catch (e) {}
    const body = document.getElementById('genCollapseBody');
    const sum = document.getElementById('genCollapseSummary');
    if (sum && body && body.classList.contains('collapsed')) {
        sum.textContent = buildGenSummary();
    }
}

function updateGenControlUploadVisibility() {
    const mode = document.getElementById('genControlMode').value;
    const row = document.getElementById('genControlUploadRow');
    if (mode) {
        row.style.display = 'flex';
    } else {
        row.style.display = 'none';
        if (genControlImage) clearGenControlImage();
    }
}

function onGenSizeChange() {
    const preset = document.getElementById('genSizePreset').value;
    const custom = document.getElementById('genCustomSize');
    if (preset === 'custom') {
        custom.style.display = 'flex';
    } else {
        custom.style.display = 'none';
    }
}

function getGenSize() {
    const preset = document.getElementById('genSizePreset').value;
    if (preset === 'custom') {
        const w = document.getElementById('genWidth').value || 1024;
        const h = document.getElementById('genHeight').value || 1024;
        return `${w}x${h}`;
    }
    return preset;
}

(function initGenSettingsListeners() {
    const ids = [
        'genNegativePrompt',
        'genSteps',
        'genSeed',
        'genGuidanceScale',
        'genImageScale',
        'genSizePreset',
        'genWidth',
        'genHeight',
        'genControlMode',
        'genControlScale'
    ];
    ids.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', saveGenSettings);
        el.addEventListener('change', () => {
            saveGenSettings();
            if (id === 'genSizePreset') onGenSizeChange();
            if (id === 'genControlMode') updateGenControlUploadVisibility();
        });
    });
})();

function saveGenSettings() {
    try {
        const s = collectGenSettings();
        localStorage.setItem('chatGenSettings', JSON.stringify(s));
    } catch (e) {}
}

function collectGenSettings() {
    return {
        np: document.getElementById('genNegativePrompt').value,
        steps: document.getElementById('genSteps').value,
        seed: document.getElementById('genSeed').value,
        guidance: document.getElementById('genGuidanceScale').value,
        imgScale: document.getElementById('genImageScale').value,
        size: document.getElementById('genSizePreset').value,
        w: document.getElementById('genWidth').value,
        h: document.getElementById('genHeight').value,
        ctrl: document.getElementById('genControlMode').value,
        ctrlScale: document.getElementById('genControlScale').value,
    };
}

async function loadGenTemplates() {
    try {
        const saved = await genTemplatesRepo.load();
        if (saved) {
            setGenTemplatesState(
                Array.isArray(saved.genTemplates) ? saved.genTemplates : [],
                saved.activeGenTemplateId || null
            );
        }
    } catch (e) {}
    normalizeGenTemplatesState();
    await saveGenTemplatesToStorage();
    renderGenTemplateControls();
}

function normalizeGenTemplatesState() {
    setGenTemplateItems(genTemplates
        .filter(Boolean)
        .map((template, index) => ({
            id: template.id != null ? Number(template.id) : (Date.now() + index),
            name: (template.name || '').trim() || '未命名模板',
            settings: template.settings || {},
            createdAt: template.createdAt || Date.now(),
            updatedAt: template.updatedAt || template.createdAt || Date.now()
        })));
    if (!genTemplates.find((template) => template.id === activeGenTemplateId)) {
        setActiveGenTemplateIdValue(null);
    }
}

async function saveGenTemplatesToStorage() {
    try {
        await genTemplatesRepo.save({ genTemplates, activeGenTemplateId });
    } catch (e) {}
}

function renderGenTemplateControls() {
    const select = document.getElementById('genTemplateSelect');
    const updateBtn = document.getElementById('genTemplateUpdateBtn');
    const deleteBtn = document.getElementById('genTemplateDeleteBtn');
    if (!select) return;

    select.innerHTML = '<option value="">未选择模板</option>';
    genTemplates
        .slice()
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .forEach((template) => {
            const option = document.createElement('option');
            option.value = String(template.id);
            option.textContent = template.name;
            select.appendChild(option);
        });

    select.value = activeGenTemplateId != null ? String(activeGenTemplateId) : '';
    const hasActive = genTemplates.some((template) => template.id === activeGenTemplateId);
    if (updateBtn) updateBtn.disabled = !hasActive;
    if (deleteBtn) deleteBtn.disabled = !hasActive;
}

function getActiveGenTemplate() {
    return genTemplates.find((template) => template.id === activeGenTemplateId) || null;
}

function normalizeGenTemplateSettings(settings = {}) {
    return {
        np: settings.np !== undefined ? settings.np : '',
        steps: settings.steps !== undefined ? String(settings.steps) : '9',
        seed: settings.seed !== undefined ? String(settings.seed) : '',
        guidance: settings.guidance !== undefined ? String(settings.guidance) : '1',
        imgScale: settings.imgScale !== undefined ? String(settings.imgScale) : '1',
        size: settings.size || '1024x1024',
        w: settings.w !== undefined ? String(settings.w) : '1024',
        h: settings.h !== undefined ? String(settings.h) : '1024',
        ctrl: settings.ctrl !== undefined ? settings.ctrl : '',
        ctrlScale: settings.ctrlScale !== undefined ? String(settings.ctrlScale) : '0.75',
    };
}

function selectGenTemplate(id, options = {}) {
    const templateId = id ? Number(id) : null;
    if (!templateId) {
        setActiveGenTemplateIdValue(null);
        saveGenTemplatesToStorage();
        renderGenTemplateControls();
        if (!options.silent) showToast('已取消生图模板');
        return;
    }
    const template = getGenTemplateById(templateId);
    if (!template) {
        setActiveGenTemplateIdValue(null);
        renderGenTemplateControls();
        return;
    }
    setActiveGenTemplateIdValue(template.id);
    applyGenSettings(normalizeGenTemplateSettings(template.settings));
    saveGenTemplatesToStorage();
    renderGenTemplateControls();
    if (!options.silent) showToast(`已应用模板: ${template.name}`);
}

function saveCurrentAsGenTemplate() {
    const defaultName = getActiveGenTemplate()?.name || '';
    const rawName = window.prompt('输入模板名称', defaultName);
    if (rawName == null) return;
    const name = rawName.trim();
    if (!name) {
        showToast('模板名称不能为空');
        return;
    }
    const newId = genTemplates.length > 0 ? Math.max(...genTemplates.map((template) => template.id)) + 1 : 1;
    const now = Date.now();
    appendGenTemplateItem({
        id: newId,
        name,
        settings: collectGenSettings(),
        createdAt: now,
        updatedAt: now
    });
    setActiveGenTemplateIdValue(newId);
    saveGenTemplatesToStorage();
    renderGenTemplateControls();
    showToast('生图模板已保存');
}

function updateCurrentGenTemplate() {
    const template = getActiveGenTemplate();
    if (!template) {
        showToast('请先选择一个模板');
        return;
    }
    patchGenTemplateById(template.id, {
        settings: collectGenSettings(),
        updatedAt: Date.now()
    });
    saveGenTemplatesToStorage();
    renderGenTemplateControls();
    showToast(`已更新模板: ${template.name}`);
}

function deleteActiveGenTemplate() {
    const template = getActiveGenTemplate();
    if (!template) {
        showToast('请先选择一个模板');
        return;
    }
    const confirmed = window.confirm(`删除模板“${template.name}”？`);
    if (!confirmed) return;
    removeGenTemplateById(template.id);
    setActiveGenTemplateIdValue(null);
    saveGenTemplatesToStorage();
    renderGenTemplateControls();
    showToast('生图模板已删除');
}

function applyGenSettings(settings = {}) {
    if (settings.np !== undefined) document.getElementById('genNegativePrompt').value = settings.np;
    if (settings.steps !== undefined && settings.steps !== null && settings.steps !== '') {
        document.getElementById('genSteps').value = settings.steps;
        document.getElementById('genStepsVal').textContent = settings.steps;
    }
    if (settings.seed !== undefined) document.getElementById('genSeed').value = settings.seed;
    if (settings.guidance !== undefined && settings.guidance !== null && settings.guidance !== '') {
        document.getElementById('genGuidanceScale').value = settings.guidance;
        document.getElementById('genGuidanceScaleVal').textContent = settings.guidance;
    }
    if (settings.imgScale !== undefined && settings.imgScale !== null && settings.imgScale !== '') {
        document.getElementById('genImageScale').value = settings.imgScale;
        document.getElementById('genImageScaleVal').textContent = settings.imgScale;
    }
    if (settings.size) {
        document.getElementById('genSizePreset').value = settings.size;
        onGenSizeChange();
    }
    if (settings.w !== undefined && settings.w !== null && settings.w !== '') document.getElementById('genWidth').value = settings.w;
    if (settings.h !== undefined && settings.h !== null && settings.h !== '') document.getElementById('genHeight').value = settings.h;
    if (settings.ctrl !== undefined) {
        document.getElementById('genControlMode').value = settings.ctrl;
        updateGenControlUploadVisibility();
    }
    if (settings.ctrlScale !== undefined && settings.ctrlScale !== null && settings.ctrlScale !== '') {
        document.getElementById('genControlScale').value = settings.ctrlScale;
        document.getElementById('genControlScaleVal').textContent = settings.ctrlScale;
    }
    saveGenSettings();
    const summary = document.getElementById('genCollapseSummary');
    const body = document.getElementById('genCollapseBody');
    if (summary && body && body.classList.contains('collapsed')) {
        summary.textContent = buildGenSummary();
    }
    renderGenTemplateControls();
}

function loadGenSettings() {
    try {
        const raw = localStorage.getItem('chatGenSettings');
        if (!raw) return;
        applyGenSettings(JSON.parse(raw));
    } catch (e) {}
}

const sunIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>';
const moonIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';

function toggleDarkMode() {
    const html = document.documentElement;
    const btn = document.querySelector('.dark-mode-btn');
    const currentTheme = html.getAttribute('data-theme');
    if (currentTheme === 'dark') {
        html.removeAttribute('data-theme');
        btn.innerHTML = moonIcon;
        btn.title = '切换深色模式';
        localStorage.setItem('theme', 'light');
    } else {
        html.setAttribute('data-theme', 'dark');
        btn.innerHTML = sunIcon;
        btn.title = '切换浅色模式';
        localStorage.setItem('theme', 'dark');
    }
}

(function initTheme() {
    if (localStorage.getItem('theme') === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
        const btn = document.querySelector('.dark-mode-btn');
        if (btn) {
            btn.innerHTML = sunIcon;
            btn.title = '切换浅色模式';
        }
    }
})();
