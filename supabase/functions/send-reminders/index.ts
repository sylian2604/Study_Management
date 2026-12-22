import { createClient } from 'npm:@supabase/supabase-js@2.106.2';
import webPush from 'npm:web-push@3.6.7';

type Entry = { id: string; title: string; due_at: string };
type Subscription = { endpoint: string; p256dh: string; auth: string };
type Destination = { name: string; send: (entry: Entry, tag: string) => Promise<void> };

function config(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error('Missing configuration: ' + name);
  return value;
}

function providerEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com',
        'wns2-bl2p.notify.windows.com'].includes(url.hostname);
  } catch {
    return false;
  }
}

const isOverdue = (entry: Entry) => new Date(entry.due_at) < new Date();

function reminderSlot(now: Date) {
  const local = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const date = local.toISOString().slice(0, 10);
  const hour = local.getUTCHours();
  // Cron polls every five minutes, so transient provider failures can retry within the slot.
  if ((hour !== 9 && hour !== 19) || local.getUTCMinutes() >= 20) return null;
  const shift = (days: number) => {
    const next = new Date(date + 'T00:00:00+07:00');
    next.setUTCDate(next.getUTCDate() + days);
    return next.toISOString();
  };
  // Three days overdue, today, and the next three days.
  return {key: date + '-' + hour, from: shift(-3), until: shift(4)};
}

Deno.serve(async request => {
  const secret = Deno.env.get('SM_REMINDER_CRON_SECRET');
  if (!secret || request.method !== 'POST' || request.headers.get('authorization') !== 'Bearer ' + secret) {
    return new Response('Unauthorized', { status: 401 });
  }
  const slot = reminderSlot(new Date());
  if (!slot) return Response.json({ checked: 0 });
  try {
    // Demo delivery is restricted to the configured account and fixed email recipient.
    const owner = config('SM_REMINDER_OWNER_ID');
    const to = config('SM_REMINDER_TO');
    const from = config('SM_REMINDER_FROM');
    const resend = config('RESEND_API_KEY');
    const client = createClient(config('SUPABASE_URL'), config('SUPABASE_SERVICE_ROLE_KEY'));
    const results = await Promise.all([
      client.from('sm_planner_entries').select('id,title,due_at').eq('user_id', owner).eq('kind', 'task').eq('done', false)
        .gte('due_at', slot.from).lt('due_at', slot.until),
      client.from('sm_push_subscriptions').select('endpoint,p256dh,auth').eq('user_id', owner),
    ]);
    for (const result of results) if (result.error) throw result.error;
    const subscriptions = (results[1].data || []) as Subscription[];
    const destinations: Destination[] = [{
      name: 'email',
      send: async (entry, tag) => {
        const formatted = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short',
        }).format(new Date(entry.due_at));
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST', redirect: 'error',
          headers: { Authorization: 'Bearer ' + resend, 'Content-Type': 'application/json', 'Idempotency-Key': tag },
          body: JSON.stringify({ from, to: [to], subject: isOverdue(entry) ? 'Your_Space: overdue task' : 'Your_Space: deadline reminder',
            text: entry.title + (isOverdue(entry) ? '\nOverdue since: ' : '\nDue: ') + formatted + ' (Vietnam time)' }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new Error('Email provider returned ' + response.status);
      },
    }];
    if (subscriptions.length) {
      webPush.setVapidDetails(config('SM_VAPID_CONTACT'), config('SM_VAPID_PUBLIC_KEY'), config('SM_VAPID_PRIVATE_KEY'));
      for (const subscription of subscriptions.filter(row => providerEndpoint(row.endpoint))) {
        destinations.push({name: subscription.endpoint, send: async (entry, tag) => {
          try {
            await webPush.sendNotification({
              endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth },
            }, JSON.stringify({ title: (isOverdue(entry) ? 'Overdue: ' : '') + entry.title, tag }), { TTL: 1200, timeout: 10_000 });
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode;
            if (status !== 404 && status !== 410) throw error;
            const {error: removeError} = await client.from('sm_push_subscriptions').delete()
              .eq('user_id', owner).eq('endpoint', subscription.endpoint);
            if (removeError) throw removeError;
          }
        }});
      }
    }
    let sent = 0;
    let failed = 0;
    for (const entry of (results[0].data || []) as Entry[]) {
      for (const destination of destinations) {
        const lease = crypto.randomUUID();
        const delivery = {user_id: owner, entry_id: entry.id, slot: slot.key, destination: destination.name, lease};
        const {data, error} = await client.rpc('sm_claim_reminder', {
          owner_id: owner, task_id: entry.id, job_slot: slot.key, target: destination.name, token: lease,
        });
        if (error?.code === '23503' || (!error && !data)) continue;
        if (error) throw error;
        try {
          const latest = await client.from('sm_planner_entries').select('id,title,due_at')
            .eq('user_id', owner).eq('id', entry.id).eq('kind', 'task').eq('done', false)
            .gte('due_at', slot.from).lt('due_at', slot.until).maybeSingle();
          if (latest.error) throw latest.error;
          if (!latest.data) continue;
          await destination.send(latest.data as Entry, entry.id + '/' + slot.key);
          const marked = await client.from('sm_reminder_deliveries')
            .update({delivered_at: new Date().toISOString()}).match(delivery);
          if (marked.error) throw marked.error;
          sent++;
        } catch {
          const released = await client.from('sm_reminder_deliveries').delete().match(delivery);
          if (released.error) throw released.error;
          failed++;
        }
      }
    }
    return Response.json({sent, failed}, {status: failed ? 502 : 200});
  } catch (error) {
    console.error('Reminder run failed', error instanceof Error ? error.message : 'Database error');
    return Response.json({error: 'Reminder run failed'}, {status: 500});
  }
});
