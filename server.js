const express = require('express');
const scraperService = require('./services/scraper');
const transformService = require('./services/transform');
const stateManager = require('./services/stateManager');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Start scraping endpoint
app.post('/api/scrape/start', async (req, res) => {
  try {
    const { projects, resume = false } = req.body;
    
    if (!projects || !Array.isArray(projects) || projects.length === 0) {
      return res.status(400).json({ 
        error: 'Please provide an array of project keys (e.g., ["SPARK", "HADOOP", "FLINK"])' 
      });
    }

    if (projects.length !== 3) {
      return res.status(400).json({ 
        error: 'Please provide exactly 3 project keys' 
      });
    }

    // Start scraping in background
    scraperService.startScraping(projects, resume)
      .catch(err => console.error('Scraping error:', err));

    res.json({ 
      message: 'Scraping started', 
      projects,
      resume,
      statusEndpoint: '/api/scrape/status'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get scraping status
app.get('/api/scrape/status', (req, res) => {
  try {
    const status = scraperService.getStatus();
    res.json(status);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Stop scraping endpoint
app.post('/api/scrape/stop', async (req, res) => {
  try {
    await scraperService.stopScraping();
    res.json({ message: 'Scraping stopped' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Transform data endpoint
app.post('/api/transform', async (req, res) => {
  try {
    const { outputFile = 'output.jsonl' } = req.body;
    const result = await transformService.transformToJSONL(outputFile);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get statistics endpoint
app.get('/api/stats', (req, res) => {
  try {
    const stats = scraperService.getStats();
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// List available projects endpoint
app.get('/api/projects', async (req, res) => {
  try {
    const projects = await scraperService.listAvailableProjects();
    res.json({ projects });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 Jira Scraper API running on http://localhost:${PORT}`);
  console.log(`📝 API Documentation:`);
  console.log(`   POST /api/scrape/start - Start scraping`);
  console.log(`   GET  /api/scrape/status - Check scraping status`);
  console.log(`   POST /api/scrape/stop - Stop scraping`);
  console.log(`   POST /api/transform - Transform data to JSONL`);
  console.log(`   GET  /api/stats - Get scraping statistics`);
  console.log(`   GET  /api/projects - List available projects`);
});

