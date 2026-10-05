export default {
  optimizeDeps:{noDiscovery:true,include:[]},
  build:{rollupOptions:{output:{manualChunks:{three:['three']}}}},
};
