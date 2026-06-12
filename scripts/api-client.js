function createAuthHeaders(apiKey, hasJsonBody = false) {
    const headers = {};
    if (hasJsonBody) headers['Content-Type'] = 'application/json';
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    return headers;
}

async function parseErrorResponse(response, fallbackPrefix = 'HTTP') {
    const errText = await response.text().catch(() => '');
    throw new Error(extractApiErrorMessage(errText, response.status, fallbackPrefix));
}

async function requestJsonApi(url, options = {}) {
    const method = options.method || 'GET';
    const hasBody = options.body !== undefined;
    const response = await fetch(url, {
        method,
        headers: createAuthHeaders(options.apiKey, hasBody),
        body: hasBody ? JSON.stringify(options.body) : undefined
    });

    if (!response.ok) {
        await parseErrorResponse(response, options.errorPrefix || 'HTTP');
    }

    if (response.status === 204) return null;
    return response.json();
}

async function streamTextResponse(response, onDelta) {
    if (!response.body) throw new Error('响应不支持流式读取');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let full = '';
    let buf = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const payload = line.slice(6).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
                const delta = extractStreamDeltaText(JSON.parse(payload));
                if (!delta) continue;
                full += delta;
                if (onDelta) onDelta(full, delta);
            } catch (e) {}
        }
    }

    return full;
}

async function requestChatCompletion(options) {
    const url = normalizeApiUrl(options.apiUrl);
    if (!url) throw new Error('请先配置有效的 API URL');

    if (options.stream) {
        const response = await fetch(url, {
            method: 'POST',
            headers: createAuthHeaders(options.apiKey, true),
            body: JSON.stringify(options.body)
        });
        if (!response.ok) {
            await parseErrorResponse(response, 'HTTP 状态码');
        }
        const streamed = await streamTextResponse(response, options.onDelta);
        if (!streamed) throw new Error('未从响应中解析到文本内容');
        return streamed;
    }

    const data = await requestJsonApi(url, {
        method: 'POST',
        apiKey: options.apiKey,
        body: options.body,
        errorPrefix: 'HTTP 状态码'
    });
    const reply = extractChatReply(data);
    if (!reply) throw new Error('未从响应中解析到文本内容');
    return reply;
}

async function requestImageGeneration(options) {
    const baseUrl = getApiBaseUrl(options.apiUrl);
    if (!baseUrl) throw new Error('请先配置有效的 API URL');
    const data = await requestJsonApi(baseUrl + '/images/generations', {
        method: 'POST',
        apiKey: options.apiKey,
        body: options.body,
        errorPrefix: 'HTTP'
    });
    return extractGeneratedImageEntries(data);
}

async function requestModelList(options) {
    const baseUrl = getApiBaseUrl(options.apiUrl);
    if (!baseUrl) throw new Error('请先填写 API URL');
    const data = await requestJsonApi(baseUrl + '/models', {
        method: 'GET',
        apiKey: options.apiKey,
        errorPrefix: 'HTTP'
    });
    return extractModelEntries(data);
}
