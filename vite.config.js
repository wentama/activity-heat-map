export default {
  base: '/activity-heat-map/',
  // All assets are imported explicitly. Never copy an unchecked public folder.
  publicDir: false,
  server: {
    fs: {
      // Setting deny replaces Vite's defaults. Retain them alongside local test data.
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        '**/do_not_upload/**',
      ],
    },
    watch: { ignored: ['**/do_not_upload/**'] },
  },
}
