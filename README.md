# Apache Jira Data Scraper & Transformation Pipeline

A comprehensive Express.js-based web scraping and data transformation system that extracts public issue data from Apache's Jira instance and converts it into a structured JSONL format suitable for training Large Language Models (LLMs).

## 🎯 Overview

This system provides a robust, fault-tolerant pipeline to:
- Scrape issue data from 3 Apache Jira projects simultaneously
- Handle network failures, rate limits, and edge cases gracefully
- Resume scraping from the last successful state if interrupted
- Transform raw Jira data into clean JSONL corpus with derived training tasks
- Expose RESTful API endpoints for easy management and monitoring

## 🏗️ Architecture

### System Components

```
┌─────────────────────────────────────────────────────────────┐
│                     Express API Server                      │
│  (server.js) - REST endpoints for scraping management       │
└─────────────────────────────────────────────────────────────┘
                            │
            ┌───────────────┼───────────────┐
            │               │               │
    ┌───────▼──────┐ ┌──────▼──────┐ ┌────▼──────┐
    │   Scraper    │ │  Transform  │ │   State  │
    │   Service    │ │   Service   │ │ Manager  │
    └───────┬──────┘ └──────┬──────┘ └────┬─────┘
            │               │              │
    ┌───────▼───────────────▼──────────────▼──────┐
    │         Jira API Client (Rate Limited)      │
    │  (Handles: 429, 5xx, timeouts, retries)     │
    └───────────────────────┬──────────────────────┘
                            │
                    ┌───────▼────────┐
                    │ Apache Jira API│
                    │  (Public REST) │
                    └────────────────┘
```

### Key Features

1. **Jira Client (`services/jiraClient.js`)**
   - REST API integration with Apache Jira
   - Rate limiting (2 concurrent requests, 1 req/sec)
   - Exponential backoff retry logic
   - Handles HTTP 429 (rate limits), 5xx errors, network timeouts
   - Automatic retry with increasing delays

2. **Scraper Service (`services/scraper.js`)**
   - Multi-project parallel scraping
   - Pagination handling (50 issues per batch)
   - Resume capability from last successful state
   - Real-time progress tracking
   - Error collection and reporting

3. **State Manager (`services/stateManager.js`)**
   - Persistent state storage (JSON)
   - Project-level progress tracking
   - Raw data persistence (individual issue files)
   - Resume state management

4. **Transform Service (`services/transform.js`)**
   - Converts raw Jira data to JSONL format
   - HTML to plain text conversion
   - Generates derived tasks for LLM training:
     - **Summarization**: Issue summary generation
     - **Classification**: Issue type, priority, status classification
     - **Question Answering**: Context-based Q&A pairs

## 📋 Prerequisites

- Node.js (v14 or higher)
- npm or yarn
- Internet connection to access Apache Jira

## 🚀 Setup Instructions

### 1. Install Dependencies

```bash
npm install
```

### 2. Start the Server

```bash
npm start
```

Or for development with auto-reload:

```bash
npm run dev
```

The server will start on `http://localhost:3000` (or the port specified in `PORT` environment variable).

## 📡 API Endpoints

### Health Check
```http
GET /health
```
Returns server status and timestamp.

### Start Scraping
```http
POST /api/scrape/start
Content-Type: application/json

{
  "projects": ["SPARK", "HADOOP", "FLINK"],
  "resume": false
}
```

**Parameters:**
- `projects` (array, required): Array of exactly 3 Jira project keys
- `resume` (boolean, optional): If `true`, resumes from last successful state

**Response:**
```json
{
  "message": "Scraping started",
  "projects": ["SPARK", "HADOOP", "FLINK"],
  "resume": false,
  "statusEndpoint": "/api/scrape/status"
}
```

### Check Scraping Status
```http
GET /api/scrape/status
```

**Response:**
```json
{
  "isRunning": true,
  "projects": ["SPARK", "HADOOP", "FLINK"],
  "currentProject": "SPARK",
  "projectStatuses": {
    "SPARK": {
      "issuesScraped": 150,
      "totalIssues": 5000,
      "completed": false,
      "progress": "3.00%"
    }
  },
  "totalIssuesScraped": 150,
  "totalIssuesFailed": 2,
  "startTime": "2024-01-01T12:00:00.000Z",
  "lastUpdate": "2024-01-01T12:05:00.000Z",
  "completed": false
}
```

### Stop Scraping
```http
POST /api/scrape/stop
```

Gracefully stops the ongoing scraping process. State is saved automatically.

### Transform Data
```http
POST /api/transform
Content-Type: application/json

{
  "outputFile": "output.jsonl"
}
```

Transforms all scraped raw data into JSONL format with derived tasks.

**Response:**
```json
{
  "totalTransformed": 15000,
  "totalErrors": 5,
  "outputFile": "data/output/output.jsonl",
  "projects": ["SPARK", "HADOOP", "FLINK"],
  "fileSize": 52428800
}
```

### Get Statistics
```http
GET /api/stats
```

Returns detailed scraping statistics including issues scraped, comments, errors, and duration.

### List Available Projects
```http
GET /api/projects
```

Returns a list of all available Apache Jira projects.

## 🔧 Usage Examples

### Using cURL

```bash
# Start scraping
curl -X POST http://localhost:3000/api/scrape/start \
  -H "Content-Type: application/json" \
  -d '{"projects": ["SPARK", "HADOOP", "FLINK"]}'

# Check status
curl http://localhost:3000/api/scrape/status

# Transform data after scraping
curl -X POST http://localhost:3000/api/transform \
  -H "Content-Type: application/json" \
  -d '{"outputFile": "apache-jira-dataset.jsonl"}'
```

### Using JavaScript/Node.js

```javascript
const axios = require('axios');
const BASE_URL = 'http://localhost:3000';

async function scrapeAndTransform() {
  // Start scraping
  await axios.post(`${BASE_URL}/api/scrape/start`, {
    projects: ['SPARK', 'HADOOP', 'FLINK'],
    resume: false
  });

  // Monitor progress
  const checkStatus = setInterval(async () => {
    const status = await axios.get(`${BASE_URL}/api/scrape/status`);
    console.log(status.data);
    
    if (status.data.completed) {
      clearInterval(checkStatus);
      
      // Transform data
      const result = await axios.post(`${BASE_URL}/api/transform`);
      console.log('Transformation complete:', result.data);
    }
  }, 10000);
}

scrapeAndTransform();
```

## 📁 Project Structure

```
jira-scraper-api/
├── server.js                 # Express server entry point
├── services/
│   ├── jiraClient.js         # Jira API client with rate limiting
│   ├── scraper.js            # Main scraping service
│   ├── transform.js          # Data transformation pipeline
│   └── stateManager.js       # State persistence manager
├── data/
│   ├── raw/                  # Raw scraped issue data (JSON)
│   │   ├── SPARK/
│   │   ├── HADOOP/
│   │   └── FLINK/
│   ├── output/               # Transformed JSONL files
│   └── scraping-state.json   # Scraping state for resume
├── package.json
└── README.md
```

## 🛡️ Edge Cases Handled

### Network & HTTP Errors

1. **HTTP 429 (Rate Limiting)**
   - Detects rate limit headers (`Retry-After`)
   - Automatically waits before retrying
   - Respects Jira's rate limits (1 request/second)

2. **HTTP 5xx (Server Errors)**
   - Exponential backoff retry (1s, 2s, 4s delays)
   - Maximum 3 retries per request
   - Continues processing other issues on failure

3. **Network Timeouts**
   - 30-second timeout per request
   - Automatic retry with exponential backoff
   - Timeout detection and handling

4. **Connection Errors**
   - Handles ECONNABORTED, ETIMEDOUT errors
   - Retries with increasing delays
   - Logs errors for debugging

### Data Edge Cases

1. **Empty or Missing Data**
   - Validates issue existence before processing
   - Handles missing fields gracefully
   - Uses fallback values for optional fields

2. **Malformed Responses**
   - Validates response structure
   - Skips invalid issues and logs errors
   - Continues processing valid issues

3. **HTML Content**
   - Strips HTML tags from descriptions/comments
   - Decodes HTML entities
   - Converts to plain text for LLM training

4. **Large Datasets**
   - Processes issues in batches (50 per request)
   - Saves progress periodically
   - Memory-efficient streaming for JSONL output

### State Management

1. **Interruption Recovery**
   - Saves state after every 10 issues
   - Tracks last processed issue index per project
   - Can resume from exact last position

2. **Partial Failures**
   - Continues processing other projects/issues on error
   - Tracks errors per project
   - Reports error summary in status

## ⚡ Optimization Decisions

### Rate Limiting Strategy
- **Concurrent Requests**: Limited to 2 simultaneous requests using `p-limit`
- **Request Interval**: Minimum 1 second between requests
- **Rationale**: Balances speed with respect for Apache Jira's public API

### Batch Processing
- **Batch Size**: 50 issues per API call (Jira's maximum)
- **Rationale**: Minimizes API calls while staying within limits

### State Persistence
- **Frequency**: Saves state every 10 issues
- **Format**: JSON files for human-readable debugging
- **Rationale**: Frequent saves enable quick recovery without losing much progress

### Memory Management
- **Streaming Output**: Uses Node.js streams for JSONL generation
- **Individual File Storage**: Each issue saved separately in raw data
- **Rationale**: Prevents memory overflow with large datasets

### Error Handling
- **Retry Strategy**: Exponential backoff (1s, 2s, 4s)
- **Max Retries**: 3 attempts before failing
- **Continue on Error**: Processes remaining issues even if some fail
- **Rationale**: Maximizes data collection despite intermittent failures

## 🔮 Future Improvements

1. **Distributed Scraping**
   - Multi-worker/process architecture
   - Queue-based task distribution
   - Horizontal scaling capability

2. **Advanced Caching**
   - Redis for state management
   - Response caching for repeated queries
   - Incremental updates only

3. **Enhanced Monitoring**
   - Real-time WebSocket updates
   - Prometheus metrics integration
   - Grafana dashboards

4. **Data Quality**
   - Automated data validation
   - Duplicate detection
   - Quality scoring

5. **Alternative Approaches**
   - Jira export API (if available)
   - Database dumps (if accessible)
   - WebSocket subscriptions for real-time updates

6. **Performance**
   - Parallel project scraping (currently sequential per project)
   - Batch API calls where supported
   - Compression for stored data

7. **User Interface**
   - Web dashboard for monitoring
   - Visual progress indicators
   - Export management UI

## 📊 Output Format

The JSONL output contains one JSON object per line with the following structure:

```json
{
  "metadata": {
    "issue_key": "SPARK-12345",
    "project": "SPARK",
    "issue_type": "Bug",
    "status": "Resolved",
    "priority": "Major",
    "resolution": "Fixed",
    "reporter": "John Doe",
    "assignee": "Jane Smith",
    "created": "2024-01-01T10:00:00.000Z",
    "updated": "2024-01-15T14:30:00.000Z",
    "resolved": "2024-01-15T14:30:00.000Z",
    "labels": ["bug", "performance"],
    "components": ["Core", "SQL"],
    "fix_versions": ["3.5.0"],
    "url": "https://issues.apache.org/jira/browse/SPARK-12345"
  },
  "content": {
    "title": "Issue Title",
    "description": "Plain text description...",
    "comments": [
      {
        "author": "User Name",
        "body": "Comment text...",
        "created": "2024-01-02T10:00:00.000Z",
        "updated": "2024-01-02T10:00:00.000Z"
      }
    ]
  },
  "tasks": [
    {
      "task_type": "summarization",
      "input": "Full issue text...",
      "target": "Issue summary",
      "instruction": "Summarize this issue..."
    },
    {
      "task_type": "classification",
      "input": "Full issue text...",
      "target": "{\"issue_type\":\"Bug\",\"priority\":\"Major\",\"status\":\"Resolved\"}",
      "instruction": "Classify this issue..."
    },
    {
      "task_type": "qa",
      "input": "Context and comments...",
      "question": "What is the main problem?",
      "instruction": "Answer the question..."
    }
  ]
}
```

## 🧪 Testing

Run basic health check:

```bash
curl http://localhost:3000/health
```

## 📝 Notes

- **Rate Limits**: The system respects Apache Jira's public API rate limits. Scraping large projects may take several hours.
- **Data Volume**: Large projects (like SPARK, HADOOP) can have 10,000+ issues. Plan storage accordingly.
- **Resume Feature**: Always use `resume: true` to continue interrupted scraping sessions.
- **Public Data Only**: This scraper only accesses publicly available Jira data. No authentication required.

## 🤝 Contributing

This is an assignment project. For questions or improvements, please refer to the repository maintainers.

## 📄 License

MIT License - Feel free to use and modify as needed.

## 🙏 Acknowledgments

- Apache Software Foundation for providing public Jira access
- Built with Express.js, Axios, and Node.js

