const jiraClient = require('./jiraClient');
const stateManager = require('./stateManager');

class ScraperService {
  constructor() {
    this.isRunning = false;
    this.shouldStop = false;
    this.state = null;
    this.stats = {
      totalIssues: 0,
      issuesScraped: 0,
      issuesFailed: 0,
      commentsScraped: 0,
      startTime: null,
      endTime: null,
      projects: {}
    };
  }

  /**
   * Initialize scraper state
   */
  async initialize() {
    this.state = await stateManager.loadState();
    this.isRunning = this.state.isRunning;
  }

  /**
   * Start scraping projects
   */
  async startScraping(projects, resume = false) {
    if (this.isRunning) {
      throw new Error('Scraping is already in progress');
    }

    this.shouldStop = false;
    this.isRunning = true;

    // Initialize or load state
    if (!resume) {
      this.state = stateManager.getDefaultState();
      await stateManager.clearState();
    } else {
      this.state = await stateManager.loadState();
      if (!this.state.projects.length) {
        console.log('No previous state found. Starting fresh.');
        this.state = stateManager.getDefaultState();
      }
    }

    this.state.isRunning = true;
    this.state.projects = projects;
    this.state.startTime = new Date().toISOString();
    this.state.completed = false;

    this.stats.startTime = Date.now();
    this.stats.projects = {};

    await stateManager.saveState(this.state);

    console.log(`🚀 Starting scraping for projects: ${projects.join(', ')}`);
    console.log(`📊 Resume mode: ${resume ? 'ON' : 'OFF'}`);

    try {
      for (const projectKey of projects) {
        if (this.shouldStop) {
          console.log('⏹️  Scraping stopped by user');
          break;
        }

        await this.scrapeProject(projectKey);
      }

      if (!this.shouldStop) {
        this.state.completed = true;
        console.log('✅ All projects scraped successfully');
      }
    } catch (error) {
      console.error('❌ Scraping error:', error);
      this.state.errors = this.state.errors || [];
      this.state.errors.push({
        message: error.message,
        timestamp: new Date().toISOString()
      });
    } finally {
      this.isRunning = false;
      this.state.isRunning = false;
      this.state.endTime = new Date().toISOString();
      this.stats.endTime = Date.now();
      await stateManager.saveState(this.state);
    }
  }

  /**
   * Scrape a single project
   */
  async scrapeProject(projectKey) {
    console.log(`\n📦 Starting to scrape project: ${projectKey}`);
    
    this.state.currentProject = projectKey;
    const projectState = stateManager.getProjectState(this.state, projectKey);
    
    // Initialize project stats
    if (!this.stats.projects[projectKey]) {
      this.stats.projects[projectKey] = {
        issuesScraped: 0,
        issuesFailed: 0,
        commentsScraped: 0
      };
    }

    try {
      let startAt = resume ? projectState.lastIssueIndex : 0;
      const maxResults = 50; // Jira's API limit per request
      let hasMore = true;

      // Get total count on first run
      if (startAt === 0 || !projectState.totalIssues) {
        const firstBatch = await jiraClient.getIssues(projectKey, 0, 1);
        projectState.totalIssues = firstBatch.total;
        console.log(`   📊 Total issues in ${projectKey}: ${projectState.totalIssues}`);
      }

      while (hasMore && !this.shouldStop) {
        console.log(`   🔄 Fetching issues ${startAt} to ${startAt + maxResults}...`);

        let batch;
        try {
          batch = await jiraClient.getIssues(projectKey, startAt, maxResults);
        } catch (error) {
          console.error(`   ❌ Error fetching batch: ${error.message}`);
          projectState.errors = projectState.errors || [];
          projectState.errors.push({
            message: error.message,
            timestamp: new Date().toISOString()
          });
          this.stats.issuesFailed += Math.min(maxResults, projectState.totalIssues - startAt);
          break;
        }

        if (!batch.issues || batch.issues.length === 0) {
          hasMore = false;
          break;
        }

        // Process each issue
        for (const issue of batch.issues) {
          if (this.shouldStop) break;

          try {
            // Get full issue details with comments
            const issueDetails = await jiraClient.getIssueDetails(issue.key);
            
            if (!issueDetails) {
              console.warn(`   ⚠️  Could not fetch details for ${issue.key}`);
              this.stats.issuesFailed++;
              projectState.errors = projectState.errors || [];
              projectState.errors.push({
                issueKey: issue.key,
                message: 'Failed to fetch issue details'
              });
              continue;
            }

            // Count comments
            const commentsCount = issueDetails.fields?.comment?.comments?.length || 0;
            this.stats.commentsScraped += commentsCount;
            this.stats.projects[projectKey].commentsScraped += commentsCount;

            // Save raw issue data
            await stateManager.saveRawIssue(projectKey, issue.key, issueDetails);

            this.stats.issuesScraped++;
            this.stats.projects[projectKey].issuesScraped++;
            projectState.issuesScraped++;
            projectState.lastIssueIndex = startAt + batch.issues.indexOf(issue) + 1;

            if (this.stats.issuesScraped % 10 === 0) {
              console.log(`   ✓ Scraped ${this.stats.issuesScraped} issues (${projectKey}: ${projectState.issuesScraped}/${projectState.totalIssues})`);
              await stateManager.saveState(this.state);
            }
          } catch (error) {
            console.error(`   ❌ Error processing issue ${issue.key}: ${error.message}`);
            this.stats.issuesFailed++;
            this.stats.projects[projectKey].issuesFailed++;
            projectState.errors = projectState.errors || [];
            projectState.errors.push({
              issueKey: issue.key,
              message: error.message,
              timestamp: new Date().toISOString()
            });
          }
        }

        // Check if there are more issues
        startAt += batch.issues.length;
        hasMore = batch.issues.length === maxResults && startAt < batch.total;

        // Save progress
        projectState.lastIssueIndex = startAt;
        await stateManager.saveState(this.state);
      }

      projectState.completed = !this.shouldStop;
      console.log(`   ✅ Completed scraping ${projectKey}: ${projectState.issuesScraped} issues`);
    } catch (error) {
      console.error(`   ❌ Error scraping project ${projectKey}:`, error.message);
      projectState.errors = projectState.errors || [];
      projectState.errors.push({
        message: error.message,
        timestamp: new Date().toISOString()
      });
    } finally {
      await stateManager.saveState(this.state);
    }
  }

  /**
   * Stop scraping
   */
  async stopScraping() {
    if (!this.isRunning) {
      return { message: 'Scraping is not running' };
    }

    this.shouldStop = true;
    
    // Wait a bit for graceful shutdown
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        if (!this.isRunning) {
          clearInterval(checkInterval);
          resolve({ message: 'Scraping stopped' });
        }
      }, 500);
    });
  }

  /**
   * Get current status
   */
  getStatus() {
    if (!this.state) {
      return { isRunning: false, message: 'No active scraping session' };
    }

    const projectStatuses = {};
    for (const projectKey of this.state.projects || []) {
      const projectState = this.state.projectStates[projectKey] || {};
      projectStatuses[projectKey] = {
        issuesScraped: projectState.issuesScraped || 0,
        totalIssues: projectState.totalIssues || 0,
        completed: projectState.completed || false,
        progress: projectState.totalIssues 
          ? ((projectState.issuesScraped / projectState.totalIssues) * 100).toFixed(2) + '%'
          : '0%'
      };
    }

    return {
      isRunning: this.isRunning,
      projects: this.state.projects || [],
      currentProject: this.state.currentProject,
      projectStatuses,
      totalIssuesScraped: this.stats.issuesScraped,
      totalIssuesFailed: this.stats.issuesFailed,
      startTime: this.state.startTime,
      lastUpdate: this.state.lastUpdate,
      completed: this.state.completed || false
    };
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      ...this.stats,
      duration: this.stats.endTime && this.stats.startTime
        ? ((this.stats.endTime - this.stats.startTime) / 1000).toFixed(2) + 's'
        : this.stats.startTime
        ? ((Date.now() - this.stats.startTime) / 1000).toFixed(2) + 's (running)'
        : 'N/A'
    };
  }

  /**
   * List available projects
   */
  async listAvailableProjects() {
    try {
      const projects = await jiraClient.getProjects();
      return projects.map(p => ({
        key: p.key,
        name: p.name,
        description: p.description || ''
      }));
    } catch (error) {
      throw new Error(`Failed to fetch projects: ${error.message}`);
    }
  }
}

// Create singleton instance
const scraperService = new ScraperService();
scraperService.initialize();

module.exports = scraperService;

