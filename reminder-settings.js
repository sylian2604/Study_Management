'use strict';

function remindersPanel() {
  const configured = Boolean(window.SM_ACCOUNT_CONFIG?.vapidPublicKey);
  return `<section class="panel stack section"><h2>Deadline reminders</h2>
    <p>9:00 AM and 7:00 PM (Vietnam time) on each of the three days before the deadline, on the day itself, and for three days after if it is still open.</p>
    <p class="muted">${!smAccount.user ? 'Sign in to sync tasks and set up notifications.' :
      !configured ? 'Browser notifications have yet to be configured on the server.' :
      'Manage notifications for this browser.'}</p>
    ${configured && smAccount.user ? '<div class="actions"><button type="button" data-push="on">Enable notifications</button>' +
      '<button type="button" class="secondary" data-push="off">Turn off for this browser</button></div>' : ''}
    <p class="status" id="reminder-status" role="status"></p></section>`;
}

function handleReminderClick(button) {
  if (!button.dataset.push) return false;
  void performAction(button, async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      throw new Error('This browser does not support Web Push at this address.');
    }
    const status = button.closest('section').querySelector('[role="status"]');
    const turningOn = button.dataset.push === 'on';
    if (turningOn && (await Notification.requestPermission()) !== 'granted') {
      throw new Error('Allow notifications in your browser settings.');
    }
    if (turningOn) await navigator.serviceWorker.register('./reminder-worker.js');
    const registration = await navigator.serviceWorker.getRegistration('./');
    let subscription = await registration?.pushManager.getSubscription();
    if (turningOn) {
      if (!registration) throw new Error('Could not subscribe to Web Push.');
      await navigator.serviceWorker.ready;
      subscription ||= await registration.pushManager.subscribe({userVisibleOnly: true,
        applicationServerKey: window.SM_ACCOUNT_CONFIG.vapidPublicKey});
      await smAccount.savePushSubscription(subscription);
    } else if (subscription) {
      await smAccount.removePushSubscription(subscription.endpoint);
      await subscription.unsubscribe();
    }
    if (status?.isConnected) status.textContent = turningOn ? 'Notifications enabled for this browser.' : 'Notifications turned off.';
  });
  return true;
}
