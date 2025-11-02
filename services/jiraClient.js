const axios = require('axios');
const pLimit = require('p-limit');

class JiraClient {
  constructor() {
    this.baseURL = 'https://issues.apache.org/jira/rest/api/2';
    this.maxRetries = 3;
    this.retryDelay = 1000; // Initial delay in ms
    this.rateLimitDelay = 5000; // Wait 5 seconds on 429
    this.timeout = 30000; // 30 seconds
    
    // Rate limiting: max 2 concurrent requests, 1 request per second
    this.limit = pLimit(2);
    this.lastRequestTime = 0;
    this.minRequestInterval = 1000; // 1 second between requests
  }

  /**
   * Wait to respect rate limits
   */
  async throttle() {
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    
    if (timeSinceLastRequest < this.minRequestInterval) {
      await new Promise(resolve => 
        setTimeout(resolve, this.minRequestInterval - timeSinceLastRequest)
      );
    }
    
    this.lastRequestTime = Date.now();
  }

  /**
   * Make HTTP request with retry logic
   */
  async request(endpoint, options = {}) {
    return this.limit(async () => {
      await this.throttle();
      
      let lastError;
      
      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        try {
          const response = await axios({
            url: `${this.baseURL}${endpoint}`,
            method: options.method || 'GET',
            params: options.params,
            timeout: this.timeout,
            headers: {
              'Accept': 'application/json',
              ...options.headers
            }
          });
          
          return response.data;
        } catch (error) {
          lastError = error;
          
          // Handle rate limiting (429)
          if (error.response?.status === 429) {
            const retryAfter = error.response.headers['retry-after'] 
              ? parseInt(error.response.headers['retry-after']) * 1000 
              : this.rateLimitDelay;
            
            console.warn(`Rate limited. Waiting ${retryAfter}ms before retry ${attempt + 1}/${this.maxRetries}`);
            await new Promise(resolve => setTimeout(resolve, retryAfter));
            continue;
          }
          
          // Handle server errors (5xx)
          if (error.response?.status >= 500 && error.response?.status < 600) {
            const delay = this.retryDelay * Math.pow(2, attempt); // Exponential backoff
            console.warn(`Server error ${error.response.status}. Retrying in ${delay}ms (attempt ${attempt + 1}/${this.maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
          }
          
          // Handle network errors and timeouts
          if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' || !error.response) {
            const delay = this.retryDelay * Math.pow(2, attempt);
            console.warn(`Network error: ${error.message}. Retrying in ${delay}ms (attempt ${attempt + 1}/${this.maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
          }
          
          // For other errors (4xx except 429), don't retry
          throw error;
        }
      }
      
      throw lastError;
    });
  }

  /**
   * Get issues from a project with pagination
   */
  async getIssues(projectKey, startAt = 0, maxResults = 50) {
    try {
      const data = await this.request('/search', {
        params: {
          jql: `project = ${projectKey} ORDER BY created DESC`,
          startAt,
          maxResults,
          expand: 'names,renderedFields'
        }
      });
      
      return {
        issues: data.issues || [],
        total: data.total || 0,
        startAt: data.startAt || 0,
        maxResults: data.maxResults || 0
      };
    } catch (error) {
      console.error(`Error fetching issues for ${projectKey}:`, error.message);
      throw error;
    }
  }

  /**
   * Get issue details including comments
   */
  async getIssueDetails(issueKey) {
    try {
      const issue = await this.request(`/issue/${issueKey}`, {
        params: {
          expand: 'names,renderedFields,comments,changelog'
        }
      });
      
      return issue;
    } catch (error) {
      console.error(`Error fetching issue ${issueKey}:`, error.message);
      // Return null instead of throwing to allow processing to continue
      return null;
    }
  }

  /**
   * Get comments for an issue
   */
  async getComments(issueKey) {
    try {
      const data = await this.request(`/issue/${issueKey}/comment`);
      return data.comments || [];
    } catch (error) {
      console.error(`Error fetching comments for ${issueKey}:`, error.message);
      return [];
    }
  }

  /**
   * Get available projects
   */
  async getProjects() {
    try {
      const projects = await this.request('/project', {
        params: {
          expand: 'description'
        }
      });
      return projects;
    } catch (error) {
      console.error('Error fetching projects:', error.message);
      throw error;
    }
  }

  /**
   * Test connection
   */
  async testConnection() {
    try {
      await this.request('/myself');
      return true;
    } catch (error) {
      return false;
    }
  }
}

module.exports = new JiraClient();

