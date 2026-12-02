import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.mesacloud.app',
  appName: 'Mesa Cloud',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
}

export default config
