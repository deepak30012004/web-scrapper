const fs = require('fs-extra');
const path = require('path');
const stateManager = require('./stateManager');

class TransformService {
  constructor() {
    this.dataDir = path.join(__dirname, '../data');
    this.rawDataDir = path.join(this.dataDir, 'raw');
    this.outputDir = path.join(this.dataDir, 'output');
    
    fs.ensureDirSync(this.outputDir);
  }

  /**
   * Extract plain text from HTML
   */
  extractPlainText(html) {
    if (!html) return '';
    
    // Simple HTML tag removal and entity decoding
    return html
      .replace(/<[^>]+>/g, ' ') // Remove HTML tags
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Format timestamp
   */
  formatTimestamp(timestamp) {
    if (!timestamp) return null;
    return new Date(timestamp).toISOString();
  }

  /**
   * Generate derived tasks for an issue
   */
  generateDerivedTasks(issue) {
    const tasks = [];
    const summary = issue.fields?.summary || '';
    const description = this.extractPlainText(issue.renderedFields?.description || '');
    const comments = issue.fields?.comment?.comments || [];
    const commentsText = comments.map(c => 
      this.extractPlainText(c.body || '')
    ).filter(Boolean).join('\n\n');

    const fullText = `${summary}\n\n${description}\n\n${commentsText}`.trim();

    // Task 1: Summarization
    if (fullText) {
      tasks.push({
        task_type: 'summarization',
        input: fullText,
        target: summary || 'No summary available',
        instruction: 'Summarize this issue and its discussion into a concise summary.'
      });
    }

    // Task 2: Classification
    if (issue.fields) {
      const issueType = issue.fields.issuetype?.name || 'Unknown';
      const priority = issue.fields.priority?.name || 'Unknown';
      const status = issue.fields.status?.name || 'Unknown';
      
      tasks.push({
        task_type: 'classification',
        input: fullText,
        target: JSON.stringify({
          issue_type: issueType,
          priority: priority,
          status: status
        }),
        instruction: 'Classify this issue by type, priority, and status.'
      });
    }

    // Task 3: Question Answering (using comments as context)
    if (comments.length > 0 && description) {
      const questions = [
        'What is the main problem or request?',
        'What is the current status of this issue?',
        'What are the proposed solutions or resolutions?'
      ];

      questions.forEach(question => {
        tasks.push({
          task_type: 'qa',
          input: `Context: ${description}\n\nComments: ${commentsText}`,
          question: question,
          instruction: 'Answer the question based on the issue context and comments.'
        });
      });
    }

    return tasks;
  }

  /**
   * Transform a single issue to training format
   */
  transformIssue(issue) {
    const comments = issue.fields?.comment?.comments || [];
    
    const transformed = {
      // Metadata
      metadata: {
        issue_key: issue.key,
        project: issue.fields?.project?.key || 'Unknown',
        issue_type: issue.fields?.issuetype?.name || 'Unknown',
        status: issue.fields?.status?.name || 'Unknown',
        priority: issue.fields?.priority?.name || 'Unknown',
        resolution: issue.fields?.resolution?.name || null,
        reporter: issue.fields?.reporter?.displayName || 'Unknown',
        assignee: issue.fields?.assignee?.displayName || null,
        created: this.formatTimestamp(issue.fields?.created),
        updated: this.formatTimestamp(issue.fields?.updated),
        resolved: this.formatTimestamp(issue.fields?.resolutiondate),
        labels: issue.fields?.labels || [],
        components: (issue.fields?.components || []).map(c => c.name),
        fix_versions: (issue.fields?.fixVersions || []).map(v => v.name),
        url: `https://issues.apache.org/jira/browse/${issue.key}`
      },
      
      // Content
      content: {
        title: issue.fields?.summary || '',
        description: this.extractPlainText(issue.renderedFields?.description || ''),
        comments: comments.map(comment => ({
          author: comment.author?.displayName || 'Unknown',
          body: this.extractPlainText(comment.body || ''),
          created: this.formatTimestamp(comment.created),
          updated: this.formatTimestamp(comment.updated)
        }))
      },
      
      // Derived tasks for LLM training
      tasks: this.generateDerivedTasks(issue)
    };

    return transformed;
  }

  /**
   * Transform all scraped data to JSONL format
   */
  async transformToJSONL(outputFileName = 'output.jsonl') {
    console.log('🔄 Starting data transformation...');

    const outputPath = path.join(this.outputDir, outputFileName);
    const state = await stateManager.loadState();
    
    if (!state.projects || state.projects.length === 0) {
      throw new Error('No projects found. Please scrape data first.');
    }

    let totalTransformed = 0;
    let totalErrors = 0;
    
    // Create write stream
    const writeStream = fs.createWriteStream(outputPath);

    try {
      for (const projectKey of state.projects) {
        console.log(`\n📦 Transforming project: ${projectKey}`);
        
        const issues = await stateManager.getSavedIssues(projectKey);
        console.log(`   Found ${issues.length} issues`);

        for (const issue of issues) {
          try {
            if (!issue || !issue.key) {
              console.warn(`   ⚠️  Skipping invalid issue`);
              totalErrors++;
              continue;
            }

            const transformed = this.transformIssue(issue);
            
            // Write as JSONL (one JSON object per line)
            writeStream.write(JSON.stringify(transformed) + '\n');
            totalTransformed++;

            if (totalTransformed % 100 === 0) {
              console.log(`   ✓ Transformed ${totalTransformed} issues`);
            }
          } catch (error) {
            console.error(`   ❌ Error transforming issue: ${error.message}`);
            totalErrors++;
          }
        }
      }

      writeStream.end();

      // Wait for stream to finish
      await new Promise((resolve, reject) => {
        writeStream.on('finish', resolve);
        writeStream.on('error', reject);
      });

      const stats = {
        totalTransformed,
        totalErrors,
        outputFile: outputPath,
        projects: state.projects,
        fileSize: (await fs.stat(outputPath)).size
      };

      console.log(`\n✅ Transformation complete!`);
      console.log(`   📊 Total issues transformed: ${totalTransformed}`);
      console.log(`   ❌ Errors: ${totalErrors}`);
      console.log(`   📁 Output file: ${outputPath}`);
      console.log(`   💾 File size: ${(stats.fileSize / 1024 / 1024).toFixed(2)} MB`);

      return stats;
    } catch (error) {
      writeStream.destroy();
      throw new Error(`Transformation failed: ${error.message}`);
    }
  }

  /**
   * Get transformation statistics
   */
  async getStats() {
    const state = await stateManager.loadState();
    const stats = {
      projects: state.projects || [],
      totalIssuesInRaw: 0,
      outputFiles: []
    };

    for (const projectKey of state.projects || []) {
      const issues = await stateManager.getSavedIssues(projectKey);
      stats.totalIssuesInRaw += issues.length;
    }

    // Check for existing output files
    try {
      const files = await fs.readdir(this.outputDir);
      stats.outputFiles = files.filter(f => f.endsWith('.jsonl'));
    } catch (error) {
      // Directory might not exist or be empty
    }

    return stats;
  }
}

module.exports = new TransformService();

