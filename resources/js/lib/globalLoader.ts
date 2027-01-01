import axios from 'axios';

/**
 * One spinner for the whole app. It wraps axios's default adapter, so it must be imported before any
 * axios.create() call. Saves always show it; reads only when they follow a click or key press, so
 * background refreshing stays quiet.
 */
let pending = 0;
let lastAction = -10000;
let timer: number | undefined;
let idle: number | undefined;
let busy = false; // true from the first request of an action until it has been quiet for a moment
let box: HTMLDivElement | null = null;

const mount = () => {
    const style = document.createElement('style');
    style.textContent = `
.pm-loader{position:fixed;top:calc(env(safe-area-inset-top,0px) + 12px);left:50%;transform:translateX(-50%);z-index:9999;display:none;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;background:#0f172a;color:#fff;font:500 13px/1 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);pointer-events:none}
.pm-loader i{width:14px;height:14px;border-radius:50%;border:2px solid rgba(255,255,255,.35);border-top-color:#fff;animation:pm-spin .7s linear infinite}
@keyframes pm-spin{to{transform:rotate(360deg)}}`;
    document.head.appendChild(style);
    box = document.createElement('div');
    box.className = 'pm-loader';
    box.setAttribute('role', 'status');
    box.innerHTML = '<i aria-hidden="true"></i><span>Working…</span>';
    document.body.appendChild(box);
};

const show = (on: boolean) => {
    if (!box) mount();
    box!.style.display = on ? 'flex' : 'none';
    document.body.style.cursor = on ? 'progress' : '';
};

const start = () => {
    pending++;
    window.clearTimeout(idle);
    if (busy) return;
    busy = true;
    // A short delay, so instant requests do not flash.
    timer = window.setTimeout(() => show(true), 150);
};
const stop = () => {
    if (--pending > 0) return;
    // Wait a little: a save is usually followed by a reload of the list, which is part of the same action.
    idle = window.setTimeout(() => {
        busy = false;
        window.clearTimeout(timer);
        if (box) show(false);
    }, 500);
};

const acted = () => { lastAction = Date.now(); };
['click', 'change', 'drop', 'paste'].forEach((e) => document.addEventListener(e, acted, true));
document.addEventListener('keydown', (e) => { if (e.key === 'Enter') acted(); }, true);

const send = axios.getAdapter(axios.defaults.adapter);
axios.defaults.adapter = async (config) => {
    const read = (config.method ?? 'get').toLowerCase() === 'get';
    if (read && !busy && Date.now() - lastAction > 800) return send(config);
    start();
    try {
        return await send(config);
    } finally {
        stop();
    }
};
