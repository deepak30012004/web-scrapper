const fs = require('fs-extra');
const path = require('path');

class StateManager {
  constructor() {
    this.stateFile = path.join(__dirname, '../data/scraping-state.json');
    this.dataDir = path.join(__dirname, '../data');
    this.rawDataDir = path.join(this.dataDir, 'raw');
    
    // Ensure directories exist
    fs.ensureDirSync(this.dataDir);
    fs.ensureDirSync(this.rawDataDir);
  }

  /**
   * Load scraping state
   */
  async loadState() {
    try {
      if (await fs.pathExists(this.stateFile)) {
        const state = await fs.readJson(this.stateFile);
        return state;
      }
    } catch (error) {
      console.warn('Could not load state:', error.message);
    }
    return this.getDefaultState();
  }

  /**
   * Get default state structure
   */
  getDefaultState() {
    return {
      isRunning: false,
      projects: [],
      currentProject: null,
      projectStates: {},
      totalIssuesScraped: 0,
      totalErrors: 0,
      startTime: null,
      lastUpdate: null,
      completed: false
    };
  }

  /**
   * Save scraping state
   */
  async saveState(state) {
    try {
      state.lastUpdate = new Date().toISOString();
      await fs.writeJson(this.stateFile, state, { spaces: 2 });
    } catch (error) {
      console.error('Error saving state:', error.message);
    }
  }

  /**
   * Get project state
   */
  getProjectState(state, projectKey) {
    if (!state.projectStates[projectKey]) {
      state.projectStates[projectKey] = {
        issuesScraped: 0,
        lastIssueIndex: 0,
        totalIssues: 0,
        completed: false,
        errors: []
      };
    }
    return state.projectStates[projectKey];
  }

  /**
   * Save raw issue data
   */
  async saveRawIssue(projectKey, issueKey, issueData) {
    try {
      const projectDir = path.join(this.rawDataDir, projectKey);
      await fs.ensureDirSync(projectDir);
      
      const issueFile = path.join(projectDir, `${issueKey}.json`);
      await fs.writeJson(issueFile, issueData, { spaces: 2 });
    } catch (error) {
      console.error(`Error saving issue ${issueKey}:`, error.message);
      throw error;
    }
  }

  /**
   * Get all saved issues for a project
   */
  async getSavedIssues(projectKey) {
    try {
      const projectDir = path.join(this.rawDataDir, projectKey);
      if (!(await fs.pathExists(projectDir))) {
        return [];
      }
      
      const files = await fs.readdir(projectDir);
      const issues = [];
      
      for (const file of files) {
        if (file.endsWith('.json')) {
          const issueData = await fs.readJson(path.join(projectDir, file));
          issues.push(issueData);
        }
      }
      
      return issues;
    } catch (error) {
      console.error(`Error loading saved issues for ${projectKey}:`, error.message);
      return [];
    }
  }

  /**
   * Clear state (for fresh start)
   */
  async clearState() {
    try {
      if (await fs.pathExists(this.stateFile)) {
        await fs.remove(this.stateFile);
      }
    } catch (error) {
      console.error('Error clearing state:', error.message);
    }
  }

  /**
   * Clear raw data (use with caution)
   */
  async clearRawData() {
    try {
      if (await fs.pathExists(this.rawDataDir)) {
        await fs.remove(this.rawDataDir);
      }
      await fs.ensureDirSync(this.rawDataDir);
    } catch (error) {
      console.error('Error clearing raw data:', error.message);
    }
  }
}

module.exports = new StateManager();

