function reuseGenMessage(btnEl) {
    const block = btnEl.closest('.message-block');
    const contentEl = block ? block.querySelector('.message-content') : null;
    const msgIdx = contentEl ? parseInt(contentEl.getAttribute('data-index')) : NaN;
    if (isNaN(msgIdx)) return;
    const session = sessions.find((item) => item.id === getCurrentId());
    if (!session || !session.messages[msgIdx]) return;

    const msg = session.messages[msgIdx];
    const displayData = getDisplayedAssistantMessageData(msg);
    if (!displayData.isHtml) {
        showToast('该消息不是生图结果');
        return;
    }

    setMode('gen');

    const gp = displayData.genParams || {};
    const settings = {
        np: gp.negative || '',
        steps: gp.steps != null ? String(gp.steps) : undefined,
        seed: gp.seed ? String(gp.seed) : '',
        guidance: gp.guidance != null ? String(gp.guidance) : undefined,
        imgScale: gp.imgScale != null ? String(gp.imgScale) : undefined,
        size: gp.size || undefined,
        ctrl: gp.control || '',
        ctrlScale: gp.controlScale != null ? String(gp.controlScale) : undefined
    };

    if (gp.size && /^\d+x\d+$/i.test(gp.size)) {
        const matchedPreset = ['1024x1024', '1024x768', '768x1024', '1024x576', '576x1024'].includes(gp.size)
            ? gp.size
            : 'custom';
        settings.size = matchedPreset;
        if (matchedPreset === 'custom') {
            const [w, h] = gp.size.split('x');
            settings.w = w;
            settings.h = h;
        }
    }

    applyGenSettings(settings);

    const prompt = displayData.genPrompt || '';
    if (prompt) userInput.value = prompt;
    userInput.style.height = '24px';
    userInput.style.height = Math.min(userInput.scrollHeight, 220) + 'px';
    userInput.focus();

    if (gp.control) {
        showToast('已回填参数，控制模式需要重新上传参考图');
    } else {
        showToast('已回填提示词和生图参数');
    }
}

function downloadGenImage(b64Data, index) {
    const a = document.createElement('a');
    a.href = 'data:image/png;base64,' + b64Data;
    a.download = `generated-image-${index}.png`;
    a.click();
}

function downloadGenBlockImages(btnEl) {
    const block = btnEl.closest('.message-block');
    const imgs = block.querySelectorAll('.generated-images img, .message-content img');
    if (imgs.length === 0) {
        showToast('没有可下载的图片');
        return;
    }
    imgs.forEach((img, i) => {
        setTimeout(() => {
            const src = img.getAttribute('data-gen-src') || img.src;
            if (src) downloadGenImageFromSrc(src);
        }, i * 200);
    });
    showToast(`正在下载 ${imgs.length} 张图片`);
}

function favGenBlockImages(btnEl) {
    const block = btnEl.closest('.message-block');
    const contentEl = block.querySelector('.message-content');
    const msgIdx = parseInt(contentEl.getAttribute('data-index'));
    if (isNaN(msgIdx)) return;
    const session = sessions.find((item) => item.id === getCurrentId());
    if (!session) return;
    const msg = session.messages[msgIdx];
    if (!msg) return;
    const prompt = msg.genPrompt || '';
    const imgs = block.querySelectorAll('.generated-images img, .message-content img');
    let count = 0;
    imgs.forEach((img) => {
        let src = img.getAttribute('data-gen-src') || img.src;
        if (!src || src === 'null' || src === 'undefined') return;
        const dataIdx = parseInt(img.getAttribute('data-gen-idx'));
        if (!isNaN(dataIdx) && msg.images && msg.images[dataIdx]) {
            const gi = msg.images[dataIdx];
            src = 'data:' + (gi.type || 'image/png') + ';base64,' + gi.b64;
        }
        addFavorite(src, prompt, 'gen');
        count++;
    });
    if (count > 0) {
        btnEl.style.fill = '#e74c3c';
        btnEl.removeAttribute('stroke');
        btnEl.style.stroke = 'none';
        btnEl.style.color = '#e74c3c';
    }
}

function isGenMsgFavorited(msg) {
    if (!msg || !msg.genPrompt) return false;
    const prompt = msg.genPrompt;
    if (msg.images && msg.images.length > 0) {
        return msg.images.some((gi) => {
            const src = 'data:' + (gi.type || 'image/png') + ';base64,' + gi.b64;
            return favorites.some((fav) => fav.imageSrc === src && fav.prompt === prompt);
        });
    }
    const html = typeof msg.content === 'string' ? msg.content : '';
    const urlMatches = html.match(/src="([^"]+)"/g);
    if (urlMatches) {
        return urlMatches.some((match) => {
            const src = match.replace(/^src="/, '').replace(/"$/, '');
            return favorites.some((fav) => fav.imageSrc === src && fav.prompt === prompt);
        });
    }
    return favorites.some((fav) => fav.prompt === prompt);
}
