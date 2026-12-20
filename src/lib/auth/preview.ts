/**
 * Optional server-side OAuth client configuration.
 *
 * The public source tree intentionally contains no shared preview credentials.
 * Configure a dedicated client through GROK_AUTH_CLIENT_ID and
 * GROK_AUTH_CLIENT_SECRET in the deployment environment when OAuth is enabled.
 */
export const PREVIEW_CLIENT_ID = "";
export const PREVIEW_CLIENT_SECRET = "";

/** Default issuer for the optional OAuth broker integration. */
export const GROK_ISSUER_DEFAULT = "https://auth.grok.me";

/** Host patterns accepted by the hosted preview integration. */
export const PREVIEW_ALLOWED_HOSTS = ["*.grok-sandbox.com"] as const;
