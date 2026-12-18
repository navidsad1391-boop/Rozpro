import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.rosenet.cafecenter',
  appName: 'ROSE NET',
  webDir: 'dist',
  backgroundColor: '#f5f2fa',
  android: {
    allowMixedContent: false,
  },
};

export default config;
