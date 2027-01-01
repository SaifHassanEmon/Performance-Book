/* ============================================================
   Notifications Module
   Provides local browser push notifications for daily report reminders
   and prayer times, checking user settings stored in Dexie/IndexedDB.
   ============================================================ */

const Notifications = (() => {

  // Mock standard prayer times (normally obtained via GPS & API, fall back to these)
  const defaultPrayerTimes = [
    { name: 'Fajr', time: '04:30' },
    { name: 'Dhuhr', time: '12:30' },
    { name: 'Asr', time: '16:30' },
    { name: 'Maghrib', time: '18:45' },
    { name: 'Isha', time: '20:15' }
  ];

  let checkInterval = null;
  let lastCheckedDate = '';

  // Resolve prayer times from today's cached salat_timings if available
  function getTodayPrayerTimes(todayDateStr) {
    try {
      const prefix = `salat_timings_${todayDateStr}_`;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(prefix)) {
          const parsed = JSON.parse(localStorage.getItem(key));
          if (parsed && parsed.timings) {
            return ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
              .filter(name => parsed.timings[name])
              .map(name => ({ name, time: String(parsed.timings[name]).slice(0, 5) }));
          }
        }
      }
    } catch (e) {
      console.warn('Failed to read cached salat timings for notifications:', e);
    }
    return defaultPrayerTimes;
  }

  // Initialize notifications module
  async function init() {
    const hasNative = !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications);
    if (!hasNative && !('Notification' in window)) {
      console.log('This browser does not support desktop notifications');
      return;
    }

    // Run check once on start
    checkReminders();

    // Set interval to check every minute
    checkInterval = setInterval(checkReminders, 60000);
  }

  // Request notification permissions (Capacitor native or browser)
  async function requestPermission() {
    const LocalNotifications = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
    if (LocalNotifications && typeof LocalNotifications.requestPermissions === 'function') {
      const res = await LocalNotifications.requestPermissions();
      return res && res.display === 'granted';
    }
    if ('Notification' in window) {
      const permission = await Notification.requestPermission();
      return permission === 'granted';
    }
    return false;
  }

  // Main scheduler checks
  async function checkReminders() {
    const now = new Date();
    const currentHourStr = String(now.getHours()).padStart(2, '0');
    const currentMinStr = String(now.getMinutes()).padStart(2, '0');
    const currentTime = `${currentHourStr}:${currentMinStr}`;
    const todayDateStr = DB.getLocalDateString(now);

    const salatEnabled = await DB.getSetting('salatReminder') ?? false;
    const dailyEnabled = await DB.getSetting('dailyReminder') ?? false;

    const hasNative = !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications);
    const webGranted = 'Notification' in window && Notification.permission === 'granted';
    if (!hasNative && !webGranted) return;

    // 1. Salat Reminders
    if (salatEnabled) {
      const prayerTimes = getTodayPrayerTimes(todayDateStr);
      const match = prayerTimes.find(pt => pt.time === currentTime);
      if (match) {
        showNotification(
          `Time for ${match.name}`,
          `Assalamu Alaikum! It is time to perform ${match.name} prayer.`
        );
      }
    }

    // 2. Daily Report Reminders (fired at 9:00 PM if today's log is empty)
    if (dailyEnabled && currentTime === '21:00' && todayDateStr !== lastCheckedDate) {
      const year = now.getFullYear();
      const month = now.getMonth() + 1;
      const day = now.getDate();

      const rate = await DB.getDayCompletionRate(year, month, day);
      if (rate === 0) {
        showNotification(
          "Performance Book Reminder",
          "Assalamu Alaikum! Please don't forget to fill out your daily tracking logs for today."
        );
        lastCheckedDate = todayDateStr; // Avoid double triggering within the same minute
      }
    }
  }

  // Display the notification card
  async function showNotification(title, body) {
    const LocalNotifications = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
    if (LocalNotifications && typeof LocalNotifications.schedule === 'function') {
      try {
        await LocalNotifications.schedule({
          notifications: [{
            id: Math.floor(Date.now() % 2147483647),
            title,
            body,
            schedule: { at: new Date(Date.now() + 500) }
          }]
        });
        return;
      } catch (e) {
        console.warn('Capacitor LocalNotifications failed, falling back:', e);
      }
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, {
        body: body,
        icon: 'icons/icon-192.png'
      });
    }
  }

  return {
    init,
    requestPermission,
    showNotification
  };
})();

// Notifications module is exported globally. It will be initialized in app.js after DB init.
