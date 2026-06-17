/**
 * Carbon Tracker — Standalone Mobile Edition
 * 100% Client-Side Logic (No Backend Required)
 * Uses LocalStorage for History and Real GPS/Sensor data
 */

// --- Capacitor Plugins (safe fallback for browser testing) ---
const TrackingEngine = (typeof Capacitor !== 'undefined' && Capacitor.Plugins) ? Capacitor.Plugins.TrackingEngine : null;

// --- Configuration & Constants ---
const CO2_FACTORS = {
    stationary: 0,
    walking: 0,
    running: 0,
    cycling: 0,
    car: 160,
    bus: 68,
    motorcycle: 72,
    train: 14
};

const DEFAULT_CAR_EMISSION = 160;
const GRID_INTENSITY = 0.71; // India grid CO2 intensity (kg CO2 per kWh)

// --- State ---
let state = {
    isTracking: false,
    history: JSON.parse(localStorage.getItem('carbon_history') || '[]'),
    currentSession: null,
    currentTab: 'telemetry',
    accelHistory: { x: [], y: [], z: [] },
    map: null,
    marker: null,
    trail: null,
    points: [],
    trackingListener: null,
    lastUpdate: 0,
    aiHistory: [],
    aiLoading: false
};

// --- DOM Elements ---
let el = {};

async function boot() {
    console.log('🚀 High-Accuracy Native Engine Initializing...');
    
    el = {
        statusDot: document.getElementById('status-dot'),
        statusText: document.getElementById('status-text'),
        syncDot: document.getElementById('sync-dot'),
        syncText: document.getElementById('sync-text'),
        missionSector: document.getElementById('mission-sector'),
        navTelemetry: document.getElementById('nav-telemetry'),
        navMission: document.getElementById('nav-mission'),
        navAnalytics: document.getElementById('nav-analytics'),
        navElectricity: document.getElementById('nav-electricity'),
        navAi: document.getElementById('nav-ai'),
        tabTelemetry: document.getElementById('tab-telemetry'),
        tabMission: document.getElementById('tab-mission'),
        tabAnalytics: document.getElementById('tab-analytics'),
        tabElectricity: document.getElementById('tab-electricity'),
        tabAi: document.getElementById('tab-ai'),
        aiSetup: document.getElementById('ai-setup'),
        aiChat: document.getElementById('ai-chat'),
        aiMessages: document.getElementById('ai-messages'),
        aiInput: document.getElementById('ai-input'),
        aiKeyInput: document.getElementById('ai-key-input'),
        statCo2: document.getElementById('stat-co2'),
        statDistance: document.getElementById('stat-distance'),
        statSpeed: document.getElementById('stat-speed'),
        statActivity: document.getElementById('stat-activity'),
        statActivityIcon: document.getElementById('stat-activity-icon'),
        btnToggle: document.getElementById('btn-toggle'),
        btnIcon: document.getElementById('btn-icon'),
        btnText: document.getElementById('btn-text'),
        btnReset: document.getElementById('btn-reset'),
        pathX: document.getElementById('path-x'),
        pathY: document.getElementById('path-y'),
        pathZ: document.getElementById('path-z'),
        histToday: document.getElementById('hist-today'),
        histYesterday: document.getElementById('hist-yesterday'),
        histTopVehicle: document.getElementById('hist-top-vehicle'),
        histTopVehicleIcon: document.getElementById('hist-top-vehicle-icon'),
        histCount: document.getElementById('hist-count'),
        missionList: document.getElementById('mission-list'),
        analEfficiency: document.getElementById('anal-efficiency'),
        analSavings: document.getElementById('anal-savings'),
        distMotorizedLabel: document.getElementById('dist-motorized-label'),
        distMotorizedBar: document.getElementById('dist-motorized-bar'),
        distSustainableLabel: document.getElementById('dist-sustainable-label'),
        distSustainableBar: document.getElementById('dist-sustainable-bar'),
    };

    initMap();
    attachListeners();
    updateUIForCurrentState();
    renderHistory();

    renderAnalytics();

    // Start native listener
    if (TrackingEngine) {
        state.trackingListener = await TrackingEngine.addListener('onTrackingUpdate', (data) => {
            handleNativeUpdate(data);
        });
    }

    for(let i=0; i<50; i++) updateAccelChart({x:0, y:0, z:9.8});
}

function handleNativeUpdate(data) {
    console.log('Native Update Received:', JSON.stringify(data));
    const { latitude, longitude, speedKmh, activity, accelX, accelY, accelZ } = data;

    // Always update Accelerometer Chart
    updateAccelChart({ x: accelX || 0, y: accelY || 0, z: accelZ || 0 });

    // Always update Map Marker
    updateMapMarker(latitude, longitude);

    if (!state.isTracking) return;

    const session = state.currentSession;
    session.totalDistanceKm = data.totalDistanceKm || 0;
    session.totalCo2g = data.totalCo2g || 0;
    session.currentSpeedKmh = speedKmh || 0;

    // Activity tracking
    session.activityCounts[activity.toLowerCase()] = (session.activityCounts[activity.toLowerCase()] || 0) + 1;
    session.dominantActivity = Object.entries(session.activityCounts).sort((a,b)=>b[1]-a[1])[0][0];

    // Push to UI
    updateStats(session, activity.toLowerCase());
    
    // updateMap is handled by updateMapMarker above, so we just pan the map optionally
    if (state.points.length > 0 && state.points.length % 3 !== 0) {
        // pan occasionally, handled by updateMapMarker already
    }
}

function attachListeners() {
    el.btnToggle.addEventListener('click', toggleTracking);
    el.btnReset.addEventListener('click', () => {
        if(confirm('Reset all sensors?')) location.reload();
    });
    el.navTelemetry.addEventListener('click', () => switchTab('telemetry'));
    el.navMission.addEventListener('click', () => switchTab('mission'));
    el.navAnalytics.addEventListener('click', () => switchTab('analytics'));
    if (el.navElectricity) el.navElectricity.addEventListener('click', () => switchTab('electricity'));
    if (el.navAi) el.navAi.addEventListener('click', () => switchTab('ai'));
}

// --- Map ---
function initMap() {
    try {
        state.map = L.map('map', {
            zoomControl: false,
            attributionControl: false,
            fadeAnimation: false,
            zoomAnimation: false
        }).setView([20.5937, 78.9629], 5);

        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; CartoDB',
            updateWhenIdle: true
        }).addTo(state.map);

        state.trail = L.polyline([], { color: '#a2ffbf', weight: 4, opacity: 0.8 }).addTo(state.map);
        state.marker = L.circleMarker([20.5937, 78.9629], {
            radius: 8,
            fillColor: '#00cffc',
            color: '#fff',
            weight: 2,
            fillOpacity: 0.8
        }).addTo(state.map);

        // Use Browser Geolocation for initial snap
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition((pos) => {
                const p = [pos.coords.latitude, pos.coords.longitude];
                state.map.setView(p, 16);
                state.marker.setLatLng(p);
            }, null, { enableHighAccuracy: true });
        }
    } catch (e) {
        console.error('Map failed', e);
    }
}

function updateMapMarker(lat, lon) {
    if (!state.map || !state.marker) return;
    const p = [lat, lon];
    state.marker.setLatLng(p);

    if (state.isTracking) {
        state.points.push(p);
        state.trail.setLatLngs(state.points);
        state.map.panTo(p, { animate: false });
    }
}

// --- Tracking ---
async function toggleTracking() {
    console.log('Toggle Tracking. Current state:', state.isTracking);
    if (state.isTracking) {
        state.isTracking = false;
        try {
            if (TrackingEngine) {
                console.log('Calling native stopTracking');
                await TrackingEngine.stopTracking();
            }
        } catch(e) { console.error('Stop failed', e); }
        
        // Save current session to history
        if (state.currentSession) {
            state.currentSession.endedAt = Date.now();
            state.history.unshift(state.currentSession);
            localStorage.setItem('carbon_history', JSON.stringify(state.history));
            state.currentSession = null;
        }

        updateTrackingUI();
        renderHistory();
        renderAnalytics();
    } else {
        console.log('Initiating tracking session...');
        state.isTracking = true;
        state.points = [];
        state.currentSession = {
            id: 'S-' + Math.random().toString(36).substr(2, 9).toUpperCase(),
            startedAt: Date.now(),
            totalDistanceKm: 0,
            totalCo2g: 0,
            currentSpeedKmh: 0,
            dominantActivity: 'stationary',
            activityCounts: {},
            lastPoint: null
        };

        try {
            if (TrackingEngine) {
                console.log('Calling native startTracking');
                await TrackingEngine.startTracking();
            } else {
                console.warn('TrackingEngine plugin is MISSING');
                alert('Native Tracking Engine not found. Running in browser simulation mode.');
            }
            updateTrackingUI();
        } catch (e) {
            console.error('Tracking failed to start:', e);
            state.isTracking = false;
            state.currentSession = null;
            updateTrackingUI();
            alert('Failed to start tracking. Please ensure Location and Physical Activity permissions are granted.');
        }
    }
}

// --- UI Sync ---
function switchTab(tab) {
    state.currentTab = tab;
    const tabs = {
        'telemetry': { main: el.tabTelemetry, nav: el.navTelemetry },
        'mission': { main: el.tabMission, nav: el.navMission },
        'analytics': { main: el.tabAnalytics, nav: el.navAnalytics },
        'electricity': { main: el.tabElectricity, nav: el.navElectricity },
        'ai': { main: el.tabAi, nav: el.navAi }
    };
    if (tab === 'ai') initAiTab();
    Object.entries(tabs).forEach(([key, config]) => {
        if (!config.main || !config.nav) return;
        if (key === tab) {
            config.main.classList.remove('hidden');
            config.nav.classList.add('text-cyan-400');
            config.nav.classList.remove('text-slate-500');
        } else {
            config.main.classList.add('hidden');
            config.nav.classList.remove('text-cyan-400');
            config.nav.classList.add('text-slate-500');
        }
    });
}

function updateStats(data, activity) {
    el.statCo2.innerText = Math.round(data.totalCo2g);
    el.statDistance.innerText = data.totalDistanceKm.toFixed(2);
    el.statSpeed.innerText = data.currentSpeedKmh.toFixed(1);
    el.statActivity.innerText = activity.charAt(0).toUpperCase() + activity.slice(1);
    
    const icons = { 'stationary': 'pause_circle', 'walking': 'directions_walk', 'running': 'directions_run', 'cycling': 'directions_bike', 'car': 'directions_car', 'bus': 'directions_bus', 'motorcycle': 'motorcycle', 'train': 'train' };
    el.statActivityIcon.innerText = icons[activity] || 'question_mark';
}

function renderHistory() {
    if (!el.missionList) return;
    const sessions = state.history;
    if (sessions.length === 0) {
        el.missionList.innerHTML = '<div class="p-8 text-center text-on-surface-variant opacity-40 italic text-sm">No mission logs yet.</div>';
        return;
    }
    el.missionList.innerHTML = '';
    const now = new Date();
    const todayStr = now.toDateString();
    const yesterdayStr = new Date(now.getTime() - 86400000).toDateString();
    let eT = 0, eY = 0;

    sessions.forEach(s => {
        const d = new Date(s.startedAt);
        const ds = d.toDateString();
        if (ds === todayStr) eT += s.totalCo2g;
        else if (ds === yesterdayStr) eY += s.totalCo2g;
        const v = s.dominantActivity;

        const item = document.createElement('div');
        item.className = 'flex items-center justify-between p-4 bg-surface-container-high rounded-xl border border-white/5 mb-4';
        item.innerHTML = `
            <div class="flex items-center gap-4">
                <div class="flex flex-col items-center justify-center w-10 h-10 bg-surface-container rounded-lg border border-white/5">
                    <span class="text-[8px] font-bold opacity-60 uppercase">${d.toLocaleString('default', { month: 'short' })}</span>
                    <span class="text-sm font-bold">${d.getDate()}</span>
                </div>
                <div>
                    <h3 class="text-sm font-bold text-on-surface">${s.id}</h3>
                    <p class="text-[9px] uppercase tracking-widest text-primary">${v}</p>
                </div>
            </div>
            <div class="text-right">
                <span class="block text-sm font-bold text-error-dim">${Math.round(s.totalCo2g)}g</span>
                <span class="block text-[8px] opacity-60">CO2</span>
            </div>`;
        el.missionList.appendChild(item);
    });
    el.histToday.innerHTML = `${Math.round(eT)}<span class="text-xs opacity-60">G</span>`;
    el.histYesterday.innerHTML = `${Math.round(eY)}<span class="text-xs opacity-60">G</span>`;
}

function renderAnalytics() {
    const sessions = state.history;
    if (sessions.length === 0) return;
    let tC = 0, tD = 0, sav = 0, mD = 0, sD = 0;
    const daily = [0,0,0,0,0,0,0];
    const n = new Date(); n.setHours(23,59,59,999);
    
    sessions.forEach(s => {
        tC += s.totalCo2g; tD += s.totalDistanceKm;
        sav += (s.totalDistanceKm * DEFAULT_CAR_EMISSION) - s.totalCo2g;
        const d = new Date(s.startedAt);
        const di = Math.floor((n - d) / 86400000);
        if (di >= 0 && di < 7) daily[di] += s.totalCo2g;
        if (['car', 'motorcycle', 'bus', 'train'].includes(s.dominantActivity)) mD += s.totalDistanceKm;
        else sD += s.totalDistanceKm;
    });

    el.analEfficiency.innerText = tD > 0 ? (tC / tD).toFixed(1) : "0.0";
    el.analSavings.innerText = Math.round(Math.max(0, sav));
    const max = Math.max(...daily, 100);
    daily.forEach((v, i) => {
        const b = document.getElementById(`bar-${i}`);
        if(b) b.style.height = `${Math.max(10, (v/max)*100)}%`;
    });
    const total = mD + sD;
    if (total > 0) {
        const mP = Math.round((mD/total)*100);
        el.distMotorizedBar.style.width = mP + '%';
        el.distMotorizedLabel.innerText = mP + '%';
        el.distSustainableBar.style.width = (100-mP) + '%';
        el.distSustainableLabel.innerText = (100-mP) + '%';
    }
}

// --- Utils ---
function updateMap(lat, lon) {
    if (!state.map) return;
    const p = [lat, lon];
    state.points.push(p);
    state.trail.setLatLngs(state.points);
    state.marker.setLatLng(p);
    state.map.panTo(p);
}

function updateAccelChart(accel) {
    const max = 50;
    state.accelHistory.x.push(accel.x); state.accelHistory.y.push(accel.y); state.accelHistory.z.push(accel.z);
    if (state.accelHistory.x.length > max) { state.accelHistory.x.shift(); state.accelHistory.y.shift(); state.accelHistory.z.shift(); }
    const path = (d) => d.length < 2 ? "" : d.map((v, i) => `${i === 0 ? 'M' : 'L'} ${(i / (max - 1)) * 100} ${50 - (v * 3)}`).join(" ");
    if (el.pathX) el.pathX.setAttribute('d', path(state.accelHistory.x));
    if (el.pathY) el.pathY.setAttribute('d', path(state.accelHistory.y));
    if (el.pathZ) el.pathZ.setAttribute('d', path(state.accelHistory.z));
}

function updateTrackingUI() {
    el.statusDot.className = `w-2 h-2 rounded-full ${state.isTracking ? 'bg-primary ping' : 'bg-slate-500'}`;
    el.statusText.innerText = state.isTracking ? 'Mission Active' : 'Standby';
    el.btnToggle.className = `w-full bg-gradient-to-br ${state.isTracking ? 'from-error to-error-dim' : 'from-primary to-primary-dim'} p-4 rounded-xl flex items-center justify-between transition-all`;
    el.btnIcon.innerText = state.isTracking ? 'stop' : 'play_arrow';
    el.btnText.innerText = state.isTracking ? 'End Mission' : 'Begin Mission';
    el.syncText.innerText = state.isTracking ? 'Live Link' : 'Offline Mode';
    el.missionSector.innerText = state.isTracking ? 'Sector: Tracking' : 'Sector: Local';
}

function updateUIForCurrentState() {
    updateTrackingUI();
}



// --- Clear History ---
function clearHistory() {
    if (!confirm('Clear all mission history?')) return;
    state.history = [];
    localStorage.removeItem('carbon_history');
    renderHistory();
    renderAnalytics();
}

// --- Electricity Carbon Calculator ---
let currentElecMode = 'bill';

function setElecMode(mode) {
    currentElecMode = mode;
    const modes = ['bill', 'kwh', 'watt'];
    modes.forEach(m => {
        const sec = document.getElementById('sec-' + m);
        const btn = document.getElementById('mode-' + m);
        if (sec) sec.classList.toggle('hidden', m !== mode);
        if (btn) {
            if (m === mode) {
                btn.className = 'flex-1 py-2.5 rounded-lg text-[10px] font-extrabold uppercase tracking-widest border transition-all bg-tertiary/20 text-tertiary border-tertiary/40';
            } else {
                btn.className = 'flex-1 py-2.5 rounded-lg text-[10px] font-extrabold uppercase tracking-widest border transition-all bg-surface-container-high text-on-surface-variant border-white/5';
            }
        }
    });
}

function getGridIntensity() {
    const gi = document.getElementById('elec-grid-input');
    return gi ? parseFloat(gi.value) || 0.71 : GRID_INTENSITY;
}

function showElecResults(kwh, billRs) {
    const grid = getGridIntensity();
    const monthlyCo2 = kwh * grid;
    const dailyCo2 = monthlyCo2 / 30;
    const yearlyCo2 = monthlyCo2 * 12;
    const wh = kwh * 1000;
    const trees = Math.ceil(yearlyCo2 / 21); // avg tree absorbs ~21 kg CO2/yr
    const carKm = Math.round((monthlyCo2 * 1000) / 160); // 160g CO2/km petrol car
    const flights = (yearlyCo2 / 120).toFixed(1); // ~120 kg CO2 per DEL-BOM flight
    const phones = Math.round((kwh * 1000) / 12); // ~12 Wh per phone charge

    document.getElementById('res-bill').innerText = billRs !== null ? '₹' + Math.round(billRs) : '—';
    document.getElementById('res-kwh').innerText = kwh.toFixed(1);
    document.getElementById('res-wh').innerText = wh >= 1000 ? (wh/1000).toFixed(1)+'k' : Math.round(wh);
    document.getElementById('res-monthly-co2').innerText = monthlyCo2.toFixed(1);
    document.getElementById('res-daily-co2').innerText = dailyCo2.toFixed(2);
    document.getElementById('res-yearly-co2').innerText = yearlyCo2.toFixed(1);
    document.getElementById('res-trees').innerText = trees;
    document.getElementById('res-car-km').innerText = carKm;
    document.getElementById('res-flights').innerText = flights;
    document.getElementById('res-phones').innerText = phones;

    document.getElementById('elec-results').classList.remove('hidden');
    // Animate scroll to results
    document.getElementById('elec-results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function calcFromBill() {
    const bill = parseFloat(document.getElementById('elec-bill-input').value);
    const rate = parseFloat(document.getElementById('elec-rate-input').value) || 7.5;
    if (isNaN(bill) || bill <= 0) return alert('Enter a valid bill amount');
    const kwh = bill / rate;
    showElecResults(kwh, bill);
}

function calcFromKwh() {
    const kwh = parseFloat(document.getElementById('elec-kwh-input').value);
    if (isNaN(kwh) || kwh <= 0) return alert('Enter a valid kWh value');
    showElecResults(kwh, null);
}

function calcFromWatt() {
    const watts = parseFloat(document.getElementById('elec-watt-input').value);
    const hours = parseFloat(document.getElementById('elec-hours-input').value) || 5;
    if (isNaN(watts) || watts <= 0) return alert('Enter a valid wattage');
    // Daily kWh = watts * hours / 1000, monthly = * 30
    const monthlyKwh = (watts * hours * 30) / 1000;
    showElecResults(monthlyKwh, null);
}

// --- AI Carbon Coach (Groq - Free & Fast) ---
const AI_API_KEY = 'YOUR_API_KEY_HERE';
const AI_MODEL = 'llama-3.1-8b-instant';
const AI_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

function initAiTab() {
    if (el.aiSetup) el.aiSetup.classList.add('hidden');
    if (el.aiChat) el.aiChat.classList.remove('hidden');
    if (state.aiHistory.length === 0) {
        state.aiHistory.push({ role: 'ai', text: getWelcomeMessage() });
        renderAiChat();
    }
}

function getWelcomeMessage() {
    const s = state.history;
    const total = s.reduce((a, x) => a + x.totalCo2g, 0);
    const dist = s.reduce((a, x) => a + x.totalDistanceKm, 0);
    if (s.length === 0) return "\u{1F44B} **Welcome to AI Carbon Coach!**\n\nI'm your personal carbon advisor. Start tracking some trips and I'll give you personalized insights and reduction tips.\n\nTry the quick suggestions below or ask me anything!";
    return `\u{1F44B} **Welcome back!**\n\nYou have **${s.length} sessions** tracked — **${Math.round(total)}g CO2** across **${dist.toFixed(1)} km**.\n\nAsk me for a weekly summary, reduction tips, or transport comparison!`;
}

function saveAiKey() {
    // Key is now hardcoded — this is kept for backward compatibility
    initAiTab();
}

function buildSystemPrompt() {
    const s = state.history;
    const total = s.reduce((a, x) => a + x.totalCo2g, 0);
    const dist = s.reduce((a, x) => a + x.totalDistanceKm, 0);
    const acts = {}; const actDist = {};
    s.forEach(x => {
        const a = x.dominantActivity || 'unknown';
        acts[a] = (acts[a] || 0) + 1;
        actDist[a] = (actDist[a] || 0) + x.totalDistanceKm;
    });
    const now = new Date();
    const week = s.filter(x => (now - new Date(x.startedAt)) < 7 * 86400000);
    const weekCO2 = week.reduce((a, x) => a + x.totalCo2g, 0);
    const recent = s.slice(0, 8).map(x => ({
        date: new Date(x.startedAt).toLocaleDateString('en-IN'),
        mode: x.dominantActivity,
        dist: x.totalDistanceKm.toFixed(2) + 'km',
        co2: Math.round(x.totalCo2g) + 'g'
    }));
    return `You are an AI Carbon Coach inside the Carbon Tracker mobile app.
You analyze the user's REAL travel tracking data and give personalized, actionable carbon reduction advice.

USER DATA:
- Total sessions: ${s.length}
- Total CO2 emitted: ${Math.round(total)}g (${(total/1000).toFixed(2)}kg)
- Total distance: ${dist.toFixed(2)} km
- This week: ${week.length} sessions, ${Math.round(weekCO2)}g CO2
- Activity counts: ${JSON.stringify(acts)}
- Distance by mode: ${JSON.stringify(actDist)}
- Recent sessions: ${JSON.stringify(recent)}

CO2 FACTORS (g/km): car=160, bus=68, motorcycle=72, train=14, walking/cycling/running=0
Grid intensity (India): 0.71 kg CO2/kWh

RULES:
- Be helpful and conversational. Answer ANY questions the user has, including calculating electricity emissions if they ask.
- Give data-driven answers based on actual numbers when available.
- If the user asks for personalized travel advice but has no tracking data, politely mention that tracking trips will enable more personalized advice, but STILL answer their question generally.
- Format with **bold** for key numbers.
- If asked to calculate emissions (e.g., from an electricity bill or appliance usage), perform the math for them using the India grid intensity (0.71 kg CO2/kWh).`;
}

async function callGemini(userMessage) {
    const messages = [{ role: 'system', content: buildSystemPrompt() }];
    const hist = state.aiHistory.filter(m => m.role !== 'system');
    hist.slice(-10).forEach(m => {
        messages.push({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text });
    });
    messages.push({ role: 'user', content: userMessage });
    try {
        const res = await fetch(AI_ENDPOINT, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${AI_API_KEY}`,
                'HTTP-Referer': 'https://carbontracker.app',
                'X-Title': 'Carbon Tracker'
            },
            body: JSON.stringify({
                model: AI_MODEL,
                messages,
                temperature: 0.7,
                max_tokens: 1024
            })
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            const msg = err?.error?.message || err?.message || JSON.stringify(err);
            console.error('Groq error:', res.status, msg);
            if (res.status === 401) return '❌ Invalid API key. Get a free key at console.groq.com';
            if (res.status === 429) return '❌ Rate limit hit. Wait a moment and try again.';
            return `❌ Error ${res.status}: ${msg}`;
        }
        const data = await res.json();
        return data?.choices?.[0]?.message?.content || 'No response from AI.';
    } catch (e) {
        console.error('AI API error:', e);
        return '❌ Network error. Check your connection.';
    }
}

function sendQuick(msg) {
    if (el.aiInput) el.aiInput.value = msg;
    sendAiMessage();
}

function renderAiChat() {
    const box = el.aiMessages;
    if (!box) return;
    box.innerHTML = '';
    state.aiHistory.forEach(m => {
        const div = document.createElement('div');
        if (m.role === 'user') {
            div.className = 'ai-user rounded-xl px-4 py-3 ml-8';
            div.innerHTML = `<p class="text-sm text-on-surface">${escapeHtml(m.text)}</p>`;
        } else {
            div.className = 'ai-bot rounded-xl px-4 py-3 mr-4';
            div.innerHTML = `<div class="flex items-start gap-2"><span class="material-symbols-outlined text-secondary text-base mt-0.5 shrink-0" style="font-variation-settings:'FILL' 1;">smart_toy</span><div class="ai-text text-[12px] leading-relaxed text-on-surface">${formatAiMarkdown(m.text)}</div></div>`;
        }
        box.appendChild(div);
    });
    if (state.aiLoading) {
        const loader = document.createElement('div');
        loader.className = 'ai-bot rounded-xl px-4 py-3 mr-4';
        loader.innerHTML = `<div class="flex items-center gap-3"><span class="material-symbols-outlined text-secondary text-base" style="font-variation-settings:'FILL' 1;">smart_toy</span><div class="flex gap-1.5"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div></div>`;
        box.appendChild(loader);
    }
    box.scrollTop = box.scrollHeight;
}

function formatAiMarkdown(text) {
    if (!text) return '';
    let h = escapeHtml(text);
    h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\*(.+?)\*/g, '<em>$1</em>');
    h = h.replace(/^[-•] (.+)$/gm, '<li>$1</li>');
    h = h.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');
    h = h.replace(/\n{2,}/g, '</p><p>');
    h = h.replace(/\n/g, '<br>');
    return '<p>' + h + '</p>';
}

function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = t;
    return d.innerHTML;
}

// --- Vision AI (Bill Scanner) ---
const VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';

function readImageAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = e => resolve(e.target.result); // full data URL
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

async function callVisionGroq(base64DataUrl, textPrompt) {
    const res = await fetch(AI_ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${AI_API_KEY}`
        },
        body: JSON.stringify({
            model: VISION_MODEL,
            messages: [{
                role: 'user',
                content: [
                    { type: 'image_url', image_url: { url: base64DataUrl } },
                    { type: 'text', text: textPrompt }
                ]
            }],
            temperature: 0.3,
            max_tokens: 1024
        })
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || `Error ${res.status}`);
    }
    const data = await res.json();
    return data?.choices?.[0]?.message?.content || 'No response.';
}

async function handleBillPhoto(input) {
    const file = input.files[0];
    if (!file) return;
    input.value = '';

    const preview = document.getElementById('scan-preview');
    const img = document.getElementById('scan-img');
    const loading = document.getElementById('scan-loading');
    const result = document.getElementById('scan-result');
    const resultText = document.getElementById('scan-result-text');

    // Show preview
    const dataUrl = await readImageAsBase64(file);
    img.src = dataUrl;
    preview.classList.remove('hidden');
    loading.classList.remove('hidden');
    result.classList.add('hidden');

    try {
        const prompt = `You are an AI Carbon Expert analyzing an electricity bill photo. 
DO NOT JUST OUTPUT NUMBERS. DO NOT SHOW YOUR CALCULATION STEPS. DO NOT SHOW YOUR WORK. DO NOT EXPLAIN HOW YOU CALCULATED IT.
You must ONLY output the final summarized response exactly matching the template below.

Extract the Units consumed (kWh) and the Total Amount (₹).
Calculate internally:
- Monthly CO2 = kWh × 0.71
- Daily CO2 = Monthly CO2 / 30
- Yearly CO2 = Monthly CO2 × 12
- Trees = Yearly CO2 / 21
- Car km = (Monthly CO2 × 1000) / 160

YOU MUST RETURN YOUR ANSWER USING EXACTLY THIS FORMAT AND NOTHING ELSE:
**📊 Bill Summary:** You used [Units] kWh this month, which costs about ₹[Amount].
**🌿 Carbon Footprint:** Your electricity usage generated [Monthly CO2] kg of CO2 this month. That's [Daily CO2] kg per day and [Yearly CO2] kg per year.
**💡 Impact:** To offset your yearly emissions, you would need to plant [Trees] trees. Your monthly emissions are equivalent to driving a petrol car for [Car km] km!
**🎯 How to reduce:** [Provide 1 brief actionable tip]`;

        const reply = await callVisionGroq(dataUrl, prompt);
        resultText.innerHTML = formatAiMarkdown(reply);
        result.classList.remove('hidden');
    } catch (e) {
        resultText.innerHTML = `<p class="text-error">❌ ${escapeHtml(e.message)}</p>`;
        result.classList.remove('hidden');
    } finally {
        loading.classList.add('hidden');
    }
}

// --- AI Chat Photo Attachment ---
let aiAttachedImage = null;

function handleAiPhoto(input) {
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    const reader = new FileReader();
    reader.onload = e => {
        aiAttachedImage = e.target.result;
        const thumb = document.getElementById('ai-img-thumb');
        const preview = document.getElementById('ai-img-preview');
        if (thumb) thumb.src = aiAttachedImage;
        if (preview) preview.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
}

function clearAiPhoto() {
    aiAttachedImage = null;
    const preview = document.getElementById('ai-img-preview');
    if (preview) preview.classList.add('hidden');
}

async function sendAiMessage() {
    const input = el.aiInput;
    if (!input) return;
    const msg = input.value.trim();
    if ((!msg && !aiAttachedImage) || state.aiLoading) return;
    const hasImage = !!aiAttachedImage;
    const imageData = aiAttachedImage;
    input.value = '';
    clearAiPhoto();

    const displayMsg = msg || '📷 Analyze this image';
    state.aiHistory.push({ role: 'user', text: displayMsg, hasImage });
    state.aiLoading = true;
    renderAiChat();

    let reply;
    try {
        if (hasImage) {
            const prompt = msg || `Analyze this image in the context of carbon emissions and electricity usage. Extract any relevant data and provide carbon footprint insights using India grid intensity (0.71 kg CO2/kWh).`;
            reply = await callVisionGroq(imageData, buildSystemPrompt() + '\n\nUser request: ' + prompt);
        } else {
            reply = await callGemini(msg);
        }
    } catch (e) {
        reply = `❌ ${e.message}`;
    }
    state.aiLoading = false;
    state.aiHistory.push({ role: 'ai', text: reply });
    renderAiChat();
}

// --- Boot ---
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
