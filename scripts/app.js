let toastTimeout;

function showToast(msg, options = {}) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    const viewModel = buildToastViewModel(msg, options);
    renderToastElement(toast, viewModel, viewModel.actionLabel && typeof options.onAction === 'function'
        ? () => {
            clearTimeout(toastTimeout);
            toast.classList.remove('show');
            options.onAction();
        }
        : null, document);

    toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
        toast.classList.remove('show');
    }, viewModel.duration);
}

const sidebar = document.getElementById('sidebar');
const showSidebarBtn = document.getElementById('showSidebarBtn');

function toggleSidebar() {
    const isMobile = window.innerWidth <= 768;
    sidebar.classList.toggle('hidden');
    const mobileOverlay = document.getElementById('sidebarMobileOverlay');

    if (isMobile) {
        if (sidebar.classList.contains('hidden')) {
            if (mobileOverlay) mobileOverlay.classList.remove('show');
        } else {
            if (mobileOverlay) mobileOverlay.classList.add('show');
        }
        return;
    }

    if (sidebar.classList.contains('hidden')) {
        showSidebarBtn.style.display = 'block';
        setTimeout(() => {
            showSidebarBtn.style.opacity = '1';
        }, 50);
    } else {
        showSidebarBtn.style.opacity = '0';
        setTimeout(() => {
            showSidebarBtn.style.display = 'none';
        }, 200);
    }
    if (mobileOverlay) mobileOverlay.classList.remove('show');
}

window.addEventListener('resize', () => {
    const mobileOverlay = document.getElementById('sidebarMobileOverlay');
    if (window.innerWidth > 768) {
        if (mobileOverlay) mobileOverlay.classList.remove('show');
        if (!sidebar.classList.contains('hidden')) {
            showSidebarBtn.style.opacity = '0';
            showSidebarBtn.style.display = 'none';
        }
    }
});

function copyMessageText(btnElement) {
    const block = btnElement.closest('.message-block');
    const contentEl = block.querySelector('.message-content');
    let content = contentEl.getAttribute('data-raw');

    if (!content) {
        const idx = parseInt(contentEl.getAttribute('data-index'));
        if (!isNaN(idx)) {
            const session = sessions.find((item) => item.id === getCurrentId());
            if (session && session.messages[idx]) {
                const msg = session.messages[idx];
                if (msg.isHtml && msg.genPrompt) {
                    content = msg.genPrompt;
                } else if (Array.isArray(msg.content)) {
                    content = msg.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n');
                } else {
                    content = msg.content;
                }
            }
        }
        if (!content) {
            content = contentEl.textContent;
        }
    }

    content = content.replace(/\n{3,}/g, '\n\n').trim();
    navigator.clipboard.writeText(content)
        .then(() => {
            showToast('已复制到剪贴板');
        })
        .catch(() => {
            showToast('复制失败，请重试');
        });
}

window.addEventListener('DOMContentLoaded', async () => {
    await loadProviders();
    updateModelDisplay();
    renderModelDropdown();
    await loadPresets();
    await loadGenTemplates();
    renderPresetTags();
    await loadSessionsFromStorage();
    await loadFavorites();
    loadImageGenMode();
    if (favMode) {
        renderSidebar();
        renderFavorites();
        return;
    }
    switchChat(getCurrentId());
});
