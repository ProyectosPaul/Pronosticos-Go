const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();

// Serve static files from dist
app.use(express.static(path.join(__dirname, 'dist')));

// Handle React routing - inject runtime config
app.get('*', (req, res) => {
  const indexPath = path.join(__dirname, 'dist', 'index.html');
  let html = fs.readFileSync(indexPath, 'utf-8');
  
  // Inject runtime API base URL
  const apiBase = process.env.RAILWAY_SERVICE_BACKEND_URL 
    ? `https://${process.env.RAILWAY_SERVICE_BACKEND_URL}/api`
    : (process.env.VITE_API_URL || "/api");
  
  const runtimeConfig = `
    <script>
      window.__API_BASE__ = "${apiBase}";
      window.__WS_URL__ = "${process.env.RAILWAY_SERVICE_BACKEND_URL 
        ? `wss://${process.env.RAILWAY_SERVICE_BACKEND_URL}` 
        : (process.env.VITE_WS_URL || "ws://localhost:5001")}";
    </script>
  `;
  
  html = html.replace('</head>', runtimeConfig + '</head>');
  res.send(html);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Frontend server running on port ${PORT}`);
});
