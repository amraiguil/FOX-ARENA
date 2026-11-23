export default {
  optimizeDeps:{noDiscovery:true,include:[]},
  // three.js gets a file of its own (about 560 kB, 142 kB compressed); the limit sits just above it so the
  // warning still flags any other file that grows past it
  build:{chunkSizeWarningLimit:600,rollupOptions:{output:{manualChunks:{three:['three']}}}},
};
