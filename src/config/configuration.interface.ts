export interface AppConfiguration {
  app: {
    name: string;
    port: number;
    environment: string;
    corsOrigins: string[];
  };
  database: {
    url: string;
  };
  auth: {
    accessSecret: string;
    accessTtlSeconds: number;
    refreshTtlWebDays: number;
    refreshTtlMobileDays: number;
  };
}
