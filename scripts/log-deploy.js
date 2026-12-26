/*
 * JAIOS Compliance Notes
 * Deployment Location: Local / CI / Vercel
 * Governance Impact: Logs deployment events to JAIOS Deploys DB
 * Sanitization Requirement: Strip PII before Notion write
 * Secrets Handling: Doppler only — process.env.*
 */

import { Client } from '@notionhq/client';
import { z } from 'zod';

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DEPLOYS_DB_ID = process.env.NOTION_DEPLOYS_DB_ID;

const DeployLogSchema = z.object({
  name: z.string(),
  status: z.enum(['success', 'failed', 'halted']),
  environment: z.enum(['development', 'preview', 'production']),
  triggeredBy: z.enum(['webhook', 'manual', 'ci']),
  commitSha: z.string().optional(),
  branch: z.string().optional(),
  notes: z.string().max(2000).optional(),
  haltTrigger: z.boolean().optional().default(false),
});

export async function logDeploy(input) {
  const parsed = DeployLogSchema.safeParse(input);
  if (!parsed.success) {
    console.error('Invalid deploy log payload:', parsed.error);
    return false;
  }

  const { name, status, environment, triggeredBy, commitSha, branch, notes, haltTrigger } = parsed.data;

  try {
    await notion.pages.create({
      parent: { database_id: DEPLOYS_DB_ID },
      properties: {
        Name: { title: [{ text: { content: name } }] },
        Status: { select: { name: status } },
        Environment: { select: { name: environment } },
        'Triggered By': { select: { name: triggeredBy } },
        'Commit SHA': { rich_text: commitSha ? [{ text: { content: commitSha } }] : [] },
        Branch: { rich_text: branch ? [{ text: { content: branch } }] : [] },
        Notes: { rich_text: notes ? [{ text: { content: notes } }] : [] },
      },
      icon: { type: 'emoji', emoji: status === 'success' ? '🚀' : '⚠️' },
    });

    console.log(`✅ Logged deployment to JAIOS Deploys DB: ${name} (${status})`);
    return true;
  } catch (error) {
    console.error('❌ Failed to log to Notion:', error);
    if (haltTrigger) throw error;
    return false;
  }
}

// CLI usage (run via: doppler run -- node scripts/log-deploy.js ...)
import { pathToFileURL } from 'node:url';
const isCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCli) {
  if (!process.env.NOTION_TOKEN || !process.env.NOTION_DEPLOYS_DB_ID) {
    console.error(
      'Missing NOTION_TOKEN or NOTION_DEPLOYS_DB_ID. Run via: doppler run -- node scripts/log-deploy.js'
    );
    process.exit(1);
  }

  const args = process.argv.slice(2);
  const payload = {
    name: args[0] || `Deployment ${new Date().toISOString()}`,
    status: args[1] || 'success',
    environment: args[2] || 'production',
    triggeredBy: 'manual',
    commitSha: process.env.GITHUB_SHA,
    branch: process.env.GITHUB_REF_NAME,
    notes: args.slice(3).join(' ') || 'Logged via script',
  };

  logDeploy(payload).then((ok) => process.exit(ok ? 0 : 1));
}
