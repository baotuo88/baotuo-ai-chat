const messageAnchors = document.getElementById('messageAnchors');
const anchorTooltip = document.getElementById('anchorTooltip');
let anchorObserver = null;
let anchorTexts = [];
let hideTooltipTimeout = null;

var chatContainer = document.getElementById('chatContainer');
var chatInner = document.getElementById('chatInner');
var welcomeScreen = document.getElementById('welcomeScreen');
var editingMessageIndex = null;
var pendingVersions = null;

function createAssistantVersionSnapshot(msg) {
    return {
        content: msg.content,
        thought: msg.thought,
        model: msg.model,
        presetId: msg.presetId,
        isHtml: msg.isHtml,
        images: msg.images,
        genParams: msg.genParams,
        genPrompt: msg.genPrompt
    };
}

function bindTooltipClicks() {
    anchorTooltip.querySelectorAll('.anchor-tooltip-item').forEach((item) => {
        item.addEventListener('click', () => {
            const idx = parseInt(item.getAttribute('data-idx'));
            const blocks = chatInner.querySelectorAll('.user-block');
            if (blocks[idx]) {
                blocks[idx].scrollIntoView({ block: 'start' });
            }
        });
    });
}

function buildTooltipHTML(currentIndex) {
    if (anchorTexts.length === 0) return '';
    let html = '';
    anchorTexts.forEach((text, i) => {
        const cls = i === currentIndex ? ' anchor-tooltip-item current' : 'anchor-tooltip-item';
        html += `<div class="${cls}" data-idx="${i}"><span class="anchor-text">${escapeHtml(text)}</span><span class="anchor-dash">—</span></div>`;
    });
    return html;
}

function positionTooltip(refRect) {
    if (!anchorTooltip) return;
    let left = refRect.left - anchorTooltip.offsetWidth - 14;
    let top = refRect.top + refRect.height / 2 - anchorTooltip.offsetHeight / 2;
    if (left < 8) left = 8;
    if (top < 8) top = 8;
    if (top + anchorTooltip.offsetHeight > window.innerHeight - 8) {
        top = window.innerHeight - anchorTooltip.offsetHeight - 8;
    }
    anchorTooltip.style.left = left + 'px';
    anchorTooltip.style.top = top + 'px';
}

function showAnchorTooltipAt(refRect, currentIndex) {
    if (!anchorTooltip || anchorTexts.length === 0) return;
    anchorTooltip.innerHTML = buildTooltipHTML(currentIndex);
    anchorTooltip.classList.add('show');
    positionTooltip(refRect);
    bindTooltipClicks();
}

function hideAnchorTooltip(delayed) {
    if (!anchorTooltip) return;
    if (delayed) {
        clearTimeout(hideTooltipTimeout);
        hideTooltipTimeout = setTimeout(() => {
            anchorTooltip.classList.remove('show');
        }, 150);
    } else {
        clearTimeout(hideTooltipTimeout);
        anchorTooltip.classList.remove('show');
    }
}

if (messageAnchors) {
    messageAnchors.addEventListener('mouseenter', () => {
        clearTimeout(hideTooltipTimeout);
        showAnchorTooltipAt(messageAnchors.getBoundingClientRect(), -1);
    });
    messageAnchors.addEventListener('mouseleave', () => hideAnchorTooltip(true));
}
if (anchorTooltip) {
    anchorTooltip.addEventListener('mouseenter', () => {
        clearTimeout(hideTooltipTimeout);
        anchorTooltip.classList.add('show');
    });
    anchorTooltip.addEventListener('mouseleave', () => hideAnchorTooltip(true));
}

function updateMessageAnchors() {
    if (!messageAnchors) return;
    hideAnchorTooltip();
    const allBlocks = chatInner.querySelectorAll('.message-block');
    const blocks = Array.from(allBlocks).filter((block) => block.classList.contains('user-block'));
    messageAnchors.innerHTML = '';

    anchorTexts = blocks.map((block) => {
        const contentEl = block.querySelector('.message-content');
        return contentEl ? (contentEl.textContent || contentEl.getAttribute('data-raw') || '').substring(0, 20).trim() : '';
    });

    if (anchorTooltip) anchorTooltip.innerHTML = '';

    if (blocks.length === 0) {
        messageAnchors.classList.add('hidden');
        if (anchorObserver) anchorObserver.disconnect();
        return;
    }
    messageAnchors.classList.remove('hidden');

    blocks.forEach((block, i) => {
        block.setAttribute('data-anchor-index', i);
        const dot = document.createElement('div');
        dot.className = 'anchor-dot';
        dot.title = '你的消息';
        dot.addEventListener('mouseenter', () => {
            if (anchorTooltip && anchorTooltip.classList.contains('show')) {
                anchorTooltip.innerHTML = buildTooltipHTML(i);
                bindTooltipClicks();
            }
        });
        dot.addEventListener('click', () => {
            block.scrollIntoView({ block: 'start' });
        });
        messageAnchors.appendChild(dot);
    });

    if (anchorObserver) anchorObserver.disconnect();
    anchorObserver = new IntersectionObserver((entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        entries.forEach((entry) => {
            if (entry.intersectionRatio > bestRatio && entry.isIntersecting) {
                bestRatio = entry.intersectionRatio;
                bestIdx = parseInt(entry.target.getAttribute('data-anchor-index'));
            }
        });
        const dots = messageAnchors.querySelectorAll('.anchor-dot');
        dots.forEach((dot) => dot.classList.remove('active'));
        if (bestIdx >= 0 && dots[bestIdx]) {
            dots[bestIdx].classList.add('active');
        }
    }, { root: chatContainer, threshold: [0, 0.25, 0.5, 0.75, 1] });

    blocks.forEach((block) => anchorObserver.observe(block));
}

function renderChatArea() {
    const session = sessions.find((item) => item.id === getCurrentId());

    Array.from(chatInner.children).forEach((child) => {
        if (child.id !== 'welcomeScreen') child.remove();
    });

    if (session.messages.length === 0) {
        welcomeScreen.style.display = 'block';
        updateMessageAnchors();
    } else {
        welcomeScreen.style.display = 'none';
        session.messages.forEach((msg, idx) => {
            let displayContent;
            let imageUrl;
            let displayModel = msg.model;
            let displayThought = msg.thought;
            let displayPresetId = msg.presetId;
            let displayGenImages = msg.images || null;
            let displayGenParams = msg.genParams || null;
            let displayIsHtml = msg.isHtml || false;
            if (msg.role === 'assistant') {
                const displayData = getDisplayedAssistantMessageData(msg);
                displayContent = displayData.content;
                displayModel = displayData.model;
                displayThought = displayData.thought;
                displayPresetId = displayData.presetId;
                displayIsHtml = displayData.isHtml;
                displayGenImages = displayData.images;
                displayGenParams = displayData.genParams;
            } else if (Array.isArray(msg.content)) {
                const textPart = msg.content.find((part) => part.type === 'text');
                displayContent = textPart ? textPart.text : '';
                const imgPart = msg.content.find((part) => part.type === 'image_url');
                imageUrl = imgPart ? imgPart.image_url.url : null;
            } else {
                displayContent = msg.content;
            }
            appendMessageDOM(msg.role, displayContent, displayThought, imageUrl, displayModel, idx, displayPresetId, displayIsHtml, displayGenImages, displayGenParams);
        });
    }
    updateMessageAnchors();
}

function getDisplayedAssistantMessageData(msg) {
    let displayContent;
    let displayModel = msg.model;
    let displayThought = msg.thought;
    let displayPresetId = msg.presetId;
    let displayGenImages = msg.images || null;
    let displayGenParams = msg.genParams || null;
    let displayGenPrompt = msg.genPrompt || '';
    let displayIsHtml = msg.isHtml || false;

    if (msg.versions && msg.versions.length > 0) {
        const dv = msg.displayVersionIdx || 0;
        if (dv > 0 && msg.versions[dv - 1]) {
            const ver = msg.versions[dv - 1];
            displayContent = ver.content;
            displayModel = ver.model || displayModel;
            displayThought = ver.thought || displayThought;
            displayPresetId = ver.presetId != null ? ver.presetId : displayPresetId;
            displayIsHtml = ver.isHtml != null ? ver.isHtml : displayIsHtml;
            displayGenImages = ver.images || displayGenImages;
            displayGenParams = ver.genParams || displayGenParams;
            displayGenPrompt = ver.genPrompt || displayGenPrompt;
        }
    }

    if (displayContent === undefined) {
        displayContent = Array.isArray(msg.content)
            ? ((msg.content.find((part) => part.type === 'text') || {}).text || '')
            : msg.content;
    }

    if (!displayGenPrompt && displayIsHtml && typeof displayContent === 'string') {
        displayGenPrompt = extractGenPromptFromHtml(displayContent);
    }

    return {
        content: displayContent,
        model: displayModel,
        thought: displayThought,
        presetId: displayPresetId,
        images: displayGenImages,
        genParams: displayGenParams,
        genPrompt: displayGenPrompt,
        isHtml: displayIsHtml
    };
}

function regenerateMessage(btn) {
    const block = btn.closest('.message-block');
    const allBlocks = Array.from(chatInner.querySelectorAll('.message-block'));
    const index = allBlocks.indexOf(block);
    if (index === -1) return;

    const currentSessionId = getCurrentId();
    const currentSession = getSessionById(currentSessionId);
    const msg = currentSession.messages[index];
    if (msg && msg.role === 'assistant') {
        pendingVersions = (msg.versions || []).slice();
        pendingVersions.push(createAssistantVersionSnapshot(msg));
    }
    if (imageGenMode) {
        const userMsg = currentSession.messages[index - 1];
        if (userMsg && userMsg.role === 'user') {
            const prompt = typeof userMsg.content === 'string' ? userMsg.content : '';
            if (prompt) {
                truncateSessionMessages(currentSessionId, index);
                saveSessionsToStorage();
                renderChatArea();
                sendImageGeneration(prompt, true);
                return;
            }
        }
    }
    truncateSessionMessages(currentSessionId, index);
    saveSessionsToStorage();
    renderChatArea();
    fetchAIResponse();
}

function editMessage(btnEl) {
    const block = btnEl.closest('.message-block');
    const contentEl = block.querySelector('.message-content');
    const idx = parseInt(contentEl.getAttribute('data-index'));
    if (isNaN(idx)) return;

    editingMessageIndex = idx;
    const session = sessions.find((item) => item.id === getCurrentId());
    if (!session) return;
    const msg = session.messages[idx];
    if (!msg) return;

    const originalContent = Array.isArray(msg.content)
        ? msg.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n')
        : (msg.content || '');

    const textarea = document.createElement('textarea');
    textarea.id = 'editingTextarea';
    textarea.value = originalContent;
    Object.assign(textarea.style, {
        width: '100%',
        minHeight: '60px',
        padding: '10px 14px',
        border: '2px solid var(--black-btn)',
        borderRadius: '10px',
        fontSize: '14px',
        resize: 'vertical',
        fontFamily: 'inherit',
        outline: 'none',
        background: 'var(--bg-surface)',
        lineHeight: '1.5',
        color: 'var(--text-main)'
    });
    textarea.onkeydown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            cancelEdit();
        }
    };

    const wrapper = contentEl.closest('.collapse-wrapper');
    const targetParent = wrapper || contentEl.parentElement;
    if (wrapper) {
        wrapper.classList.remove('collapsed');
        const toggleBtn = wrapper.parentElement.querySelector('.collapse-toggle');
        if (toggleBtn) toggleBtn.style.display = 'none';
    }
    targetParent.replaceChild(textarea, contentEl);
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);

    const actionsDiv = block.querySelector('.message-actions');
    actionsDiv.setAttribute('data-original-html', actionsDiv.innerHTML);
    actionsDiv.innerHTML = `
        <span onclick="cancelEdit()" style="cursor:pointer;font-size:12px;color:var(--text-muted);border:1px solid var(--border-color);border-radius:12px;padding:3px 10px;user-select:none;transition:all 0.15s;" onmouseover="this.style.borderColor='var(--text-main)';this.style.color='var(--text-main)'" onmouseout="this.style.borderColor='';this.style.color=''">取消</span>
        <span onclick="saveEdit()" style="cursor:pointer;font-size:12px;background:var(--text-main);color:var(--text-on-dark);border-radius:12px;padding:3px 12px;user-select:none;transition:all 0.15s;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'">保存并重新生成</span>
    `;
}

function cancelEdit() {
    editingMessageIndex = null;
    renderChatArea();
}

function saveEdit() {
    if (editingMessageIndex === null) return;
    const textarea = document.getElementById('editingTextarea');
    if (!textarea) return;
    const newText = textarea.value.trim();
    if (!newText) {
        showToast('内容不能为空');
        return;
    }

    const currentSessionId = getCurrentId();
    const session = getSessionById(currentSessionId);
    if (!session) return;
    const msg = session.messages[editingMessageIndex];
    if (!msg) return;

    updateSessionMessageAt(currentSessionId, editingMessageIndex, (message) => {
        if (Array.isArray(message.content)) {
            const imgParts = message.content.filter((part) => part.type === 'image_url');
            return {
                ...message,
                content: imgParts.length > 0 ? [{ type: 'text', text: newText }, ...imgParts] : newText
            };
        }
        return {
            ...message,
            content: newText
        };
    });

    const oldAsIdx = editingMessageIndex + 1;
    const oldAs = getSessionById(currentSessionId)?.messages[oldAsIdx];
    if (oldAs && oldAs.role === 'assistant') {
        pendingVersions = (oldAs.versions || []).slice();
        pendingVersions.push(createAssistantVersionSnapshot(oldAs));
    }
    truncateSessionMessages(currentSessionId, editingMessageIndex + 1);

    editingMessageIndex = null;
    saveSessionsToStorage();
    renderChatArea();
    showToast('已保存，正在重新生成...');
    if (imageGenMode) {
        sendImageGeneration(newText, true);
        return;
    }
    fetchAIResponse();
}

function deleteMessage(btnEl) {
    const block = btnEl.closest('.message-block');
    const contentEl = block.querySelector('.message-content');
    const idx = parseInt(contentEl.getAttribute('data-index'));
    if (isNaN(idx)) return;

    const currentSessionId = getCurrentId();
    const session = getSessionById(currentSessionId);
    if (!session) return;

    if (block.classList.contains('user-block')) {
        const removeCount = (idx + 1 < session.messages.length && session.messages[idx + 1].role === 'assistant') ? 2 : 1;
        removeSessionMessageRange(currentSessionId, idx, removeCount);
    } else {
        const msg = session.messages[idx];
        if (msg && msg.versions && msg.versions.length > 0) {
            deleteAssistantMessageVersion(currentSessionId, idx);
            saveSessionsToStorage();
            renderChatArea();
            showToast('版本已删除');
            return;
        }
        removeSessionMessageRange(currentSessionId, idx, 1);
    }

    const updatedSession = getSessionById(currentSessionId);
    if (updatedSession && updatedSession.messages.length === 0) {
        patchSessionById(currentSessionId, { title: '新会话' });
    }

    saveSessionsToStorage();
    renderChatArea();
    showToast('消息已删除');
}

function switchVersion(spanEl, direction) {
    const nav = spanEl.closest('.version-nav');
    const idx = parseInt(nav.getAttribute('data-msg-idx'));
    if (isNaN(idx)) return;
    const session = sessions.find((item) => item.id === getCurrentId());
    if (!session) return;
    const msg = session.messages[idx];
    if (!msg || !msg.versions) return;
    shiftAssistantMessageVersion(getCurrentId(), idx, direction);
    saveSessionsToStorage();
    renderChatArea();
}

const COLLAPSE_THRESHOLD = 300;

function bindMessageContentInteractions(contentEl) {
    contentEl.querySelectorAll('a[href]').forEach((link) => {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
    });
    contentEl.querySelectorAll('.generated-images img').forEach((img) => {
        img.style.cursor = 'pointer';
        img.onclick = function() {
            previewGenImage(img.getAttribute('data-gen-src') || img.src);
        };
    });
}

function appendMessageDOM(role, content, thought = null, imageUrl = null, msgModel = null, msgIndex = null, msgPresetId = null, isHtml = false, genImages = null, genParams = null) {
    welcomeScreen.style.display = 'none';

    const blockDiv = document.createElement('div');
    blockDiv.className = `message-block ${role}-block`;

    if (role === 'assistant' && thought) {
        const thoughtDiv = document.createElement('details');
        thoughtDiv.className = 'thought-process';
        const summary = document.createElement('summary');
        summary.className = 'thought-summary';
        summary.innerHTML = `
            <span>思考过程</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>
        `;
        const thoughtContent = document.createElement('div');
        thoughtContent.className = 'thought-content';
        thoughtContent.textContent = thought;
        thoughtDiv.appendChild(summary);
        thoughtDiv.appendChild(thoughtContent);
        blockDiv.appendChild(thoughtDiv);
    }

    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${role}`;
    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    contentDiv.setAttribute('data-raw', content);
    if (msgIndex != null) contentDiv.setAttribute('data-index', msgIndex);
    if (role === 'assistant' && content) {
        let displayHtml = isHtml ? content : marked.parse(content).trim();
        if (isHtml && genImages && genImages.length > 0) {
            genImages.forEach((img, i) => {
                const dataUrl = 'data:' + (img.type || 'image/png') + ';base64,' + img.b64;
                const safeDataUrl = escapeHtml(dataUrl);
                displayHtml = displayHtml
                    .split('src=\"\" data-gen-idx=\"' + i + '\" data-gen-src=\"\"')
                    .join('src=\"' + safeDataUrl + '\" data-gen-idx=\"' + i + '\" data-gen-src=\"' + safeDataUrl + '\"');
            });
        }
        contentDiv.innerHTML = sanitizeMessageHtml(displayHtml);
        bindMessageContentInteractions(contentDiv);
    } else {
        contentDiv.textContent = content;
    }

    if (role === 'user' && content && content.length > COLLAPSE_THRESHOLD && msgIndex != null) {
        const wrapper = document.createElement('div');
        wrapper.className = 'collapse-wrapper collapsed';
        wrapper.appendChild(contentDiv);

        const toggleBtn = document.createElement('span');
        toggleBtn.className = 'collapse-toggle';
        const updateToggleLabel = () => {
            toggleBtn.textContent = wrapper.classList.contains('collapsed') ? '展开全文 ▼' : '收起 ▲';
        };
        updateToggleLabel();
        toggleBtn.onclick = () => {
            wrapper.classList.toggle('collapsed');
            updateToggleLabel();
        };

        msgDiv.appendChild(wrapper);
        msgDiv.appendChild(toggleBtn);
    } else {
        msgDiv.appendChild(contentDiv);
    }
    if (imageUrl) {
        const img = document.createElement('img');
        img.src = imageUrl;
        img.className = 'user-image';
        img.onclick = () => window.open(imageUrl, '_blank');
        msgDiv.appendChild(img);
    }
    blockDiv.appendChild(msgDiv);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'message-actions';
    if (role === 'user') {
        actionsDiv.innerHTML = `
            <svg onclick="editMessage(this)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="编辑"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
            <svg onclick="copyMessageText(this)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="复制"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
            <svg onclick="deleteMessage(this)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="删除"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        `;
    } else {
        const session = sessions.find((item) => item.id === getCurrentId());
        const fallbackPresetId = msgPresetId != null ? msgPresetId : session?.presetId;
        const msgPreset = fallbackPresetId != null ? paramPresets.find((preset) => preset.id === fallbackPresetId) : getActivePreset();
        const presetName = (!imageGenMode && msgPreset?.name) || '';
        const presetTagHtml = presetName ? `<span class="msg-preset-tag">${escapeHtml(presetName)}</span>` : '';
        const displayModel = msgModel || activeModel;
        const msgLogo = msgModel ? getLogoForModel(msgModel) : getActiveLogo();
        const msgLogoHtml = renderLogoHtml(msgLogo, true);
        const msg = session && msgIndex != null ? session.messages[msgIndex] : null;
        const versions = msg && msg.versions ? msg.versions : [];
        const dv = msg && msg.displayVersionIdx != null ? msg.displayVersionIdx : 0;
        const totalVersions = versions.length + 1;
        let versionNavHtml = '';
        if (totalVersions > 1) {
            const currentVer = totalVersions - dv;
            versionNavHtml = `<span class="version-nav" data-msg-idx="${msgIndex}" style="display:inline-flex;align-items:center;gap:3px;user-select:none;flex-shrink:0;">
                <span onclick="event.stopPropagation();switchVersion(this,1)" style="cursor:pointer;opacity:0.4;font-size:16px;transition:opacity 0.15s;line-height:1;font-weight:600;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='0.4'">◂</span>
                <span style="font-size:12px;color:var(--text-muted);">${currentVer}/${totalVersions}</span>
                <span onclick="event.stopPropagation();switchVersion(this,-1)" style="cursor:pointer;opacity:0.4;font-size:16px;transition:opacity 0.15s;line-height:1;font-weight:600;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='0.4'">▸</span>
            </span>`;
        }
        const delTitle = totalVersions > 1 ? '删除此版本' : '删除此回复';
        const copyBtn = isHtml ? '' : `<svg onclick="copyMessageText(this)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="复制"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`;
        const isFavd = isHtml && isGenMsgFavorited(msg);
        const favHeartSvg = isFavd
            ? `<svg onclick="favGenBlockImages(this)" width="14" height="14" viewBox="0 0 24 24" stroke="none" style="fill:#e74c3c;color:#e74c3c;cursor:pointer;" title="已收藏"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>`
            : `<svg onclick="favGenBlockImages(this)" width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" style="fill:none;" title="收藏图片"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>`;
        let genParamsHtml = '';
        if (isHtml && genParams) {
            const parts = [];
            parts.push(genParams.size);
            if (genParams.steps && genParams.steps !== 9) parts.push('步' + genParams.steps);
            if (genParams.guidance && genParams.guidance !== 1) parts.push('引导' + genParams.guidance);
            if (genParams.seed) parts.push('种' + genParams.seed);
            if (genParams.control) parts.push(genParams.control);
            parts.push('图尺' + genParams.imgScale);
            genParamsHtml = `<span class="msg-genparams-tag">${escapeHtml(parts.join(' · '))}</span>`;
        }
        const genExtraBtns = isHtml ? `
            <svg onclick="reuseGenMessage(this)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="复用参数"><path d="M17 2l4 4-4 4"></path><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><path d="M7 22l-4-4 4-4"></path><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>
            <svg onclick="downloadGenBlockImages(this)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="下载全部图片"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
            ${favHeartSvg}
        ` : '';
        actionsDiv.innerHTML = `
            <svg onclick="regenerateMessage(this)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="重新生成"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>
            ${copyBtn}
            <svg onclick="deleteMessage(this)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="${delTitle}"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            ${genExtraBtns}
            ${versionNavHtml}
            <span class="msg-model-tag" onclick="event.stopPropagation(); retryWithDropdown(this.closest('.message-block'))">${msgLogoHtml}${escapeHtml(displayModel)}</span>
            ${genParamsHtml}
            ${presetTagHtml}
        `;
    }
    blockDiv.appendChild(actionsDiv);

    chatInner.appendChild(blockDiv);
    requestAnimationFrame(() => {
        chatContainer.scrollTop = chatContainer.scrollHeight;
    });
    updateMessageAnchors();
    return contentDiv;
}
