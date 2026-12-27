import { RealtimeSession } from '../lib/realtime-session.js';
import { getFrontendDefaults, initHealthCheck as providerHealthCheck } from './duplex-ui.js';

function initOmniHealthCheck(badgeId) {
    const badge = document.getElementById(badgeId);
    if (!badge) return () => {};
    async function check() {
        try {
            const response = await fetch('/api/vllm_omni/health');
            if (!response.ok) throw new Error('Service unavailable');
            badge.textContent = 'vLLM-Omni';
            badge.className = 'status-badge online';
        } catch {
            badge.textContent = 'Offline';
            badge.className = 'status-badge';
        }
    }
    check();
    const interval = setInterval(check, 10000);
    return () => clearInterval(interval);
}

function configureControls() {
    for (const id of ['maxKvTokens', 'duplexLengthPenalty', 'omniLengthPenalty', 'ttsEnabled', 'visionHD']) {
        const input = document.getElementById(id);
        if (!input) continue;
        input.disabled = true;
        input.title = 'Controlled by the vLLM-Omni deployment';
        if (id === 'ttsEnabled') input.checked = true;
        if (id === 'visionHD' && input.checked) {
            input.checked = false;
            // The capture path tracks HD separately from the checkbox.
            input.dispatchEvent(new Event('change'));
        }
    }
    const style = document.createElement('style');
    style.textContent = `
        #save-share-container, #btnHD, #fsBtnHD, .lp-presets, a[href="/mobile"],
        .cg-row:has(input[name$="TtsRefMode"]),
        .status-row:has(#kvCacheDisplay, #visionDisplay, #latencyDisplay, #driftDisplay) {
            display: none !important;
        }`;
    document.head.appendChild(style);
}

export async function loadRealtimeBackend() {
    const { vllm_omni: backend } = await getFrontendDefaults();
    if (!backend) {
        return { Session: RealtimeSession, initHealthCheck: providerHealthCheck, configureControls() {} };
    }
    const { VllmOmniSession } = await import('../lib/vllm-omni-session.js');
    return {
        Session: class extends VllmOmniSession {
            constructor(prefix, config) { super(prefix, config, backend); }
        },
        initHealthCheck: initOmniHealthCheck,
        configureControls,
    };
}
