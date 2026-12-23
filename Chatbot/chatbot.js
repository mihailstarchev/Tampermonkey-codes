// ==UserScript==
// @name         Floating AI Chatbot Assistant (Vision + Auto Model Fallback)
// @namespace    http://tampermonkey.net/
// @version      2.1
// @description  Bottom-right floating AI chatbot with spacious drag-and-drop model priority UI, lab/oklch color sanitization, switchable capture engines, and clipboard sync
// @author       You
// @match        *://*/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @require      https://cdn.jsdelivr.net/npm/html2canvas-pro@1.6.7/dist/html2canvas-pro.min.js
// @connect      generativelanguage.googleapis.com
// @connect      api.openai.com
// @connect      openrouter.ai
// @connect      *
// ==/UserScript==

(function() {
    'use strict';

    // --- Default Working Models (Gemini 4 Hydrogen First) ---
    const DEFAULT_MODELS = [
        'gemini-4-hydrogen',
        'gemini-3-flash-preview',
        'gemini-3.1-flash-lite-preview',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-3.1-pro-preview',
        'gemma-3-27b-it'
    ];

    const PRESET_MODELS = [
        { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Flagship Reasoning & Vision)' },
        { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview (Fast Reasoning & Vision)' },
        { id: 'gemini-3.1-flash-lite-preview', label: 'Gemini 3.1 Flash-Lite Preview (Lightweight Vision)' },
        { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview (Heavy Reasoning)' },
        { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Stable High-Quota Vision)' },
        { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite (Stable Fast Backup)' },
        { id: 'gemma-3-27b-it', label: 'Gemma 3 27B (Text-Only Open Model)' }
    ];

    const DEFAULT_SETTINGS = {
        apiKey: '',
        apiHost: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        modelList: [...DEFAULT_MODELS],
        captureMode: 'dom', // 'dom' | 'native' | 'manual'
        copySnipToClipboard: true,
        autoSendSnip: false,
        systemPrompt: 'You are a helpful personal AI assistant available on any web page. You have vision capabilities and can analyze screenshots, selected regions, and images provided by the user.'
    };

    let savedList = GM_getValue('modelList', null);
    if (!Array.isArray(savedList) || savedList.length === 0) {
        savedList = [...DEFAULT_SETTINGS.modelList];
        GM_setValue('modelList', savedList);
    } else {
        savedList = savedList.filter(m => m !== 'gemini-2.5-pro');
        if (!savedList.includes('gemini-4-hydrogen')) {
            savedList.unshift('gemini-4-hydrogen');
        }
        GM_setValue('modelList', savedList);
    }

    let settings = {
        apiKey: GM_getValue('apiKey', DEFAULT_SETTINGS.apiKey),
        apiHost: GM_getValue('apiHost', DEFAULT_SETTINGS.apiHost),
        modelList: savedList,
        captureMode: GM_getValue('captureMode', DEFAULT_SETTINGS.captureMode),
        copySnipToClipboard: GM_getValue('copySnipToClipboard', DEFAULT_SETTINGS.copySnipToClipboard),
        autoSendSnip: GM_getValue('autoSendSnip', DEFAULT_SETTINGS.autoSendSnip),
        systemPrompt: GM_getValue('systemPrompt', DEFAULT_SETTINGS.systemPrompt)
    };

    let draftModelList = [...settings.modelList];
    let draggedModelIndex = null;

    let chatHistory = [
        { role: 'system', content: settings.systemPrompt }
    ];

    let pendingImage = null;
    let isProcessingImage = false;
    let pendingAutoSend = false;
    let nativeFrameCanvas = null;

    const imageDataCache = new Map();
    const sanitizedCssCache = new Map();
    const resolvedColorCache = new Map();

    // --- Native Browser Color Converter (lab/oklch/lch/oklab -> rgba/hex) ---
    const colorConverterCanvas = document.createElement('canvas');
    colorConverterCanvas.width = 1;
    colorConverterCanvas.height = 1;
    const colorConverterCtx = colorConverterCanvas.getContext('2d');

    const UNSUPPORTED_COLOR_FNS = ['oklch(', 'oklab(', 'lch(', 'lab(', 'color-mix(', 'color('];

    function cssColorToRgba(expr) {
        if (resolvedColorCache.has(expr)) return resolvedColorCache.get(expr);

        colorConverterCtx.fillStyle = 'rgba(0, 0, 0, 0)';
        colorConverterCtx.fillStyle = expr;
        const pass1 = colorConverterCtx.fillStyle;

        colorConverterCtx.fillStyle = 'rgba(1, 2, 3, 0.4)';
        colorConverterCtx.fillStyle = expr;
        const pass2 = colorConverterCtx.fillStyle;

        const resolved = (pass1 === pass2) ? pass1 : 'rgba(128, 128, 128, 1)';
        resolvedColorCache.set(expr, resolved);
        return resolved;
    }

    function sanitizeCssText(cssText) {
        if (!cssText) return cssText;
        const lower = cssText.toLowerCase();
        if (!UNSUPPORTED_COLOR_FNS.some(fn => lower.includes(fn))) {
            return cssText;
        }

        let out = '';
        let i = 0;
        while (i < cssText.length) {
            let matchedFn = null;
            for (const fn of UNSUPPORTED_COLOR_FNS) {
                if (lower.startsWith(fn, i)) {
                    const prevChar = i > 0 ? lower[i - 1] : '';
                    if (!/[a-z0-9_-]/.test(prevChar)) {
                        matchedFn = fn;
                        break;
                    }
                }
            }

            if (matchedFn) {
                let depth = 0;
                let j = i + matchedFn.length - 1;
                while (j < cssText.length) {
                    if (cssText[j] === '(') depth++;
                    else if (cssText[j] === ')') {
                        depth--;
                        if (depth === 0) {
                            j++;
                            break;
                        }
                    }
                    j++;
                }
                const fullExpr = cssText.slice(i, j);
                out += cssColorToRgba(fullExpr);
                i = j;
            } else {
                out += cssText[i];
                i++;
            }
        }
        return out;
    }

    function fetchStylesheetText(url) {
        if (!url || !url.startsWith('http')) return Promise.resolve(null);
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                timeout: 4000,
                onload: (res) => resolve(res.status === 200 ? res.responseText : null),
                onerror: () => resolve(null),
                ontimeout: () => resolve(null)
            });
        });
    }

    async function prepareSanitizedStylesheets() {
        const tasks = [];
        for (const sheet of Array.from(document.styleSheets)) {
            const href = sheet.href;
            if (!href || sanitizedCssCache.has(href)) continue;

            try {
                const rules = sheet.cssRules;
                if (rules) {
                    const rawCss = Array.from(rules).map(r => r.cssText).join('\n');
                    sanitizedCssCache.set(href, sanitizeCssText(rawCss));
                    continue;
                }
            } catch (e) {
                // Cross-origin stylesheet fetched below
            }

            tasks.push(
                fetchStylesheetText(href).then(rawCss => {
                    if (rawCss !== null) {
                        sanitizedCssCache.set(href, sanitizeCssText(rawCss));
                    }
                })
            );
        }
        if (tasks.length > 0) {
            await Promise.all(tasks);
        }
    }

    function sanitizeClonedDocumentColors(clonedDoc) {
        clonedDoc.querySelectorAll('link[rel="stylesheet"]').forEach(linkEl => {
            const href = linkEl.href;
            if (href && sanitizedCssCache.has(href)) {
                const styleEl = clonedDoc.createElement('style');
                styleEl.textContent = sanitizedCssCache.get(href);
                linkEl.replaceWith(styleEl);
            }
        });

        clonedDoc.querySelectorAll('style').forEach(styleEl => {
            if (styleEl.textContent) {
                styleEl.textContent = sanitizeCssText(styleEl.textContent);
            }
        });

        try {
            if (document.adoptedStyleSheets && document.adoptedStyleSheets.length > 0) {
                const adoptedCss = Array.from(document.adoptedStyleSheets)
                    .map(s => Array.from(s.cssRules || []).map(r => r.cssText).join('\n'))
                    .join('\n');
                if (adoptedCss) {
                    const styleEl = clonedDoc.createElement('style');
                    styleEl.textContent = sanitizeCssText(adoptedCss);
                    clonedDoc.head.appendChild(styleEl);
                }
                if ('adoptedStyleSheets' in clonedDoc) {
                    clonedDoc.adoptedStyleSheets = [];
                }
            }
        } catch (e) {}

        clonedDoc.querySelectorAll('[style]').forEach(el => {
            const rawStyle = el.getAttribute('style');
            if (rawStyle) {
                const cleanStyle = sanitizeCssText(rawStyle);
                if (cleanStyle !== rawStyle) {
                    el.setAttribute('style', cleanStyle);
                }
            }
        });

        clonedDoc.querySelectorAll('[fill], [stroke], [stop-color]').forEach(el => {
            ['fill', 'stroke', 'stop-color'].forEach(attr => {
                const val = el.getAttribute(attr);
                if (val) {
                    const cleanVal = sanitizeCssText(val);
                    if (cleanVal !== val) {
                        el.setAttribute(attr, cleanVal);
                    }
                }
            });
        });
    }

    // --- Inject CSS Styles ---
    const style = document.createElement('style');
    style.innerHTML = `
        #ai-chat-launcher {
            position: fixed;
            bottom: 20px;
            right: 20px;
            width: 50px;
            height: 50px;
            border-radius: 50%;
            background: #2563eb;
            color: white;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25);
            z-index: 999998;
            font-size: 22px;
            transition: transform 0.2s ease, background 0.2s;
            user-select: none;
        }
        #ai-chat-launcher:hover {
            transform: scale(1.08);
            background: #1d4ed8;
        }
        #ai-chat-box {
            position: fixed;
            bottom: 80px;
            right: 20px;
            width: 410px;
            height: 580px;
            background: #ffffff;
            border-radius: 12px;
            box-shadow: 0 8px 24px rgba(0,0,0,0.2);
            z-index: 999999;
            display: none;
            flex-direction: column;
            overflow: hidden;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            border: 1px solid #e5e7eb;
        }
        .ai-chat-header {
            background: #2563eb;
            color: white;
            padding: 12px 16px;
            font-weight: 600;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 14px;
            flex-shrink: 0;
        }
        .ai-chat-header-actions span {
            cursor: pointer;
            margin-left: 10px;
            opacity: 0.85;
            transition: opacity 0.2s;
        }
        .ai-chat-header-actions span:hover { opacity: 1; }
        .ai-chat-body {
            flex: 1;
            padding: 12px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 10px;
            background: #f9fafb;
        }
        .ai-msg {
            max-width: 86%;
            padding: 8px 12px;
            border-radius: 10px;
            font-size: 13px;
            line-height: 1.45;
            word-break: break-word;
            white-space: pre-wrap;
        }
        .ai-msg-user {
            align-self: flex-end;
            background: #2563eb;
            color: white;
            border-bottom-right-radius: 2px;
        }
        .ai-msg-bot {
            align-self: flex-start;
            background: #e5e7eb;
            color: #1f2937;
            border-bottom-left-radius: 2px;
        }
        .ai-msg img {
            max-width: 100%;
            border-radius: 6px;
            margin-top: 6px;
            display: block;
        }
        .ai-model-badge {
            display: block;
            margin-top: 6px;
            padding-top: 4px;
            border-top: 1px solid rgba(0,0,0,0.08);
            font-size: 10px;
            color: #6b7280;
            font-weight: 500;
        }
        .ai-error-log {
            margin-top: 6px;
            padding: 6px 8px;
            background: #1f2937;
            color: #f9fafb;
            border-radius: 6px;
            font-family: monospace;
            font-size: 11px;
            max-height: 160px;
            overflow-y: auto;
            white-space: pre-wrap;
            word-break: break-all;
        }
        /* Image Preview Bar */
        #ai-img-preview-container {
            padding: 6px 12px;
            background: #eff6ff;
            border-top: 1px solid #dbeafe;
            display: none;
            align-items: center;
            gap: 8px;
            font-size: 12px;
            color: #1e40af;
        }
        #ai-img-preview-container img {
            width: 32px;
            height: 32px;
            object-fit: cover;
            border-radius: 4px;
            border: 1px solid #93c5fd;
        }
        .ai-spinner {
            width: 16px;
            height: 16px;
            border: 2px solid #93c5fd;
            border-top: 2px solid #2563eb;
            border-radius: 50%;
            animation: spin 0.8s linear infinite;
            display: inline-block;
        }
        @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
        }
        #ai-btn-remove-img {
            margin-left: auto;
            cursor: pointer;
            font-weight: bold;
            color: #ef4444;
        }
        .ai-chat-footer {
            padding: 10px;
            display: flex;
            gap: 6px;
            background: #ffffff;
            border-top: 1px solid #e5e7eb;
            align-items: center;
        }
        .ai-chat-footer input {
            flex: 1;
            padding: 8px 12px;
            border: 1px solid #d1d5db;
            border-radius: 20px;
            outline: none;
            font-size: 13px;
        }
        .ai-chat-footer input:focus { border-color: #2563eb; }
        .ai-chat-footer button {
            background: #2563eb;
            color: white;
            border: none;
            padding: 8px 12px;
            border-radius: 20px;
            cursor: pointer;
            font-size: 13px;
            font-weight: 500;
        }
        .ai-chat-footer button:hover { background: #1d4ed8; }
        .ai-icon-btn {
            background: #f3f4f6 !important;
            color: #374151 !important;
            border: 1px solid #d1d5db !important;
            border-radius: 50% !important;
            width: 32px;
            height: 32px;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 0 !important;
            font-size: 14px !important;
            flex-shrink: 0;
        }
        .ai-icon-btn:hover { background: #e5e7eb !important; }

        /* Snipper Overlay Canvas Elements */
        #ai-snipper-overlay {
            position: fixed;
            top: 0; left: 0; width: 100vw; height: 100vh;
            background: rgba(0, 0, 0, 0.35);
            z-index: 10000000;
            cursor: crosshair;
            display: none;
            user-select: none;
        }
        #ai-snipper-box {
            position: absolute;
            border: 2px dashed #2563eb;
            background: rgba(37, 99, 235, 0.15);
            display: none;
            pointer-events: none;
        }
        #ai-snipper-hint {
            position: fixed;
            top: 20px;
            left: 50%;
            transform: translateX(-50%);
            background: #1e293b;
            color: #ffffff;
            padding: 10px 20px;
            border-radius: 30px;
            font-family: sans-serif;
            font-size: 14px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            pointer-events: none;
            z-index: 10000001;
        }

        /* Settings Modal Overlay (Spacious Layout + Pinned Header/Footer) */
        #ai-settings-modal {
            position: absolute;
            top: 0; left: 0; right: 0; bottom: 0;
            background: #ffffff;
            z-index: 1000000;
            display: none;
            flex-direction: column;
            font-size: 12.5px;
            color: #374151;
        }
        .ai-settings-header {
            padding: 12px 16px;
            border-bottom: 1px solid #e5e7eb;
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: #ffffff;
            flex-shrink: 0;
        }
        .ai-settings-scroll {
            flex: 1;
            overflow-y: auto;
            padding: 12px 16px 20px 16px;
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .ai-settings-footer {
            padding: 10px 16px;
            border-top: 1px solid #e5e7eb;
            background: #f9fafb;
            display: flex;
            justify-content: flex-end;
            gap: 8px;
            flex-shrink: 0;
        }
        #ai-settings-modal label.ai-field-label {
            font-weight: 600;
            color: #111827;
            display: block;
            margin-bottom: 4px;
        }
        #ai-settings-modal input[type="text"],
        #ai-settings-modal input[type="password"],
        #ai-settings-modal select {
            width: 100%;
            box-sizing: border-box;
            padding: 7px 10px;
            border: 1px solid #d1d5db;
            border-radius: 6px;
            font-size: 12px;
            background: #fff;
            color: #111827;
        }
        .ai-toggle-group {
            display: flex;
            flex-direction: column;
            gap: 7px;
            background: #f9fafb;
            border: 1px solid #e5e7eb;
            border-radius: 8px;
            padding: 9px 10px;
        }
        .ai-toggle-row {
            display: flex;
            align-items: center;
            gap: 8px;
            cursor: pointer;
            font-size: 12px;
            color: #1f2937;
            user-select: none;
        }
        .ai-toggle-row input[type="checkbox"] {
            width: 15px;
            height: 15px;
            accent-color: #2563eb;
            cursor: pointer;
            margin: 0;
            flex-shrink: 0;
        }

        /* Spacious Priority Model List UI (Drag & Drop + Large Controls) */
        .ai-model-section {
            background: #f8fafc;
            border: 1px solid #cbd5e1;
            border-radius: 10px;
            padding: 10px;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .ai-model-list-box {
            display: flex;
            flex-direction: column;
            gap: 6px;
        }
        .ai-model-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 7px 9px;
            gap: 8px;
            cursor: grab;
            transition: border-color 0.15s, background 0.15s, transform 0.1s;
        }
        .ai-model-row:hover {
            border-color: #93c5fd;
        }
        .ai-model-row.dragging {
            opacity: 0.45;
            cursor: grabbing;
        }
        .ai-model-row.drag-over {
            border: 2px dashed #2563eb;
            background: #eff6ff;
        }
        .ai-drag-handle {
            color: #94a3b8;
            font-size: 13px;
            letter-spacing: -1px;
            user-select: none;
            flex-shrink: 0;
        }
        .ai-model-rank {
            font-size: 10.5px;
            font-weight: 700;
            padding: 2px 6px;
            border-radius: 5px;
            background: #dbeafe;
            color: #1d4ed8;
            flex-shrink: 0;
        }
        .ai-model-rank.fallback {
            background: #f1f5f9;
            color: #475569;
        }
        .ai-model-name {
            flex: 1;
            font-family: monospace;
            font-size: 12px;
            color: #0f172a;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .ai-model-controls {
            display: flex;
            gap: 4px;
            flex-shrink: 0;
        }
        .ai-mini-btn {
            border: 1px solid #cbd5e1;
            background: #f8fafc;
            color: #334155;
            border-radius: 6px;
            width: 26px;
            height: 26px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 0;
        }
        .ai-mini-btn:hover:not(:disabled) {
            background: #e2e8f0;
        }
        .ai-mini-btn:disabled {
            opacity: 0.3;
            cursor: not-allowed;
        }
        .ai-mini-btn.del:hover:not(:disabled) {
            background: #fee2e2;
            color: #dc2626;
            border-color: #fca5a5;
        }
        .ai-add-model-row {
            display: flex;
            gap: 6px;
        }

        /* Advanced Section (Pushed Below Main Controls) */
        .ai-advanced-divider {
            margin-top: 10px;
            padding-top: 12px;
            border-top: 1px dashed #cbd5e1;
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .ai-advanced-title {
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #64748b;
        }
    `;
    document.head.appendChild(style);

    // --- Construct UI HTML ---
    const launcher = document.createElement('div');
    launcher.id = 'ai-chat-launcher';
    launcher.innerHTML = '💬';

    const chatBox = document.createElement('div');
    chatBox.id = 'ai-chat-box';
    chatBox.innerHTML = `
        <div class="ai-chat-header">
            <span>Personal AI Assistant</span>
            <div class="ai-chat-header-actions">
                <span id="ai-btn-clear" title="Clear Chat">🗑️</span>
                <span id="ai-btn-settings" title="Settings">⚙️</span>
                <span id="ai-btn-close" title="Minimize">✖</span>
            </div>
        </div>
        <div class="ai-chat-body" id="ai-chat-messages">
            <div class="ai-msg ai-msg-bot">Hello! Click ✂️ to drag-select an area, paste with Ctrl+V, or configure screenshot & model options in ⚙️.</div>
        </div>
        <div id="ai-img-preview-container">
            <div id="ai-img-thumb-wrapper" style="display:flex; align-items:center;">
                <img id="ai-img-thumb" src="" />
            </div>
            <span id="ai-img-status-text">Region / Image attached</span>
            <span id="ai-btn-remove-img" title="Remove image">✖</span>
        </div>
        <div class="ai-chat-footer">
            <button id="ai-btn-snip" class="ai-icon-btn" title="Drag to Select Screen Region">✂️</button>
            <input type="text" id="ai-chat-input" placeholder="Ask anything or Ctrl+V..." />
            <button id="ai-chat-send">Send</button>
        </div>
        <div id="ai-settings-modal">
            <div class="ai-settings-header">
                <h4 style="margin:0; font-size:14px;">Chatbot Settings</h4>
                <button id="cfg-btn-reset-models" style="font-size:11px; padding:4px 8px; border:1px solid #d1d5db; background:#f3f4f6; border-radius:5px; cursor:pointer;">Reset Defaults</button>
            </div>

            <div class="ai-settings-scroll">
                <div class="ai-model-section">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <label class="ai-field-label" style="margin:0;">Model Fallback Priority</label>
                        <span style="font-size:11px; color:#64748b;">Drag rows or use ↑ ↓</span>
                    </div>

                    <div id="cfg-model-list" class="ai-model-list-box"></div>

                    <select id="cfg-preset-select">
                        <option value="">-- Quick pick a Gemini model --</option>
                        ${PRESET_MODELS.map(m => `<option value="${m.id}">${m.label}</option>`).join('')}
                    </select>

                    <div class="ai-add-model-row">
                        <input type="text" id="cfg-custom-model" placeholder="Or type model ID (e.g. gemini-4-hydrogen)" style="flex:1;" />
                        <button id="cfg-btn-add-model" style="padding:6px 12px; background:#10b981; color:white; border:none; border-radius:6px; cursor:pointer; font-weight:600; flex-shrink:0;">+ Add</button>
                    </div>
                </div>

                <div>
                    <label class="ai-field-label">API Key:</label>
                    <input type="password" id="cfg-apiKey" placeholder="AIzaSy..." value="${settings.apiKey}" />
                </div>

                <div>
                    <label class="ai-field-label">Screenshot Capture Method:</label>
                    <select id="cfg-captureMode">
                        <option value="dom">DOM Render (Auto lab/oklch Color Fix)</option>
                        <option value="native">Native Tab/Screen Capture (Chrome Picker)</option>
                        <option value="manual">Clipboard Only (Manual OS Snip + Ctrl+V)</option>
                    </select>
                </div>

                <div class="ai-toggle-group">
                    <label class="ai-toggle-row">
                        <input type="checkbox" id="cfg-copySnipToClipboard" />
                        <span>Copy snipped image to device clipboard (Ctrl+V anywhere)</span>
                    </label>
                    <label class="ai-toggle-row">
                        <input type="checkbox" id="cfg-autoSendSnip" />
                        <span>Auto-send screenshot immediately after snipping</span>
                    </label>
                </div>

                <div class="ai-advanced-divider">
                    <div class="ai-advanced-title">Advanced Settings</div>
                    <div>
                        <label class="ai-field-label">API Endpoint:</label>
                        <input type="text" id="cfg-apiHost" value="${settings.apiHost}" />
                    </div>
                    <div>
                        <label class="ai-field-label">System Prompt:</label>
                        <input type="text" id="cfg-systemPrompt" value="${settings.systemPrompt}" />
                    </div>
                </div>
            </div>

            <div class="ai-settings-footer">
                <button id="cfg-btn-cancel" style="padding: 6px 14px; background: #9ca3af; color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: 500;">Cancel</button>
                <button id="cfg-btn-save" style="padding: 6px 16px; background: #2563eb; color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: 600;">Save</button>
            </div>
        </div>
    `;

    // Construct Snipper Overlay HTML
    const snipperOverlay = document.createElement('div');
    snipperOverlay.id = 'ai-snipper-overlay';
    snipperOverlay.innerHTML = `
        <div id="ai-snipper-hint">Drag a rectangle over the area you want to select. Press <b>ESC</b> to cancel.</div>
        <div id="ai-snipper-box"></div>
    `;

    document.body.appendChild(launcher);
    document.body.appendChild(chatBox);
    document.body.appendChild(snipperOverlay);

    // --- DOM Elements ---
    const msgContainer = chatBox.querySelector('#ai-chat-messages');
    const inputField = chatBox.querySelector('#ai-chat-input');
    const sendBtn = chatBox.querySelector('#ai-chat-send');
    const snipBtn = chatBox.querySelector('#ai-btn-snip');
    const previewContainer = chatBox.querySelector('#ai-img-preview-container');
    const imgThumbWrapper = chatBox.querySelector('#ai-img-thumb-wrapper');
    const statusText = chatBox.querySelector('#ai-img-status-text');
    const removeImgBtn = chatBox.querySelector('#ai-btn-remove-img');
    const settingsModal = chatBox.querySelector('#ai-settings-modal');
    const settingsScroll = chatBox.querySelector('.ai-settings-scroll');
    const modelListContainer = chatBox.querySelector('#cfg-model-list');
    const presetSelect = chatBox.querySelector('#cfg-preset-select');
    const customModelInput = chatBox.querySelector('#cfg-custom-model');
    const snipBox = snipperOverlay.querySelector('#ai-snipper-box');

    // --- Render Priority Model List in Settings (Drag & Drop + Buttons) ---
    function renderModelList() {
        modelListContainer.innerHTML = '';
        draftModelList.forEach((modelName, idx) => {
            const row = document.createElement('div');
            row.className = 'ai-model-row';
            row.draggable = true;

            row.addEventListener('dragstart', (e) => {
                draggedModelIndex = idx;
                row.classList.add('dragging');
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(idx));
                }
            });

            row.addEventListener('dragover', (e) => {
                e.preventDefault();
                if (draggedModelIndex !== null && draggedModelIndex !== idx) {
                    row.classList.add('drag-over');
                }
            });

            row.addEventListener('dragleave', () => {
                row.classList.remove('drag-over');
            });

            row.addEventListener('drop', (e) => {
                e.preventDefault();
                row.classList.remove('drag-over');
                if (draggedModelIndex !== null && draggedModelIndex !== idx) {
                    const [moved] = draftModelList.splice(draggedModelIndex, 1);
                    draftModelList.splice(idx, 0, moved);
                    draggedModelIndex = null;
                    renderModelList();
                }
            });

            row.addEventListener('dragend', () => {
                draggedModelIndex = null;
                row.classList.remove('dragging');
                modelListContainer.querySelectorAll('.ai-model-row').forEach(r => r.classList.remove('drag-over'));
            });

            const handle = document.createElement('span');
            handle.className = 'ai-drag-handle';
            handle.textContent = '⋮⋮';
            handle.title = 'Drag to reorder';

            const badge = document.createElement('span');
            badge.className = idx === 0 ? 'ai-model-rank' : 'ai-model-rank fallback';
            badge.textContent = idx === 0 ? '#1 Primary' : `#${idx + 1}`;

            const nameSpan = document.createElement('span');
            nameSpan.className = 'ai-model-name';
            nameSpan.textContent = modelName;
            nameSpan.title = modelName;

            const controls = document.createElement('div');
            controls.className = 'ai-model-controls';

            const upBtn = document.createElement('button');
            upBtn.className = 'ai-mini-btn';
            upBtn.textContent = '↑';
            upBtn.title = 'Move Up (Higher Priority)';
            upBtn.disabled = idx === 0;
            upBtn.onclick = (e) => {
                e.stopPropagation();
                [draftModelList[idx - 1], draftModelList[idx]] = [draftModelList[idx], draftModelList[idx - 1]];
                renderModelList();
            };

            const downBtn = document.createElement('button');
            downBtn.className = 'ai-mini-btn';
            downBtn.textContent = '↓';
            downBtn.title = 'Move Down (Lower Priority)';
            downBtn.disabled = idx === draftModelList.length - 1;
            downBtn.onclick = (e) => {
                e.stopPropagation();
                [draftModelList[idx + 1], draftModelList[idx]] = [draftModelList[idx], draftModelList[idx + 1]];
                renderModelList();
            };

            const delBtn = document.createElement('button');
            delBtn.className = 'ai-mini-btn del';
            delBtn.textContent = '✕';
            delBtn.title = 'Remove Model';
            delBtn.disabled = draftModelList.length <= 1;
            delBtn.onclick = (e) => {
                e.stopPropagation();
                draftModelList.splice(idx, 1);
                renderModelList();
            };

            controls.appendChild(upBtn);
            controls.appendChild(downBtn);
            controls.appendChild(delBtn);

            row.appendChild(handle);
            row.appendChild(badge);
            row.appendChild(nameSpan);
            row.appendChild(controls);
            modelListContainer.appendChild(row);
        });
    }

    presetSelect.addEventListener('change', () => {
        if (presetSelect.value) {
            customModelInput.value = presetSelect.value;
        }
    });

    chatBox.querySelector('#cfg-btn-add-model').addEventListener('click', () => {
        const val = customModelInput.value.trim();
        if (!val) return;
        if (draftModelList.includes(val)) {
            alert('That model is already in your priority list.');
            return;
        }
        draftModelList.push(val);
        customModelInput.value = '';
        presetSelect.value = '';
        renderModelList();
    });

    chatBox.querySelector('#cfg-btn-reset-models').addEventListener('click', () => {
        draftModelList = [...DEFAULT_MODELS];
        renderModelList();
    });

    // --- Toggle Visibility ---
    launcher.addEventListener('click', () => {
        chatBox.style.display = chatBox.style.display === 'none' || chatBox.style.display === '' ? 'flex' : 'none';
    });

    chatBox.querySelector('#ai-btn-close').addEventListener('click', () => {
        chatBox.style.display = 'none';
    });

    // --- Settings Panel Logic ---
    chatBox.querySelector('#ai-btn-settings').addEventListener('click', () => {
        draftModelList = [...settings.modelList];
        chatBox.querySelector('#cfg-apiKey').value = settings.apiKey;
        chatBox.querySelector('#cfg-captureMode').value = settings.captureMode;
        chatBox.querySelector('#cfg-copySnipToClipboard').checked = settings.copySnipToClipboard;
        chatBox.querySelector('#cfg-autoSendSnip').checked = settings.autoSendSnip;
        chatBox.querySelector('#cfg-apiHost').value = settings.apiHost;
        chatBox.querySelector('#cfg-systemPrompt').value = settings.systemPrompt;
        renderModelList();
        settingsScroll.scrollTop = 0;
        settingsModal.style.display = 'flex';
    });

    chatBox.querySelector('#cfg-btn-cancel').addEventListener('click', () => {
        settingsModal.style.display = 'none';
    });

    chatBox.querySelector('#cfg-btn-save').addEventListener('click', () => {
        if (draftModelList.length === 0) {
            alert('Please keep at least one model in the list.');
            return;
        }

        settings.apiKey = chatBox.querySelector('#cfg-apiKey').value.trim();
        settings.captureMode = chatBox.querySelector('#cfg-captureMode').value;
        settings.copySnipToClipboard = chatBox.querySelector('#cfg-copySnipToClipboard').checked;
        settings.autoSendSnip = chatBox.querySelector('#cfg-autoSendSnip').checked;
        settings.apiHost = chatBox.querySelector('#cfg-apiHost').value.trim();
        settings.modelList = [...draftModelList];
        settings.systemPrompt = chatBox.querySelector('#cfg-systemPrompt').value.trim();

        GM_setValue('apiKey', settings.apiKey);
        GM_setValue('captureMode', settings.captureMode);
        GM_setValue('copySnipToClipboard', settings.copySnipToClipboard);
        GM_setValue('autoSendSnip', settings.autoSendSnip);
        GM_setValue('apiHost', settings.apiHost);
        GM_setValue('modelList', settings.modelList);
        GM_setValue('systemPrompt', settings.systemPrompt);

        chatHistory[0] = { role: 'system', content: settings.systemPrompt };
        settingsModal.style.display = 'none';
        appendMessage('bot', `Settings saved! Mode: ${settings.captureMode.toUpperCase()} | Primary: ${settings.modelList[0]}.`);
    });

    chatBox.querySelector('#ai-btn-clear').addEventListener('click', () => {
        chatHistory = [{ role: 'system', content: settings.systemPrompt }];
        msgContainer.innerHTML = '<div class="ai-msg ai-msg-bot">Chat history cleared!</div>';
        clearAttachedImage();
    });

    // --- Device Clipboard Writer ---
    async function copyCanvasToDeviceClipboard(canvas) {
        if (!settings.copySnipToClipboard || !canvas) return false;
        try {
            if (!navigator.clipboard || !window.ClipboardItem) return false;
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            if (!blob) return false;
            window.focus();
            await navigator.clipboard.write([
                new ClipboardItem({ 'image/png': blob })
            ]);
            return true;
        } catch (e) {
            return false;
        }
    }

    // --- Image Handling & Attachment ---
    function showLoadingAttachment() {
        isProcessingImage = true;
        pendingAutoSend = false;
        pendingImage = null;
        imgThumbWrapper.innerHTML = `<span class="ai-spinner"></span>`;
        statusText.textContent = 'Cropping region...';
        previewContainer.style.display = 'flex';
    }

    async function attachImage(base64Data, sourceCanvas = null, fromSnip = false) {
        isProcessingImage = false;
        pendingImage = base64Data;
        imgThumbWrapper.innerHTML = `<img id="ai-img-thumb" src="${base64Data}" />`;
        previewContainer.style.display = 'flex';

        let copiedToDevice = false;
        if (fromSnip && sourceCanvas && settings.copySnipToClipboard) {
            copiedToDevice = await copyCanvasToDeviceClipboard(sourceCanvas);
        }

        statusText.textContent = copiedToDevice
            ? 'Region attached & copied (Ctrl+V ready)'
            : 'Region / Image attached';

        if (pendingAutoSend || (fromSnip && settings.autoSendSnip)) {
            pendingAutoSend = false;
            sendMessage();
        }
    }

    function clearAttachedImage() {
        isProcessingImage = false;
        pendingAutoSend = false;
        pendingImage = null;
        imgThumbWrapper.innerHTML = `<img id="ai-img-thumb" src="" />`;
        previewContainer.style.display = 'none';
    }

    removeImgBtn.addEventListener('click', clearAttachedImage);

    // --- CORS-Safe Image Pre-Fetcher for External Thumbnails ---
    function fetchImageAsDataUrl(url) {
        if (!url || !url.startsWith('http')) return Promise.resolve(null);
        if (imageDataCache.has(url)) return Promise.resolve(imageDataCache.get(url));

        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                responseType: 'blob',
                timeout: 4500,
                onload: function(res) {
                    if (res.status === 200 && res.response) {
                        const reader = new FileReader();
                        reader.onloadend = () => {
                            if (reader.result && typeof reader.result === 'string' && reader.result.startsWith('data:image')) {
                                imageDataCache.set(url, reader.result);
                                resolve(reader.result);
                            } else {
                                resolve(null);
                            }
                        };
                        reader.onerror = () => resolve(null);
                        reader.readAsDataURL(res.response);
                    } else {
                        resolve(null);
                    }
                },
                onerror: () => resolve(null),
                ontimeout: () => resolve(null)
            });
        });
    }

    function rectsIntersect(r1, r2) {
        return !(r1.right < r2.left || r1.left > r2.right || r1.bottom < r2.top || r1.top > r2.bottom);
    }

    async function prefetchIntersectingImages(rect) {
        const urlsToFetch = new Set();

        document.querySelectorAll('img').forEach(img => {
            const r = img.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && rectsIntersect(r, rect)) {
                const src = img.currentSrc || img.src;
                if (src && src.startsWith('http')) {
                    urlsToFetch.add(src);
                }
            }
        });

        const steps = 4;
        for (let gx = 0; gx <= steps; gx++) {
            for (let gy = 0; gy <= steps; gy++) {
                const px = rect.left + (rect.width * gx) / steps;
                const py = rect.top + (rect.height * gy) / steps;
                const els = document.elementsFromPoint(px, py);
                for (const el of els) {
                    const bg = window.getComputedStyle(el).backgroundImage;
                    if (bg && bg.startsWith('url(')) {
                        const match = bg.match(/url\(["']?(https?:\/\/[^"')]+)["']?\)/);
                        if (match && match[1]) {
                            urlsToFetch.add(match[1]);
                        }
                    }
                }
            }
        }

        if (urlsToFetch.size === 0) return;
        await Promise.all([...urlsToFetch].map(url => fetchImageAsDataUrl(url)));
    }

    // --- Native Tab/Screen Frame Grabber (getDisplayMedia) ---
    async function captureNativeTabFrame() {
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: { displaySurface: 'browser' },
            audio: false,
            preferCurrentTab: true
        });

        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        await video.play();

        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const frameCanvas = document.createElement('canvas');
        frameCanvas.width = video.videoWidth;
        frameCanvas.height = video.videoHeight;
        const ctx = frameCanvas.getContext('2d');
        ctx.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);

        stream.getTracks().forEach(track => track.stop());
        video.srcObject = null;

        return frameCanvas;
    }

    // --- Clipboard Ctrl+V Paste Support ---
    document.addEventListener('paste', (e) => {
        if (chatBox.style.display === 'none') return;

        const items = (e.clipboardData || e.originalEvent.clipboardData).items;
        for (let item of items) {
            if (item.type.indexOf('image') === 0) {
                const blob = item.getAsFile();
                const reader = new FileReader();
                reader.onload = function(event) {
                    attachImage(event.target.result, null, false);
                };
                reader.readAsDataURL(blob);
                e.preventDefault();
                break;
            }
        }
    });

    // --- Region Snipping Overlay Tool ---
    let isDragging = false;
    let startX = 0, startY = 0;

    snipBtn.addEventListener('click', async () => {
        if (settings.captureMode === 'manual') {
            inputField.focus();
            appendMessage('bot', 'Clipboard-only mode is active: take a screenshot using your device shortcut (e.g. Win + Shift + S) and press Ctrl + V here to attach it.');
            return;
        }

        chatBox.style.display = 'none';
        launcher.style.display = 'none';
        nativeFrameCanvas = null;

        if (settings.captureMode === 'native') {
            try {
                nativeFrameCanvas = await captureNativeTabFrame();
                snipperOverlay.style.display = 'block';
            } catch (err) {
                chatBox.style.display = 'flex';
                launcher.style.display = 'flex';
                if (err.name !== 'NotAllowedError') {
                    appendMessage('bot', `Native capture error: ${err.message}`);
                }
            }
            return;
        }

        setTimeout(() => {
            snipperOverlay.style.display = 'block';
        }, 40);
    });

    snipperOverlay.addEventListener('mousedown', (e) => {
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;

        snipBox.style.left = `${startX}px`;
        snipBox.style.top = `${startY}px`;
        snipBox.style.width = '0px';
        snipBox.style.height = '0px';
        snipBox.style.display = 'block';
    });

    snipperOverlay.addEventListener('mousemove', (e) => {
        if (!isDragging) return;

        const currentX = e.clientX;
        const currentY = e.clientY;

        const width = Math.abs(currentX - startX);
        const height = Math.abs(currentY - startY);
        const left = Math.min(startX, currentX);
        const top = Math.min(startY, currentY);

        snipBox.style.left = `${left}px`;
        snipBox.style.top = `${top}px`;
        snipBox.style.width = `${width}px`;
        snipBox.style.height = `${height}px`;
    });

    snipperOverlay.addEventListener('mouseup', () => {
        if (!isDragging) return;
        isDragging = false;

        const rect = snipBox.getBoundingClientRect();
        snipperOverlay.style.display = 'none';
        snipBox.style.display = 'none';

        if (rect.width < 10 || rect.height < 10) {
            nativeFrameCanvas = null;
            chatBox.style.display = 'flex';
            launcher.style.display = 'flex';
            return;
        }

        chatBox.style.display = 'flex';
        launcher.style.display = 'flex';
        showLoadingAttachment();
        requestAnimationFrame(() => inputField.focus());

        // --- Branch A: Crop from Native Browser Capture Frame ---
        if (nativeFrameCanvas) {
            try {
                const scaleX = nativeFrameCanvas.width / window.innerWidth;
                const scaleY = nativeFrameCanvas.height / window.innerHeight;

                const croppedCanvas = document.createElement('canvas');
                croppedCanvas.width = Math.max(1, Math.round(rect.width * scaleX));
                croppedCanvas.height = Math.max(1, Math.round(rect.height * scaleY));

                const ctx = croppedCanvas.getContext('2d');
                ctx.drawImage(
                    nativeFrameCanvas,
                    rect.left * scaleX,
                    rect.top * scaleY,
                    rect.width * scaleX,
                    rect.height * scaleY,
                    0,
                    0,
                    croppedCanvas.width,
                    croppedCanvas.height
                );

                nativeFrameCanvas = null;
                attachImage(croppedCanvas.toDataURL('image/png'), croppedCanvas, true);
            } catch (err) {
                nativeFrameCanvas = null;
                clearAttachedImage();
                appendMessage('bot', `Failed to crop native screen frame: ${err.message}`);
            }
            return;
        }

        // --- Branch B: DOM Render with Automatic lab/oklch Color Conversion ---
        setTimeout(async () => {
            try {
                await Promise.all([
                    prefetchIntersectingImages(rect),
                    prepareSanitizedStylesheets()
                ]);

                const canvas = await html2canvas(document.body, {
                    logging: false,
                    backgroundColor: '#ffffff',
                    scale: Math.min(window.devicePixelRatio || 1, 1.5),
                    x: rect.left + window.scrollX,
                    y: rect.top + window.scrollY,
                    width: rect.width,
                    height: rect.height,
                    scrollX: window.scrollX,
                    scrollY: window.scrollY,
                    windowWidth: document.documentElement.clientWidth,
                    windowHeight: document.documentElement.clientHeight,
                    ignoreElements: (element) =>
                        element.id === 'ai-chat-box' ||
                        element.id === 'ai-chat-launcher' ||
                        element.id === 'ai-snipper-overlay',
                    onclone: (clonedDoc) => {
                        sanitizeClonedDocumentColors(clonedDoc);

                        clonedDoc.querySelectorAll('img').forEach(clonedImg => {
                            const src = clonedImg.getAttribute('src');
                            const cached = imageDataCache.get(src) || imageDataCache.get(clonedImg.src);
                            if (cached) {
                                clonedImg.removeAttribute('srcset');
                                clonedImg.src = cached;
                            }
                        });

                        clonedDoc.querySelectorAll('[style*="background"]').forEach(el => {
                            const bg = el.style.backgroundImage;
                            if (bg && bg.includes('http')) {
                                imageDataCache.forEach((dataUrl, origUrl) => {
                                    if (bg.includes(origUrl)) {
                                        el.style.backgroundImage = `url("${dataUrl}")`;
                                    }
                                });
                            }
                        });
                    }
                });

                attachImage(canvas.toDataURL('image/png'), canvas, true);
            } catch (err) {
                clearAttachedImage();
                appendMessage('bot', `DOM capture failed (${err.message}). Try switching Screenshot Capture Method to "Native Tab/Screen Capture" in ⚙️ Settings.`);
            }
        }, 40);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && snipperOverlay.style.display === 'block') {
            snipperOverlay.style.display = 'none';
            snipBox.style.display = 'none';
            isDragging = false;
            nativeFrameCanvas = null;
            chatBox.style.display = 'flex';
            launcher.style.display = 'flex';
        }
    });

    // --- Helper to Append UI Messages ---
    function appendMessage(sender, text, imageBase64 = null) {
        const msgDiv = document.createElement('div');
        msgDiv.className = `ai-msg ai-msg-${sender}`;

        if (text) {
            const textSpan = document.createElement('span');
            textSpan.textContent = text;
            msgDiv.appendChild(textSpan);
        }

        if (imageBase64) {
            const img = document.createElement('img');
            img.src = imageBase64;
            msgDiv.appendChild(img);
        }

        msgContainer.appendChild(msgDiv);
        msgContainer.scrollTop = msgContainer.scrollHeight;
        return msgDiv;
    }

    function formatServerResponse(rawText) {
        if (!rawText) return '(Empty response body from server)';
        try {
            return JSON.stringify(JSON.parse(rawText), null, 2);
        } catch (e) {
            return rawText;
        }
    }

    // --- Sequential Model Fallback Request Engine with Full Error Visibility ---
    function requestWithFallback(modelIndex, pendingUserMsg, loadingMsg, errorLogs) {
        const models = settings.modelList;
        const currentModel = models[modelIndex];

        loadingMsg.innerHTML = '';
        const statusLine = document.createElement('div');
        statusLine.textContent = modelIndex === 0
            ? `Thinking (${currentModel})...`
            : `⚠️ ${models[modelIndex - 1]} failed. Retrying with ${currentModel}...`;
        loadingMsg.appendChild(statusLine);

        if (errorLogs.length > 0) {
            const logBox = document.createElement('div');
            logBox.className = 'ai-error-log';
            logBox.textContent = errorLogs.join('\n\n');
            loadingMsg.appendChild(logBox);
        }
        msgContainer.scrollTop = msgContainer.scrollHeight;

        const conversationForRequest = [...chatHistory, pendingUserMsg];
        const payloadMessages = currentModel.toLowerCase().startsWith('gemma')
            ? conversationForRequest.filter(m => m.role !== 'system')
            : conversationForRequest;

        GM_xmlhttpRequest({
            method: 'POST',
            url: settings.apiHost,
            timeout: 60000,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${settings.apiKey}`
            },
            data: JSON.stringify({
                model: currentModel,
                messages: payloadMessages
            }),
            onload: function(response) {
                if (response.status === 200) {
                    try {
                        const data = JSON.parse(response.responseText);
                        const reply = data.choices[0].message.content;

                        chatHistory.push(pendingUserMsg);
                        chatHistory.push({ role: 'assistant', content: reply });

                        loadingMsg.innerHTML = '';
                        const replySpan = document.createElement('span');
                        replySpan.textContent = reply;
                        loadingMsg.appendChild(replySpan);

                        if (errorLogs.length > 0) {
                            const logBox = document.createElement('div');
                            logBox.className = 'ai-error-log';
                            logBox.textContent = `Fallback error log:\n${errorLogs.join('\n\n')}`;
                            loadingMsg.appendChild(logBox);
                        }

                        const badge = document.createElement('span');
                        badge.className = 'ai-model-badge';
                        badge.textContent = `⚡ ${currentModel}`;
                        loadingMsg.appendChild(badge);
                    } catch (e) {
                        loadingMsg.textContent = `Error parsing 200 OK response from ${currentModel}:\n${response.responseText}`;
                    }
                    msgContainer.scrollTop = msgContainer.scrollHeight;
                    return;
                }

                const formattedErr = `[Model: ${currentModel} | HTTP ${response.status}]\n${formatServerResponse(response.responseText)}`;
                errorLogs.push(formattedErr);

                const isFallbackEligible = [429, 503, 404, 500].includes(response.status);
                const hasNextModel = modelIndex + 1 < models.length;

                if (isFallbackEligible && hasNextModel) {
                    requestWithFallback(modelIndex + 1, pendingUserMsg, loadingMsg, errorLogs);
                } else {
                    loadingMsg.innerHTML = '';
                    const failHeader = document.createElement('div');
                    failHeader.textContent = `Request failed (HTTP ${response.status} on ${currentModel}):`;
                    loadingMsg.appendChild(failHeader);

                    const logBox = document.createElement('div');
                    logBox.className = 'ai-error-log';
                    logBox.textContent = errorLogs.join('\n\n');
                    loadingMsg.appendChild(logBox);
                    msgContainer.scrollTop = msgContainer.scrollHeight;
                }
            },
            onerror: function(err) {
                const netErr = `[Model: ${currentModel} | Network/CORS Error]\n${JSON.stringify(err || 'Request blocked or network disconnected')}`;
                errorLogs.push(netErr);

                loadingMsg.innerHTML = '';
                const failHeader = document.createElement('div');
                failHeader.textContent = 'Network error or request blocked by browser permissions:';
                loadingMsg.appendChild(failHeader);

                const logBox = document.createElement('div');
                logBox.className = 'ai-error-log';
                logBox.textContent = errorLogs.join('\n\n');
                loadingMsg.appendChild(logBox);
                msgContainer.scrollTop = msgContainer.scrollHeight;
            },
            ontimeout: function() {
                const timeoutErr = `[Model: ${currentModel} | Timeout after 60s]\nServer did not respond in time.`;
                errorLogs.push(timeoutErr);

                if (modelIndex + 1 < models.length) {
                    requestWithFallback(modelIndex + 1, pendingUserMsg, loadingMsg, errorLogs);
                } else {
                    loadingMsg.innerHTML = '';
                    const failHeader = document.createElement('div');
                    failHeader.textContent = 'Request timed out across all fallback models:';
                    loadingMsg.appendChild(failHeader);

                    const logBox = document.createElement('div');
                    logBox.className = 'ai-error-log';
                    logBox.textContent = errorLogs.join('\n\n');
                    loadingMsg.appendChild(logBox);
                    msgContainer.scrollTop = msgContainer.scrollHeight;
                }
            }
        });
    }

    // --- Send Message Function ---
    function sendMessage() {
        if (isProcessingImage) {
            pendingAutoSend = true;
            statusText.textContent = 'Waiting for crop to send...';
            return;
        }

        const text = inputField.value.trim();
        if (!text && !pendingImage) return;

        if (!settings.apiKey) {
            appendMessage('bot', 'Please set your API Key in the settings (⚙️) first.');
            return;
        }

        appendMessage('user', text || '(Selected Region)', pendingImage);

        let messageContent;
        if (pendingImage) {
            messageContent = [
                { type: 'text', text: text || 'Analyze this selected image area:' },
                {
                    type: 'image_url',
                    image_url: { url: pendingImage }
                }
            ];
        } else {
            messageContent = text;
        }

        const pendingUserMsg = { role: 'user', content: messageContent };

        inputField.value = '';
        clearAttachedImage();

        const loadingMsg = appendMessage('bot', 'Thinking...');
        requestWithFallback(0, pendingUserMsg, loadingMsg, []);
    }

    sendBtn.addEventListener('click', sendMessage);
    inputField.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendMessage();
    });

})();
