/**
 * Example usage of the Jira Scraper API
 * 
 * This script demonstrates how to:
 * 1. Start scraping projects
 * 2. Monitor progress
 * 3. Transform data to JSONL
 */

const axios = require('axios');

const BASE_URL = 'http://localhost:3000';
const PROJECTS = ['SPARK', 'HADOOP', 'FLINK']; // Popular Apache projects

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function checkHealth() {
  try {
    const response = await axios.get(`${BASE_URL}/health`);
    console.log('✅ Server is healthy:', response.data);
    return true;
  } catch (error) {
    console.error('❌ Server is not responding:', error.message);
    return false;
  }
}

async function startScraping(resume = false) {
  try {
    console.log(`\n🚀 Starting scraping (resume: ${resume})...`);
    const response = await axios.post(`${BASE_URL}/api/scrape/start`, {
      projects: PROJECTS,
      resume
    });
    console.log('✅ Scraping started:', response.data);
    return true;
  } catch (error) {
    console.error('❌ Failed to start scraping:', error.response?.data || error.message);
    return false;
  }
}

async function checkStatus() {
  try {
    const response = await axios.get(`${BASE_URL}/api/scrape/status`);
    return response.data;
  } catch (error) {
    console.error('❌ Failed to check status:', error.message);
    return null;
  }
}

async function monitorProgress() {
  console.log('\n📊 Monitoring progress...\n');
  
  let lastIssuesScraped = 0;
  
  while (true) {
    const status = await checkStatus();
    
    if (!status) {
      console.log('⚠️  Could not fetch status');
      await sleep(5000);
      continue;
    }

    // Print status update
    console.clear();
    console.log('═══════════════════════════════════════════');
    console.log('📊 Scraping Status');
    console.log('═══════════════════════════════════════════');
    console.log(`Status: ${status.isRunning ? '🟢 Running' : '🔴 Stopped'}`);
    console.log(`Total Issues Scraped: ${status.totalIssuesScraped}`);
    console.log(`Total Errors: ${status.totalIssuesFailed}`);
    console.log(`Current Project: ${status.currentProject || 'N/A'}`);
    console.log('\nProject Progress:');
    
    for (const [project, projectStatus] of Object.entries(status.projectStatuses || {})) {
      console.log(`  ${project}: ${projectStatus.issuesScraped}/${projectStatus.totalIssues} (${projectStatus.progress})`);
    }
    
    if (status.completed) {
      console.log('\n✅ Scraping completed!');
      break;
    }
    
    if (!status.isRunning && status.totalIssuesScraped === lastIssuesScraped) {
      console.log('\n⚠️  Scraping appears to have stopped');
      break;
    }
    
    lastIssuesScraped = status.totalIssuesScraped;
    
    // Wait 5 seconds before next check
    await sleep(5000);
  }
}

async function transformData() {
  try {
    console.log('\n🔄 Transforming data to JSONL...');
    const response = await axios.post(`${BASE_URL}/api/transform`, {
      outputFile: 'apache-jira-dataset.jsonl'
    });
    console.log('✅ Transformation complete!');
    console.log('📊 Statistics:');
    console.log(`   Total Issues: ${response.data.totalTransformed}`);
    console.log(`   Errors: ${response.data.totalErrors}`);
    console.log(`   Output File: ${response.data.outputFile}`);
    console.log(`   File Size: ${(response.data.fileSize / 1024 / 1024).toFixed(2)} MB`);
    return response.data;
  } catch (error) {
    console.error('❌ Transformation failed:', error.response?.data || error.message);
    return null;
  }
}

async function getStats() {
  try {
    const response = await axios.get(`${BASE_URL}/api/stats`);
    console.log('\n📈 Detailed Statistics:');
    console.log(JSON.stringify(response.data, null, 2));
    return response.data;
  } catch (error) {
    console.error('❌ Failed to get stats:', error.message);
    return null;
  }
}

async function listProjects() {
  try {
    const response = await axios.get(`${BASE_URL}/api/projects`);
    console.log('\n📋 Available Projects:');
    response.data.projects.slice(0, 20).forEach(project => {
      console.log(`   ${project.key}: ${project.name}`);
    });
    if (response.data.projects.length > 20) {
      console.log(`   ... and ${response.data.projects.length - 20} more`);
    }
    return response.data.projects;
  } catch (error) {
    console.error('❌ Failed to list projects:', error.message);
    return [];
  }
}

// Main execution
async function main() {
  console.log('═══════════════════════════════════════════');
  console.log('Apache Jira Scraper - Example Usage');
  console.log('═══════════════════════════════════════════');
  
  // Check server health
  const isHealthy = await checkHealth();
  if (!isHealthy) {
    console.log('\n⚠️  Please start the server first: npm start');
    process.exit(1);
  }
  
  // Uncomment the operations you want to perform:
  
  // 1. List available projects
  // await listProjects();
  
  // 2. Start scraping (set resume: true to continue from last state)
  // const started = await startScraping(false);
  // if (started) {
  //   await monitorProgress();
  // }
  
  // 3. Transform scraped data
  // await transformData();
  
  // 4. Get statistics
  // await getStats();
  
  console.log('\n✅ Example script completed. Uncomment operations above to use.');
}

// Run if executed directly
if (require.main === module) {
  main().catch(console.error);
}

module.exports = {
  checkHealth,
  startScraping,
  checkStatus,
  monitorProgress,
  transformData,
  getStats,
  listProjects
};

