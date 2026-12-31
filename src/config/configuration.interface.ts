export interface AppConfiguration {
  app: {
    name: string;
    port: number;
    environment: string;
    corsOrigins: string[];
    dashboardUrl: string;
  };
  database: {
    url: string;
  };
  auth: {
    accessSecret: string;
    accessTtlSeconds: number;
    refreshTtlWebDays: number;
    refreshTtlMobileDays: number;
    impersonationTtlMinutes: number;
    /** 32 bytes as 64 hex characters. */
    mfaEncryptionKey: string;
  };
  storage: {
    /** Uploaded photos. In production this must be a volume that survives a deploy. */
    uploadDir: string;
  };
  push: {
    /** Only needed when "enhanced push security" is on in the Expo account. */
    expoAccessToken?: string;
  };
  mail: {
    host: string;
    port: number;
    user: string;
    password: string;
    from: string;
  };
}
