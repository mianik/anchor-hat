/**
 * MailTransport (ARCHITECTURE.md §9) for auth-side transactional mail — signup verification
 * codes and password reset links. Deliberately separate from the outreach mail transport
 * (MAIL_TRANSPORT/SMTP_* env vars, workers/ only): that path sends cold email to prospects under
 * very different throttling rules, and conflating the two would tie a user waiting on a login
 * code to outreach's send-rate limits.
 *
 * Brevo's transactional API is a plain HTTPS call, unlike SMTP which needs a raw socket
 * Cloudflare's edge runtime can't reliably hold (§1) — so this runs directly from
 * `server/api/**`, synchronously, with no VPS worker hop.
 */

export interface MailMessage {
  to: string;
  toName?: string | null;
  subject: string;
  html: string;
  text: string;
}

export interface MailTransport {
  send(message: MailMessage): Promise<void>;
}

class BrevoMailTransport implements MailTransport {
  constructor(
    private readonly apiKey: string,
    private readonly senderEmail: string,
    private readonly senderName: string,
  ) {}

  async send(message: MailMessage): Promise<void> {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': this.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { email: this.senderEmail, name: this.senderName },
        to: [{ email: message.to, name: message.toName ?? undefined }],
        subject: message.subject,
        htmlContent: message.html,
        textContent: message.text,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Brevo send failed (${res.status}): ${body.slice(0, 500)}`);
    }
  }
}

/** No BREVO_API_KEY set — local dev without it wired up. Logs instead of sending, same shape as
 * the DataForSEO/Hunter.io mocks: real credentials required to actually spend/send. */
class ConsoleMailTransport implements MailTransport {
  async send(message: MailMessage): Promise<void> {
    console.log(JSON.stringify({
      evt: 'mail_send_skipped_no_transport',
      to: message.to,
      subject: message.subject,
      text: message.text,
    }));
  }
}

let transport: MailTransport | null = null;

export function useMailTransport(): MailTransport {
  if (transport) return transport;
  const config = useRuntimeConfig();
  transport = config.brevoApiKey
    ? new BrevoMailTransport(config.brevoApiKey, config.brevoSenderEmail, config.brevoSenderName)
    : new ConsoleMailTransport();
  return transport;
}
