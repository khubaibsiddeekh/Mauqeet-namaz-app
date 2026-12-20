/* ============================================================
   MASJID NAMAZ CLOCK - APPLICATION LOGIC
   Depends on shared.js for MASJIDS, PRAYERS, and helpers.
   ============================================================ */

// ==================== STATE ====================

let currentMode = 'public';   // 'public' or 'admin'
let selectedMasjid = null;     // masjid id string
let pendingMasjid = null;      // used when waiting for password
let clockInterval = null;
let serverSyncInterval = null;
let notifiedEvents = {};       // track which notifications have been sent


// ==================== INITIALIZATION ====================

document.addEventListener('DOMContentLoaded', () => {
    loadTheme();
    renderMasjidGrid();
    setMode('public');
    refreshPushStatus();

    const params = new URLSearchParams(window.location.search);
    const masjidParam = params.get('masjid');
    if (masjidParam && MASJIDS.some(m => m.id === masjidParam)) {
        selectedMasjid = masjidParam;
        openPublicPortal();
    }
});


// ==================== THEME TOGGLE ====================

/**
 * Toggle between light (sun icon) and dark (moon icon) themes.
 */
function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const nextTheme = current === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    localStorage.setItem('namaz_theme', nextTheme);
}

function loadTheme() {
    const saved = localStorage.getItem('namaz_theme') || 'light';
    applyTheme(saved);
}

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const icon = document.getElementById('theme-icon');
    const btn = document.getElementById('theme-toggle');
    if (!icon || !btn) return;
    if (theme === 'dark') {
        icon.classList.remove('fa-sun');
        icon.classList.add('fa-moon');
        btn.title = 'Dark Theme Active (Click for Light)';
    } else {
        icon.classList.remove('fa-moon');
        icon.classList.add('fa-sun');
        btn.title = 'Light Theme Active (Click for Dark)';
    }
}


// ==================== NAVIGATION ====================

function showPage(pageId) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById(pageId).classList.add('active');
    window.scrollTo(0, 0);
}

function goHome() {
    if (clockInterval) clearInterval(clockInterval);
    if (serverSyncInterval) clearInterval(serverSyncInterval);
    clockInterval = null;
    serverSyncInterval = null;
    showPage('landing-page');
    selectedMasjid = null;
    setMode('public');
}


// ==================== MODE SELECTION ====================

function setMode(mode) {
    currentMode = mode;
    document.getElementById('btn-public-mode').classList.toggle('selected', mode === 'public');
    document.getElementById('btn-admin-mode').classList.toggle('selected', mode === 'admin');
}


// ==================== MASJID GRID ====================

function renderMasjidGrid() {
    const grid = document.getElementById('masjid-grid');
    grid.innerHTML = MASJIDS.map(m => `
        <div class="masjid-card" onclick="selectMasjid('${m.id}')">
            <div class="masjid-icon"><i class="fas ${m.icon}"></i></div>
            <div class="masjid-name">${m.name}</div>
            <div class="masjid-arrow"><i class="fas fa-chevron-right"></i></div>
        </div>
    `).join('');
}

function selectMasjid(masjidId) {
    if (currentMode === 'admin') {
        pendingMasjid = masjidId;
        openPasswordModal();
    } else {
        selectedMasjid = masjidId;
        openPublicPortal();
    }
}


// ==================== PASSWORD MODAL ====================

function openPasswordModal() {
    document.getElementById('password-modal').style.display = 'flex';
    document.getElementById('admin-password').value = '';
    document.getElementById('password-error').style.display = 'none';
    setTimeout(() => document.getElementById('admin-password').focus(), 50);
}

function closePasswordModal() {
    document.getElementById('password-modal').style.display = 'none';
    pendingMasjid = null;
}

function verifyPassword() {
    const input = document.getElementById('admin-password').value;
    if (input === ADMIN_PASSWORD) {
        document.getElementById('password-modal').style.display = 'none';
        selectedMasjid = pendingMasjid;
        pendingMasjid = null;
        openAdminPortal();
    } else {
        document.getElementById('password-error').style.display = 'block';
        document.getElementById('admin-password').value = '';
        document.getElementById('admin-password').focus();
    }
}

function togglePasswordVisibility() {
    const inp = document.getElementById('admin-password');
    const icon = document.getElementById('eye-icon');
    if (inp.type === 'password') {
        inp.type = 'text';
        icon.classList.replace('fa-eye', 'fa-eye-slash');
    } else {
        inp.type = 'password';
        icon.classList.replace('fa-eye-slash', 'fa-eye');
    }
}


// ==================== DATA SYNC HELPERS ====================

function getTimings(masjidId) {
    return getLocalCachedTimings(masjidId);
}

async function saveTimings(masjidId, timings) {
    localStorage.setItem('namaz_' + masjidId, JSON.stringify(timings));
    try {
        const res = await fetch(`/api/timings/${masjidId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(timings)
        });
        return res.ok;
    } catch (e) {
        return false;
    }
}


// ==================== NOTIFICATIONS & WEB PUSH ====================

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

async function getCurrentPushSubscription() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
    try {
        const reg = await navigator.serviceWorker.ready;
        return await reg.pushManager.getSubscription();
    } catch (e) {
        return null;
    }
}

async function refreshPushStatus() {
    const granted = ('Notification' in window) && Notification.permission === 'granted';
    const sub = granted ? await getCurrentPushSubscription() : null;
    updateNotificationUI(granted, Boolean(sub));
}

async function enableBackgroundNotifications(masjidScope = 'all') {
    if (!('Notification' in window)) {
        showToast('Notifications are not supported in this browser.');
        return;
    }

    const permission = Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();

    if (permission !== 'granted') {
        updateNotificationUI(false, false);
        showToast('Please allow notifications in browser settings.');
        return;
    }

    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        updateNotificationUI(true, false);
        showToast('Foreground notifications enabled (Push unsupported on this browser).');
        return;
    }

    try {
        const reg = await navigator.serviceWorker.ready;
        const keyRes = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
        if (!keyRes.ok) throw new Error('Failed to fetch VAPID key');
        const { publicKey } = await keyRes.json();

        let subscription = await reg.pushManager.getSubscription();
        if (!subscription) {
            const appServerKey = urlBase64ToUint8Array(publicKey);
            try {
                subscription = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: appServerKey
                });
            } catch (subErr) {
                // Re-subscribe if an old subscription used a different key
                const existing = await reg.pushManager.getSubscription();
                if (existing) await existing.unsubscribe();
                subscription = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: appServerKey
                });
            }
        }

        const targetMasjid = masjidScope || selectedMasjid || 'all';
        const saveRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                subscription: subscription.toJSON(),
                masjid_id: targetMasjid
            })
        });

        if (!saveRes.ok) throw new Error('Server rejected push subscription');

        localStorage.setItem('namaz_push_masjid', targetMasjid);
        updateNotificationUI(true, true);
        const label = targetMasjid === 'all' ? 'all masjids' : getMasjidName(targetMasjid);
        showToast(`Background alerts enabled for ${label}!`);
    } catch (err) {
        console.log('Web Push subscribe error:', err);
        updateNotificationUI(true, false);
        showToast('Foreground alerts enabled; server push requires HTTPS or localhost.');
    }
}

function requestNotificationPermission() {
    return enableBackgroundNotifications(selectedMasjid || 'all');
}

function updateNotificationUI(granted, pushSubscribed = false) {
    const homeBtn = document.getElementById('home-bg-notif-btn');
    if (homeBtn) {
        const homeSpan = homeBtn.querySelector('span');
        if (pushSubscribed) {
            homeBtn.classList.add('enabled');
            homeSpan.textContent = 'Background Notifications Enabled';
        } else {
            homeBtn.classList.remove('enabled');
            homeSpan.textContent = 'Enable Background Notifications';
        }
    }

    const info = document.getElementById('notification-info');
    const btn = document.getElementById('enable-notif-btn');
    if (!info || !btn) return;

    if (!('Notification' in window)) {
        info.querySelector('span').textContent = 'Browser notifications unavailable; on-screen 5-min alerts are active.';
        btn.style.display = 'none';
        return;
    }

    const savedMasjid = localStorage.getItem('namaz_push_masjid');
    if (pushSubscribed) {
        const isCurrentMasjid = selectedMasjid && savedMasjid === selectedMasjid;
        if (isCurrentMasjid) {
            info.querySelector('span').textContent = `Background alerts active for ${getMasjidName(selectedMasjid)} (even when locked or closed).`;
            btn.textContent = 'Alerts Active';
            btn.style.display = 'inline-block';
        } else {
            info.querySelector('span').textContent = 'Background alerts active. Click to switch alerts to this masjid.';
            btn.textContent = 'Enable Background Notifications';
            btn.style.display = 'inline-block';
        }
    } else if (granted) {
        info.querySelector('span').textContent = 'Enable background push alerts so notifications arrive even when closed.';
        btn.textContent = 'Enable Background Notifications';
        btn.style.display = 'inline-block';
    } else {
        info.querySelector('span').textContent = 'Get 5-min alerts before Azaan & Jamaath even when locked or closed.';
        btn.textContent = 'Enable Background Notifications';
        btn.style.display = 'inline-block';
    }
}

function sendNotification(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = new Date();
    const key = `${title}_${now.getHours()}:${now.getMinutes()}`;
    if (notifiedEvents[key]) return;
    notifiedEvents[key] = true;
    setTimeout(() => { delete notifiedEvents[key]; }, 3600000);

    new Notification(title, { body, tag: key, requireInteraction: false });
}

function checkAndSendNotifications(timings) {
    const nm = nowMinutes();
    const masjidName = getMasjidName(selectedMasjid);
    const alertBanner = document.getElementById('public-alert-banner');
    const alertText = document.getElementById('public-alert-text');
    let activeAlert = null;

    PRAYERS.forEach(p => {
        const azaanMin = timeToMinutes(timings[p.id].azaan);
        const prayerMin = timeToMinutes(timings[p.id].prayer);

        // Within 5 min before azaan
        if (nm >= azaanMin - 5 && nm < azaanMin) {
            const left = azaanMin - nm;
            activeAlert = `${p.name} Azaan in ${left} minute${left === 1 ? '' : 's'} (${formatTime12(timings[p.id].azaan)})`;
            if (nm === azaanMin - 5) {
                sendNotification(
                    `${p.name} Azaan Soon - ${masjidName}`,
                    `${p.name} Azaan will be called in 5 minutes at ${formatTime12(timings[p.id].azaan)}`
                );
            }
        }

        // Within 5 min before prayer
        if (nm >= prayerMin - 5 && nm < prayerMin) {
            const left = prayerMin - nm;
            activeAlert = `${p.name} Prayer starts in ${left} minute${left === 1 ? '' : 's'} (${formatTime12(timings[p.id].prayer)})`;
            if (nm === prayerMin - 5) {
                sendNotification(
                    `${p.name} Prayer Soon - ${masjidName}`,
                    `${p.name} prayer starts in 5 minutes at ${formatTime12(timings[p.id].prayer)}`
                );
            }
        }
    });

    if (alertBanner && alertText) {
        if (activeAlert) {
            alertText.textContent = activeAlert;
            alertBanner.style.display = 'flex';
        } else {
            alertBanner.style.display = 'none';
        }
    }
}


// ==================== PUBLIC PORTAL ====================

async function openPublicPortal() {
    showPage('public-page');
    document.getElementById('public-masjid-name').textContent = getMasjidName(selectedMasjid);
    document.getElementById('public-board-link').href = `board.html?masjid=${selectedMasjid}`;

    const result = await fetchServerTimings(selectedMasjid);
    applyPublicTimings(result.timings);

    refreshPushStatus();
    startClock('public');

    if (serverSyncInterval) clearInterval(serverSyncInterval);
    serverSyncInterval = setInterval(async () => {
        if (selectedMasjid) {
            const synced = await fetchServerTimings(selectedMasjid);
            applyPublicTimings(synced.timings);
        }
    }, 5000);
}

function applyPublicTimings(timings) {
    document.getElementById('public-seher-start').textContent = formatTime12(timings.seher.start);
    document.getElementById('public-seher-end').textContent = formatTime12(timings.seher.end);
    document.getElementById('public-iftar-time').textContent = formatTime12(timings.iftar);
    renderPrayerTable('public-prayer-table', timings);
    updatePrayerBanner(timings);
}

function renderPrayerTable(containerId, timings) {
    const container = document.getElementById(containerId);
    const status = getPrayerStatus(timings);
    const nm = nowMinutes();

    let html = `
        <div class="prayer-row header-row">
            <div>Prayer</div>
            <div style="text-align:center">Azaan</div>
            <div style="text-align:center">Prayer</div>
        </div>
    `;

    PRAYERS.forEach((p, idx) => {
        const prayerMin = timeToMinutes(timings[p.id].prayer);
        let rowClass = '';
        if (idx === status.activeIndex) rowClass = 'active-prayer';
        else if (status.type === 'next' && idx === status.nextIndex) rowClass = 'active-prayer';
        else if (nm > prayerMin + 1 && idx < (status.activeIndex === -1 ? (status.nextIndex ?? 99) : status.activeIndex)) {
            rowClass = 'passed-prayer';
        }

        html += `
            <div class="prayer-row ${rowClass}">
                <div class="prayer-name">
                    <span class="prayer-dot"></span>
                    ${p.icon} ${p.name}
                </div>
                <div class="azaan-time">${formatTime12(timings[p.id].azaan)}</div>
                <div class="prayer-time">${formatTime12(timings[p.id].prayer)}</div>
            </div>
        `;
    });

    container.innerHTML = html;
}


// ==================== CLOCK & UPDATES ====================

function startClock(prefix) {
    if (clockInterval) clearInterval(clockInterval);

    function tick() {
        const now = new Date();
        const timeStr = now.toLocaleTimeString('en-US', { hour12: true, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        document.getElementById(`${prefix}-live-time`).textContent = timeStr;
        document.getElementById(`${prefix}-live-date`).textContent = getFormattedDate(now);
        document.getElementById(`${prefix}-hijri-date`).textContent = getFormattedHijriFull(now);

        if (!selectedMasjid) return;
        const currentTimings = getTimings(selectedMasjid);

        if (prefix === 'public') {
            updatePrayerBanner(currentTimings);
            renderPrayerTable('public-prayer-table', currentTimings);
            checkAndSendNotifications(currentTimings);
        } else if (prefix === 'admin') {
            renderPrayerTable('admin-prayer-table', currentTimings);
        }
    }

    tick();
    clockInterval = setInterval(tick, 1000);
}

function updatePrayerBanner(timings) {
    const status = getPrayerStatus(timings);
    const statusDiv = document.getElementById('public-prayer-status');
    const countdownDiv = document.getElementById('public-countdown');

    let statusHTML = '';
    switch (status.type) {
        case 'pre-azaan':
            statusHTML = `
                <div class="status-label">Upcoming Azaan</div>
                <div class="status-prayer">${status.current.icon} ${status.message}</div>
                <div class="status-time">${status.subMessage}</div>
            `;
            break;
        case 'azaan-called':
            statusHTML = `
                <div class="status-label">Azaan Called</div>
                <div class="status-prayer">${status.current.icon} ${status.current.name}</div>
                <div class="status-time">${status.subMessage}</div>
            `;
            break;
        case 'pre-prayer':
            statusHTML = `
                <div class="status-label">Prayer Starting Soon</div>
                <div class="status-prayer">${status.current.icon} ${status.message}</div>
                <div class="status-time">${status.subMessage}</div>
            `;
            break;
        case 'praying':
            statusHTML = `
                <div class="status-label">Prayer Time</div>
                <div class="status-prayer">${status.current.icon} ${status.current.name}</div>
                <div class="status-time">${status.message}</div>
            `;
            break;
        case 'next':
            statusHTML = `
                <div class="status-label">Next Prayer</div>
                <div class="status-prayer">${status.next.icon} ${status.message}</div>
                <div class="status-time">${status.subMessage}</div>
            `;
            break;
    }

    statusDiv.innerHTML = statusHTML;

    if (status.countdownTarget !== undefined) {
        const now = new Date();
        const nm = nowMinutes(now);
        let diff = status.countdownTarget - nm;
        if (diff < 0) diff += 1440;
        const h = Math.floor(diff / 60);
        const m = diff % 60;
        const s = 60 - now.getSeconds();
        const countdownStr = h > 0 ? `${h}h ${m}m` : `${m}m ${s < 60 ? s : 0}s`;

        countdownDiv.innerHTML = `
            <div class="countdown-value">${countdownStr}</div>
            <div class="countdown-label">Remaining</div>
        `;
    } else {
        countdownDiv.innerHTML = `
            <div class="countdown-value">Now</div>
            <div class="countdown-label">Prayer Time</div>
        `;
    }
}


// ==================== ADMIN PORTAL ====================

async function openAdminPortal() {
    showPage('admin-page');
    document.getElementById('admin-masjid-name').textContent = getMasjidName(selectedMasjid);
    document.getElementById('admin-board-link').href = `board.html?masjid=${selectedMasjid}`;

    const result = await fetchServerTimings(selectedMasjid);
    populateAdminForm(result.timings);
    startClock('admin');
}

function populateAdminForm(timings) {
    document.getElementById('edit-seher-start').value = timings.seher.start;
    document.getElementById('edit-seher-end').value = timings.seher.end;
    document.getElementById('edit-iftar').value = timings.iftar;

    const fieldsContainer = document.getElementById('admin-prayer-fields');
    fieldsContainer.innerHTML = PRAYERS.map(p => `
        <h4 class="edit-section-title">${p.icon} ${p.name}</h4>
        <div class="edit-row">
            <label>${p.name} Azaan</label>
            <input type="time" id="edit-${p.id}-azaan" value="${timings[p.id].azaan}">
        </div>
        <div class="edit-row">
            <label>${p.name} Prayer</label>
            <input type="time" id="edit-${p.id}-prayer" value="${timings[p.id].prayer}">
        </div>
    `).join('');

    renderPrayerTable('admin-prayer-table', timings);
}

async function saveAdminChanges(e) {
    e.preventDefault();

    const timings = {
        seher: {
            start: document.getElementById('edit-seher-start').value,
            end:   document.getElementById('edit-seher-end').value
        },
        iftar: document.getElementById('edit-iftar').value
    };

    PRAYERS.forEach(p => {
        timings[p.id] = {
            azaan:  document.getElementById(`edit-${p.id}-azaan`).value,
            prayer: document.getElementById(`edit-${p.id}-prayer`).value
        };
    });

    const synced = await saveTimings(selectedMasjid, timings);
    renderPrayerTable('admin-prayer-table', timings);
    showToast(synced ? 'Saved & synced to Digital Board!' : 'Saved locally (start server.py to sync Board).');
}

async function resetToDefaults() {
    localStorage.removeItem('namaz_' + selectedMasjid);
    let synced = false;
    try {
        const res = await fetch(`/api/reset/${selectedMasjid}`, { method: 'POST' });
        synced = res.ok;
    } catch (e) { /* offline mode */ }
    const result = await fetchServerTimings(selectedMasjid);
    populateAdminForm(result.timings);
    showToast(synced ? 'Reset & synced to Digital Board!' : 'Reset to default timings.');
}


// ==================== TOAST ====================

function showToast(message) {
    const toast = document.getElementById('toast');
    document.getElementById('toast-message').textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}
