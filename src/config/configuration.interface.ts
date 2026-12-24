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
  mail: {
    host: string;
    port: number;
    user: string;
    password: string;
    from: string;
  };
}
