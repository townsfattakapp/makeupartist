import 'server-only';

// WhatsApp Business (Cloud) API settings, read from the environment each time they are needed
// so a restart is the only step after changing them. Secret values never leave this module.

export const DEFAULT_GRAPH_VERSION = 'v24.0';

export interface WhatsAppConfig {
  token: string | null;
  phoneNumberId: string | null;
  appSecret: string | null;
  verifyToken: string | null;
  graphVersion: string;
  apiBase: string;
  /** Token and phone number ID are set: messages can be sent. */
  canSend: boolean;
  /** App secret and verify token are set: the webhook can receive messages and delivery updates. */
  canReceive: boolean;
}

const val = (k: string) => {
  const v = process.env[k]?.trim();
  return v ? v : null;
};

export function whatsappConfig(): WhatsAppConfig {
  const token = val('WHATSAPP_CLOUD_TOKEN');
  const phoneNumberId = val('WHATSAPP_PHONE_NUMBER_ID');
  const appSecret = val('WHATSAPP_APP_SECRET');
  const verifyToken = val('WHATSAPP_VERIFY_TOKEN');
  const version = val('WHATSAPP_GRAPH_VERSION') ?? DEFAULT_GRAPH_VERSION;
  return {
    token,
    phoneNumberId,
    appSecret,
    verifyToken,
    graphVersion: /^v\d+\.\d+$/.test(version) ? version : DEFAULT_GRAPH_VERSION,
    apiBase: (val('WHATSAPP_API_BASE') ?? 'https://graph.facebook.com').replace(/\/+$/, ''),
    canSend: !!(token && phoneNumberId),
    canReceive: !!(appSecret && verifyToken),
  };
}

/** Which settings are present, for the Integrations page. Booleans only, never values. */
export function whatsappEnvPresence() {
  return {
    WHATSAPP_CLOUD_TOKEN: !!val('WHATSAPP_CLOUD_TOKEN'),
    WHATSAPP_PHONE_NUMBER_ID: !!val('WHATSAPP_PHONE_NUMBER_ID'),
    WHATSAPP_APP_SECRET: !!val('WHATSAPP_APP_SECRET'),
    WHATSAPP_VERIFY_TOKEN: !!val('WHATSAPP_VERIFY_TOKEN'),
    CRON_SECRET: !!val('CRON_SECRET'),
  };
}
