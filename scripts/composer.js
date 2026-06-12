var pendingFile = null;
var genControlImage = null;
var userInput = document.getElementById('userInput');
var sendBtn = document.getElementById('sendBtn');

function handleFileSelected(input) {
    if (input.files && input.files[0]) {
        const file = input.files[0];
        if (!file.type.startsWith('image/')) {
            showToast('仅支持图片文件');
            input.value = '';
            return;
        }
        const reader = new FileReader();
        reader.onload = (event) => {
            pendingFile = { base64: event.target.result, name: file.name };
            document.getElementById('imagePreviewThumb').src = event.target.result;
            document.getElementById('imagePreviewName').textContent = file.name;
            document.getElementById('imagePreviewArea').style.display = 'flex';
        };
        reader.readAsDataURL(file);
        input.value = '';
    }
}

function clearImagePreview() {
    pendingFile = null;
    document.getElementById('imagePreviewArea').style.display = 'none';
    document.getElementById('imagePreviewThumb').src = '';
}

function handleGenControlFile(input) {
    if (input.files && input.files[0]) {
        const file = input.files[0];
        if (!file.type.startsWith('image/')) {
            showToast('仅支持图片文件');
            input.value = '';
            return;
        }
        const reader = new FileReader();
        reader.onload = (event) => {
            genControlImage = { base64: event.target.result, name: file.name };
            document.getElementById('genControlPreviewImg').src = event.target.result;
            document.getElementById('genControlPreviewName').textContent = file.name;
            document.getElementById('genControlPreview').style.display = 'flex';
        };
        reader.readAsDataURL(file);
        input.value = '';
    }
}

function clearGenControlImage() {
    genControlImage = null;
    document.getElementById('genControlPreview').style.display = 'none';
    document.getElementById('genControlPreviewImg').src = '';
    document.getElementById('genControlFileInput').value = '';
}

userInput.addEventListener('input', function() {
    this.style.height = '24px';
    const scrollHeight = this.scrollHeight;
    this.style.height = (scrollHeight > 150 ? 150 : scrollHeight) + 'px';
    if (scrollHeight > 150) this.style.overflowY = 'auto';
    else this.style.overflowY = 'hidden';
});

userInput.addEventListener('keydown', function(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
    }
});

document.addEventListener('keydown', function(event) {
    if (event.key === 'Escape') closeImgLightbox();
});

async function fetchAIResponse() {
    const provider = getActiveProvider();
    if (!provider) {
        sendBtn.disabled = false;
        return;
    }

    const currentSessionId = getCurrentId();
    const currentSession = getSessionById(currentSessionId);
    sendBtn.disabled = true;

    const preset = getActivePreset();
    const fakeThought = 'Thinking about your request...';
    const msgIdx = currentSession.messages.length;
    const aiMessageElement = appendMessageDOM('assistant', '正在思考...', fakeThought, null, null, msgIdx);

    try {
        let messages = [...currentSession.messages];
        if (preset && preset.systemPrompt) {
            messages = [{ role: 'system', content: preset.systemPrompt }, ...messages];
        }
        const useStream = preset ? preset.stream : false;
        const body = {
            model: activeModel,
            messages: messages,
            stream: useStream,
            temperature: preset ? preset.temperature : 0.7,
            top_p: preset ? preset.top_p : 1,
            frequency_penalty: preset ? preset.frequency_penalty : 0,
            presence_penalty: preset ? preset.presence_penalty : 0
        };
        const aiReply = await requestChatCompletion({
            apiUrl: provider.apiUrl,
            apiKey: provider.apiKey,
            body,
            stream: useStream,
            onDelta: (full) => {
                aiMessageElement.style.whiteSpace = 'pre-wrap';
                aiMessageElement.textContent = full;
                requestAnimationFrame(() => {
                    chatContainer.scrollTop = chatContainer.scrollHeight;
                });
            }
        });
        appendSessionMessage(currentSessionId, { role: 'assistant', content: aiReply, thought: fakeThought, model: activeModel, presetId: activePresetId });
        if (pendingVersions !== null) {
            patchLastSessionMessage(currentSessionId, { versions: pendingVersions });
            pendingVersions = null;
        }
        saveSessionsToStorage();
        renderChatArea();
    } catch (error) {
        const msg = error.message || '';
        if (msg.toLowerCase().includes('image') || msg.includes('图片')) {
            let filtered = false;
            mapSessionMessages(currentSessionId, (message) => {
                if (message.role !== 'user' || !Array.isArray(message.content)) return message;
                const textOnly = message.content.filter((part) => part.type === 'text');
                filtered = true;
                if (textOnly.length === 1) return { ...message, content: textOnly[0].text };
                if (textOnly.length === 0) return { ...message, content: '' };
                return { ...message, content: textOnly };
            });
            if (filtered) {
                saveSessionsToStorage();
                appendSessionMessage(currentSessionId, { role: 'assistant', content: '⚠️ 该模型不支持图片输入，已自动转为纯文字发送', presetId: activePresetId });
                saveSessionsToStorage();
                renderChatArea();
                setTimeout(() => fetchAIResponse(), 100);
            } else {
                appendSessionMessage(currentSessionId, { role: 'assistant', content: '该模型不支持图片输入，请移除图片或切换到支持多模态的模型后重试。', presetId: activePresetId });
                pendingVersions = null;
                saveSessionsToStorage();
                renderChatArea();
            }
        } else {
            appendSessionMessage(currentSessionId, { role: 'assistant', content: `请求失败: ${msg}`, presetId: activePresetId });
            pendingVersions = null;
            saveSessionsToStorage();
            renderChatArea();
        }
    } finally {
        sendBtn.disabled = false;
        requestAnimationFrame(() => {
            chatContainer.scrollTop = chatContainer.scrollHeight;
        });
    }
}

function sendMessage() {
    if (favMode) return;
    const text = userInput.value.trim();

    if (imageGenMode) {
        if (!text) return;
        sendImageGeneration(text);
        return;
    }

    const hasImage = pendingFile != null;
    if (!text && !hasImage) return;

    const provider = getActiveProvider();
    if (!provider || !provider.apiUrl || !provider.apiKey || !activeModel) {
        showToast('请配置 API 参数！');
        openSettings();
        return;
    }

    const currentSessionId = getCurrentId();
    const currentSession = getSessionById(currentSessionId);
    patchSessionById(currentSessionId, { type: 'chat' });
    if (currentSession.messages.length === 0) {
        patchSessionById(currentSessionId, { title: text.length > 12 ? text.substring(0, 12) + '...' : text || '图片消息' });
        renderSidebar();
    }

    let content;
    let displayText;
    let imageForDisplay = null;
    if (hasImage) {
        const imageContent = { type: 'image_url', image_url: { url: pendingFile.base64 } };
        content = text ? [{ type: 'text', text: text }, imageContent] : [imageContent];
        displayText = text || '图片';
        imageForDisplay = pendingFile.base64;
    } else {
        content = text;
        displayText = text;
    }

    appendMessageDOM('user', displayText, null, imageForDisplay, null, currentSession.messages.length);
    appendSessionMessage(currentSessionId, { role: 'user', content: content });
    saveSessionsToStorage();

    clearImagePreview();
    userInput.value = '';
    userInput.style.height = '24px';

    fetchAIResponse();
}

async function sendImageGeneration(prompt, skipUserMsg = false) {
    saveGenSettings();
    const provider = getActiveProvider();
    if (!provider || !provider.apiUrl || !provider.apiKey || !activeModel) {
        showToast('请配置 API 参数！');
        openSettings();
        return;
    }

    const currentSessionId = getCurrentId();
    const currentSession = getSessionById(currentSessionId);
    patchSessionById(currentSessionId, { type: 'gen' });
    if (!skipUserMsg && currentSession.messages.length === 0) {
        patchSessionById(currentSessionId, { title: prompt.length > 12 ? prompt.substring(0, 12) + '...' : prompt || '生图' });
        renderSidebar();
    }

    if (!skipUserMsg) {
        appendMessageDOM('user', `🎨 ${prompt}`, null, null, null, currentSession.messages.length);
        appendSessionMessage(currentSessionId, { role: 'user', content: prompt });
        saveSessionsToStorage();
    }

    userInput.value = '';
    userInput.style.height = '24px';
    sendBtn.disabled = true;

    const msgIdx = currentSession.messages.length;
    const aiMsgEl = appendMessageDOM('assistant', '🎨 正在生成图片...', null, null, null, msgIdx);

    try {
        const seedVal = parseInt(document.getElementById('genSeed').value) || 0;
        const body = {
            model: activeModel,
            prompt: prompt,
            num_images_per_prompt: 1,
            negative_prompt: document.getElementById('genNegativePrompt').value.trim() || undefined,
            num_inference_steps: parseInt(document.getElementById('genSteps').value) || 9,
            guidance_scale: parseFloat(document.getElementById('genGuidanceScale').value) || 1,
            image_scale: parseFloat(document.getElementById('genImageScale').value) || 1,
            size: getGenSize()
        };
        if (seedVal !== 0) body.seed = seedVal;

        const controlMode = document.getElementById('genControlMode').value;
        if (controlMode) {
            body.control_mode = controlMode;
            body.control_context_scale = parseFloat(document.getElementById('genControlScale').value) || 0.75;
            if (genControlImage) {
                body.control_image = genControlImage.base64;
            }
        }

        const genImages = [];
        let resultHtml = '';
        const imageEntries = await requestImageGeneration({
            apiUrl: provider.apiUrl,
            apiKey: provider.apiKey,
            body
        });
        if (imageEntries.length > 0) {
            for (let i = 0; i < imageEntries.length; i++) {
                const imgData = imageEntries[i];
                if (imgData.url) {
                    const url = imgData.url;
                    const previewArg = JSON.stringify(url);
                    const safeUrl = escapeHtml(url);
                    resultHtml += `<div style="position:relative;display:inline-block;margin:4px;">
                        <img src="${safeUrl}" data-gen-src="${safeUrl}" onclick='previewGenImage(${previewArg})'
                            style="max-width:280px;max-height:280px;border-radius:12px;cursor:pointer;border:1px solid var(--border-color);"
                            onerror="this.style.display='none';">
                    </div>`;
                } else if (imgData.b64) {
                    const idx = genImages.length;
                    genImages.push({ b64: imgData.b64, type: imgData.type || 'image/png' });
                    resultHtml += `<div style="position:relative;display:inline-block;margin:4px;">
                        <img src="" data-gen-idx="${idx}" data-gen-src="" onclick="previewGenImage(this.src)"
                            style="max-width:280px;max-height:280px;border-radius:12px;cursor:pointer;border:1px solid var(--border-color);">
                    </div>`;
                }
            }
            if (resultHtml) {
                resultHtml = '<div class="generated-images">' + resultHtml + '</div>';
            } else {
                resultHtml = '⚠️ 已生成但无法显示图片';
            }
        } else {
            resultHtml = '⚠️ 未能生成图片，请检查参数后重试';
        }

        const genParams = {
            size: getGenSize(),
            steps: parseInt(document.getElementById('genSteps').value) || 9,
            guidance: parseFloat(document.getElementById('genGuidanceScale').value) || 1,
            imgScale: parseFloat(document.getElementById('genImageScale').value) || 1,
            seed: seedVal,
            negative: document.getElementById('genNegativePrompt').value.trim() || '',
            control: document.getElementById('genControlMode').value || '',
            controlScale: document.getElementById('genControlScale').value || ''
        };
        const msgData = {
            role: 'assistant',
            content: `<div>🎨 <strong>${escapeHtml(prompt)}</strong></div>${resultHtml}`,
            model: activeModel,
            genPrompt: prompt,
            genParams: genParams,
            isHtml: true
        };
        if (genImages.length > 0) msgData.images = genImages;
        appendSessionMessage(currentSessionId, msgData);
        if (pendingVersions !== null) {
            patchLastSessionMessage(currentSessionId, { versions: pendingVersions });
            pendingVersions = null;
        }
        saveSessionsToStorage();
        renderChatArea();
        clearGenControlImage();
    } catch (error) {
        aiMsgEl.textContent = `生图失败: ${error.message || '未知错误'}`;
        appendSessionMessage(currentSessionId, { role: 'assistant', content: aiMsgEl.textContent });
        saveSessionsToStorage();
        renderChatArea();
    } finally {
        sendBtn.disabled = false;
        requestAnimationFrame(() => {
            chatContainer.scrollTop = chatContainer.scrollHeight;
        });
    }
}

function previewGenImage(src) {
    if (!isSafeRenderedUrl(src, true)) {
        showToast('图片地址无效');
        return;
    }
    document.getElementById('imgLightboxImg').src = src;
    document.getElementById('imgLightbox').classList.add('show');
}

function closeImgLightbox() {
    document.getElementById('imgLightbox').classList.remove('show');
    document.getElementById('imgLightboxImg').src = '';
}

function downloadGenImageFromSrc(src) {
    if (!isSafeRenderedUrl(src, true)) {
        showToast('图片地址无效');
        return;
    }
    const a = document.createElement('a');
    a.href = src;
    a.download = 'generated-image.png';
    a.click();
}
