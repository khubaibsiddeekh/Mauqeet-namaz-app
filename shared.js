/* ============================================================
   MASJID NAMAZ CLOCK - SHARED DATA & PRAYER CALCULATIONS
   Used by both the main app (index.html) and Digital Board (board.html).
   ============================================================ */

const ADMIN_PASSWORD = '282900';

const MASJIDS = [
    { id: 'masjid-e-bilal',          name: 'Masjid-e-Bilal',          icon: 'fa-mosque' },
    { id: 'masjid-e-quba',           name: 'Masjid-e-Quba',           icon: 'fa-mosque' },
    { id: 'masjid-e-amina',          name: 'Masjid-e-Amina',          icon: 'fa-mosque' },
    { id: 'masjid-e-madinah',        name: 'Masjid-e-Madinah',        icon: 'fa-mosque' },
    { id: 'masjid-e-sadiq-ul-ameen', name: 'Masjid-e-Sadiq ul Ameen', icon: 'fa-mosque' },
    { id: 'masjid-e-kaunain',        name: 'Masjid-e-Kaunain',        icon: 'fa-mosque' },
];

const PRAYERS = [
    { id: 'fajr',    name: 'Fajr',    icon: '🌅' },
    { id: 'zuhr',    name: 'Zuhr',    icon: '☀️' },
    { id: 'asr',     name: 'Asr',     icon: '🌤️' },
    { id: 'maghrib', name: 'Maghrib', icon: '🌇' },
    { id: 'isha',    name: 'Isha',    icon: '🌙' },
];

const DEFAULT_TIMINGS = {
    'masjid-e-bilal': {
        fajr:    { azaan: '05:15', prayer: '05:45' },
        zuhr:    { azaan: '13:00', prayer: '13:30' },
        asr:     { azaan: '16:30', prayer: '17:00' },
        maghrib: { azaan: '18:10', prayer: '18:15' },
        isha:    { azaan: '19:30', prayer: '20:00' },
        seher:   { start: '04:30', end: '05:10' },
        iftar:   '18:10'
    },
    'masjid-e-quba': {
        fajr:    { azaan: '05:10', prayer: '05:40' },
        zuhr:    { azaan: '13:05', prayer: '13:35' },
        asr:     { azaan: '16:35', prayer: '17:05' },
        maghrib: { azaan: '18:12', prayer: '18:17' },
        isha:    { azaan: '19:35', prayer: '20:05' },
        seher:   { start: '04:25', end: '05:05' },
        iftar:   '18:12'
    },
    'masjid-e-amina': {
        fajr:    { azaan: '05:20', prayer: '05:50' },
        zuhr:    { azaan: '13:10', prayer: '13:40' },
        asr:     { azaan: '16:25', prayer: '16:55' },
        maghrib: { azaan: '18:08', prayer: '18:13' },
        isha:    { azaan: '19:40', prayer: '20:10' },
        seher:   { start: '04:35', end: '05:15' },
        iftar:   '18:08'
    },
    'masjid-e-madinah': {
        fajr:    { azaan: '05:12', prayer: '05:42' },
        zuhr:    { azaan: '13:00', prayer: '13:30' },
        asr:     { azaan: '16:30', prayer: '17:00' },
        maghrib: { azaan: '18:15', prayer: '18:20' },
        isha:    { azaan: '19:45', prayer: '20:15' },
        seher:   { start: '04:28', end: '05:08' },
        iftar:   '18:15'
    },
    'masjid-e-sadiq-ul-ameen': {
        fajr:    { azaan: '05:18', prayer: '05:48' },
        zuhr:    { azaan: '13:05', prayer: '13:35' },
        asr:     { azaan: '16:28', prayer: '16:58' },
        maghrib: { azaan: '18:10', prayer: '18:15' },
        isha:    { azaan: '19:35', prayer: '20:05' },
        seher:   { start: '04:32', end: '05:12' },
        iftar:   '18:10'
    },
    'masjid-e-kaunain': {
        fajr:    { azaan: '05:15', prayer: '05:45' },
        zuhr:    { azaan: '13:00', prayer: '13:30' },
        asr:     { azaan: '16:30', prayer: '17:00' },
        maghrib: { azaan: '18:12', prayer: '18:17' },
        isha:    { azaan: '19:30', prayer: '20:00' },
        seher:   { start: '04:30', end: '05:10' },
        iftar:   '18:12'
    },
};

const HIJRI_MONTHS = [
    '', 'Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani',
    'Jumada al-Ula', 'Jumada al-Thani', 'Rajab', "Sha'ban",
    'Ramadan', 'Shawwal', "Dhul Qa'dah", 'Dhul Hijjah'
];

const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_EN = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
];

function getMasjidName(masjidId) {
    const m = MASJIDS.find(x => x.id === masjidId);
    return m ? m.name : masjidId;
}

function timeToMinutes(timeStr) {
    if (!timeStr) return 0;
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
}

function nowMinutes(now = new Date()) {
    return now.getHours() * 60 + now.getMinutes();
}

function formatTime12(time24) {
    if (!time24) return '--:--';
    let [h, m] = time24.split(':').map(Number);
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}

/**
 * Convert a Gregorian date to its approximate tabular Hijri date.
 */
function gregorianToHijri(gYear, gMonth, gDay) {
    const a = Math.floor((14 - gMonth) / 12);
    const y = gYear + 4800 - a;
    const m = gMonth + 12 * a - 3;
    const jd = gDay + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4)
        - Math.floor(y / 100) + Math.floor(y / 400) - 32045;

    let l = jd - 1948440 + 10632;
    const n = Math.floor((l - 1) / 10631);
    l = l - 10631 * n + 354;
    const j = (Math.floor((10985 - l) / 5316)) * (Math.floor((50 * l) / 17719))
        + (Math.floor(l / 5670)) * (Math.floor((43 * l) / 15238));
    l = l - (Math.floor((30 - j) / 15)) * (Math.floor((17719 * j) / 50))
        - (Math.floor(j / 16)) * (Math.floor((15238 * j) / 43)) + 29;
    const month = Math.floor((24 * l) / 709);
    const day = l - Math.floor((709 * month) / 24);
    const year = 30 * n + j - 30;
    return { year, month, day };
}

function getFormattedDate(now) {
    return `${DAYS_OF_WEEK[now.getDay()]}, ${now.getDate()} ${MONTHS_EN[now.getMonth()]} ${now.getFullYear()}`;
}

function getFormattedHijriFull(now) {
    const h = gregorianToHijri(now.getFullYear(), now.getMonth() + 1, now.getDate());
    return `${DAYS_OF_WEEK[now.getDay()]}, ${h.day} ${HIJRI_MONTHS[h.month]} ${h.year} AH`;
}

/**
 * Determine the current prayer state:
 * - 5 min before Azaan -> pre-azaan alert
 * - Between Azaan and 5 min before Prayer -> azaan-called
 * - 5 min before Prayer -> pre-prayer alert
 * - Prayer minute (0..1 min) -> praying
 * - >= 1 min after Prayer -> "The next prayer is <Next>" with Azaan & Prayer time below
 */
function getPrayerStatus(timings, now = new Date()) {
    const nm = nowMinutes(now);

    for (let i = 0; i < PRAYERS.length; i++) {
        const p = PRAYERS[i];
        const azaanMin = timeToMinutes(timings[p.id].azaan);
        const prayerMin = timeToMinutes(timings[p.id].prayer);

        if (nm >= azaanMin - 5 && nm < azaanMin) {
            return {
                type: 'pre-azaan',
                current: p,
                message: `${p.name} Azaan in ${azaanMin - nm} min`,
                subMessage: `Azaan: ${formatTime12(timings[p.id].azaan)}  •  Prayer: ${formatTime12(timings[p.id].prayer)}`,
                countdownTarget: azaanMin,
                activeIndex: i,
            };
        }

        if (nm >= azaanMin && nm < prayerMin) {
            const diff = prayerMin - nm;
            if (diff <= 5) {
                return {
                    type: 'pre-prayer',
                    current: p,
                    message: `${p.name} prayer starts in ${diff} min`,
                    subMessage: `Azaan: ${formatTime12(timings[p.id].azaan)}  •  Prayer: ${formatTime12(timings[p.id].prayer)}`,
                    countdownTarget: prayerMin,
                    activeIndex: i,
                };
            }
            return {
                type: 'azaan-called',
                current: p,
                message: `${p.name} Azaan has been called`,
                subMessage: `Prayer starts at ${formatTime12(timings[p.id].prayer)}`,
                countdownTarget: prayerMin,
                activeIndex: i,
            };
        }

        if (nm >= prayerMin && nm < prayerMin + 1) {
            return {
                type: 'praying',
                current: p,
                message: `${p.name} prayer time has started`,
                subMessage: `Azaan: ${formatTime12(timings[p.id].azaan)}  •  Prayer: ${formatTime12(timings[p.id].prayer)}`,
                activeIndex: i,
            };
        }

        if (nm >= prayerMin + 1 && i < PRAYERS.length - 1) {
            const nextPrayer = PRAYERS[i + 1];
            const nextAzaanMin = timeToMinutes(timings[nextPrayer.id].azaan);
            if (nm < nextAzaanMin - 5) {
                return {
                    type: 'next',
                    current: p,
                    next: nextPrayer,
                    message: `The next prayer is ${nextPrayer.name}`,
                    subMessage: `Azaan: ${formatTime12(timings[nextPrayer.id].azaan)}  •  Prayer: ${formatTime12(timings[nextPrayer.id].prayer)}`,
                    countdownTarget: nextAzaanMin,
                    activeIndex: -1,
                    nextIndex: i + 1,
                };
            }
        }
    }

    const fajrAzaan = timeToMinutes(timings.fajr.azaan);
    return {
        type: 'next',
        current: PRAYERS[4],
        next: PRAYERS[0],
        message: 'The next prayer is Fajr',
        subMessage: `Azaan: ${formatTime12(timings.fajr.azaan)}  •  Prayer: ${formatTime12(timings.fajr.prayer)}`,
        countdownTarget: fajrAzaan < nm ? fajrAzaan + 1440 : fajrAzaan,
        activeIndex: -1,
        nextIndex: 0,
    };
}

function getLocalCachedTimings(masjidId) {
    const stored = localStorage.getItem('namaz_' + masjidId);
    if (stored) {
        try {
            return JSON.parse(stored);
        } catch (e) { /* fall back to default */ }
    }
    return JSON.parse(JSON.stringify(DEFAULT_TIMINGS[masjidId]));
}

async function fetchServerTimings(masjidId) {
    try {
        const res = await fetch(`/api/timings/${masjidId}`, { cache: 'no-store' });
        if (res.ok) {
            const timings = await res.json();
            localStorage.setItem('namaz_' + masjidId, JSON.stringify(timings));
            return { timings, online: true };
        }
    } catch (e) { /* offline or file:// fallback */ }
    return { timings: getLocalCachedTimings(masjidId), online: false };
}
