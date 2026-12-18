import { AppConfiguration } from "./configuration.interface";

const configuration = (): AppConfiguration => ({
  app: {
    name: process.env.APP_NAME!,
    port: parseInt(process.env.PORT ?? '3000', 10),
    environment: process.env.NODE_ENV ?? 'development',
  },

  database: {
    url: process.env.DATABASE_URL!,
  },
});

export default configuration;
