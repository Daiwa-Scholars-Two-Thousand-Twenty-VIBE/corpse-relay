/**
 * Optional spontaneous courier — delivers Grand Reveal drops (and optional turn pings)
 * via Telegram or Discord/Slack/generic webhook. Silently no-ops if unconfigured.
 */

export async function sendNotification({ title, body, url = '' }) {
  const results = [];
  const text = [title, body, url].filter(Boolean).join('\n\n');

  const tgToken = process.env.TELEGRAM_BOT_TOKEN;
  const tgChatId = process.env.TELEGRAM_CHAT_ID;
  if (tgToken && tgChatId) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: tgChatId,
          text,
          disable_web_page_preview: false,
        }),
      });
      results.push({ channel: 'telegram', ok: res.ok, status: res.status });
    } catch (err) {
      results.push({ channel: 'telegram', ok: false, error: err.message });
    }
  }

  const webhookUrl = process.env.NOTIFY_WEBHOOK_URL;
  if (webhookUrl) {
    try {
      const isDiscord = /discord(?:app)?\.com\/api\/webhooks/i.test(webhookUrl);
      const isSlack = /hooks\.slack\.com/i.test(webhookUrl);
      const payload = isDiscord
        ? { content: text.slice(0, 1950) }
        : isSlack
        ? { text }
        : { title, body, url, text };

      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      results.push({ channel: 'webhook', ok: res.ok, status: res.status });
    } catch (err) {
      results.push({ channel: 'webhook', ok: false, error: err.message });
    }
  }

  return results;
}
