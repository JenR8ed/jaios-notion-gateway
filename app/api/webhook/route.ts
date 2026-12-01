/* 
 * JAIOS Compliance Notes
 * Deployment Location: Vercel → jaios-notion-gateway project
 * Governance Impact: Ingests Notion events → triggers deploy-kit + logs to Deploys DB
 * Sanitization Requirement: Strip PII before Notion write
 * Secrets Handling: Doppler only
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { logDeploy } from '../../../scripts/log-deploy.js';

const NotionEventSchema = z.object({
  type: z.string(),
  entity: z.object({ id: z.string().uuid(), type: z.enum(['page', 'database', 'block']) }),
  authors: z.array(z.object({ id: z.string(), type: z.string() })).optional(),
  timestamp: z.string(),
  workspace_id: z.string(),
});

function verifySignature(body: string, signature: string, secret: string): boolean {
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
  const expectedBuf = Buffer.from(`sha256=${expected}`);
  const signatureBuf = Buffer.from(signature);
  if (expectedBuf.length !== signatureBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, signatureBuf);
}

async function routeEvent(event: z.infer<typeof NotionEventSchema>): Promise<string> {
  if (event.type === 'page.updated' || event.type === 'page.created') {
    return `routed:page_update → professionalizer_check`;
  }
  if (event.type === 'database.updated') {
    return `routed:db_update → schema_sync`;
  }
  return `routed:unhandled:${event.type}`;
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-notion-signature') ?? '';
  const secret = process.env.NOTION_WEBHOOK_SECRET ?? '';

  if (!secret || !verifySignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = NotionEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Schema validation failed' }, { status: 422 });
  }

  const routeResult = await routeEvent(parsed.data);

  // Log every webhook event to JAIOS Deploys DB
  await logDeploy({
    name: `Webhook: ${parsed.data.type} @ ${parsed.data.timestamp}`,
    status: 'success',
    environment: 'production', // or make this dynamic later
    triggeredBy: 'webhook',
    commitSha: process.env.GITHUB_SHA, // will be empty locally
    branch: process.env.GITHUB_REF_NAME,
    notes: routeResult,
  });

  return NextResponse.json({ ok: true, routed: routeResult });
}
