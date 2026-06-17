const OLLAMA_URL = "/api/chat";  // proxied via server.py — no CORS issues
const MODEL = "gemma3";

// ── Korean text artifact sanitizer ─────────────────────────────────────────
function sanitizeKorean(text) {
    if (typeof text !== 'string') return text;
    // Only catch repetitions of 3+ char Korean sequences
    // "스스로", "점점", "때때로" (valid Korean) → LEFT ALONE
    text = text.replace(/([\uAC00-\uD7A3]{3,})\1+/g, '$1');
    // Long words (5+ chars) repeated with a space — obvious LLM loop artifacts
    text = text.replace(/([\uAC00-\uD7A3]{5,})( +)\1(?=[ .,\n\r]|$)/g, '$1');
    // Unicode Private Use Area / control characters
    text = text.replace(/[\uE000-\uF8FF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    // Excessive punctuation runs
    text = text.replace(/\.{4,}/g, '…');
    text = text.replace(/[!！]{3,}/g, '!!');
    text = text.replace(/[?？]{3,}/g, '??');
    return text;
}

async function ollamaFetch(messages, retries = 2) {
    for (let i = 0; i <= retries; i++) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 90000); // 90s timeout for Ollama
        try {
            const res = await fetch(OLLAMA_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: MODEL, messages, stream: false }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            return sanitizeKorean(data.message.content);
        } catch (e) {
            clearTimeout(timeoutId);
            console.warn(`[Ollama] retry ${i}/${retries}:`, e.message);
            if (i === retries) throw e;
            await new Promise(r => setTimeout(r, 1500));
        }
    }
}

// ── typeWriter ────────────────────────────────────────────────────────────────
async function typeWriter(el, text, speed = 30) {
    const session = Math.random();
    el.typingSession = session;
    el.innerHTML = "";
    let isTag = false;
    let currentTag = "";
    let i = 0;

    const flush = () => {
        for (; i < text.length; i++) {
            const char = text.charAt(i);
            if (char === '<') isTag = true;
            if (isTag) {
                currentTag += char;
                if (char === '>') { isTag = false; el.innerHTML += currentTag; currentTag = ""; }
            } else {
                el.innerHTML += char;
            }
        }
        i = text.length;
    };

    window._skipCtrl.register(flush);

    for (; i < text.length; i++) {
        if (el.typingSession !== session) return;
        if (window._skipCtrl.skipped) { flush(); break; }
        const char = text.charAt(i);
        if (char === '<') isTag = true;
        if (isTag) {
            currentTag += char;
            if (char === '>') { isTag = false; el.innerHTML += currentTag; currentTag = ""; }
        } else {
            el.innerHTML += char;
            await new Promise(r => setTimeout(r, speed));
        }
    }
    window._skipCtrl.clear();
}
