const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();

// Generate runtime config file
const distDir = path.join(__dirname, 'dist');
const configPath = path.join(distDir, 'config.js');

const apiBase = process.env.RAILWAY_SERVICE_BACKEND_URL 
  ? `https://${process.env.RAILWAY_SERVICE_BACKEND_URL}/api`
  : (process.env.VITE_API_URL || "/api");

const wsUrl = process.env.RAILWAY_SERVICE_BACKEND_URL 
  ? `wss://${process.env.RAILWAY_SERVICE_BACKEND_URL}`
  : (process.env.VITE_WS_URL || "ws://localhost:5001");

const configContent = `window.__API_BASE__ = "${apiBase}"; window.__WS_URL__ = "${wsUrl}";`;
fs.writeFileSync(configPath, configContent);
console.log(`[START] Generated config.js with API: ${apiBase}, WS: ${wsUrl}`);

// Serve static files from dist
app.use(express.static(distDir));

// Handle React routing
app.get('*', (req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Frontend server running on port ${PORT}`);
});