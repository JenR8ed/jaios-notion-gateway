import crypto from "crypto";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { buildTaskProps, errText, notionFetch, okJson, resolveDbId } from "./_notion.js";

const mcpHandler = createMcpHandler((server) => {
  server.registerTool("notion_search", {
    title: "Search Notion",
    description: "Search pages and databases in Notion.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: z.object({
      query: z.string().min(1),
      page_size: z.number().int().min(1).max(20).optional().default(5),
    }),
  }, async ({ query, page_size }) => {
    const r = await notionFetch("/search", { query, page_size });
    return r.ok ? okJson(r.data.results ?? []) : errText(r.error);
  });

  server.registerTool("notion_query_database", {
    title: "Query Notion Database",
    description: "Query rows from a Notion database (defaults to NOTION_TASKS_DB_ID).",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: z.object({
      database_id: z.string().optional(),
      filter: z.record(z.string(), z.unknown()).optional(),
      sorts: z.array(z.record(z.string(), z.unknown())).optional(),
      page_size: z.number().int().min(1).max(50).optional().default(10),
    }),
  }, async ({ database_id, filter, sorts, page_size }) => {
    const dbId = resolveDbId(database_id);
    if (!dbId) return errText("Missing database_id and NOTION_TASKS_DB_ID.");
    const body: Record<string, unknown> = { page_size };
    if (filter) body.filter = filter;
    if (sorts) body.sorts = sorts;
    const r = await notionFetch(`/databases/${dbId}/query`, body);
    return r.ok ? okJson(r.data.results ?? []) : errText(r.error);
  });

  server.registerTool("notion_create_task", {
    title: "Create Notion Task",
    description: "Create a task page in Notion (defaults to NOTION_TASKS_DB_ID).",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: z.object({
      title: z.string().min(1),
      database_id: z.string().optional(),
      title_property: z.string().optional().default("Name"),
      status: z.string().optional(),
      priority: z.string().optional(),
      due_date: z.string().optional(),
      notes: z.string().optional(),
    }),
  }, async ({ database_id, notes, ...rest }) => {
    const dbId = resolveDbId(database_id);
    if (!dbId) return errText("Missing database_id and NOTION_TASKS_DB_ID.");
    const payload: Record<string, unknown> = { parent: { database_id: dbId }, properties: buildTaskProps(rest) };
    if (notes) payload.children = [{ object: "block", type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: notes } }] } }];
    const r = await notionFetch("/pages", payload, "POST");
    return r.ok ? okJson({ id: r.data.id, url: r.data.url, created_time: r.data.created_time }) : errText(r.error);
  });

  server.registerTool("notion_update_task", {
    title: "Update Notion Task",
    description: "Update properties or archive a Notion task via PATCH /v1/pages/{page_id}.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    inputSchema: z.object({
      page_id: z.string().min(1),
      title: z.string().min(1).optional(),
      title_property: z.string().optional().default("Name"),
      status: z.string().optional(),
      priority: z.string().optional(),
      due_date: z.string().nullable().optional(),
      archived: z.boolean().optional(),
    }),
  }, async ({ page_id, archived, ...rest }) => {
    if (archived === true && process.env.JAIOS_ALLOW_ARCHIVE !== "1") {
      return errText("Archiving Notion tasks is disabled (set JAIOS_ALLOW_ARCHIVE=1 to allow).");
    }
    const props = buildTaskProps(rest);
    const payload: Record<string, unknown> = {};
    if (Object.keys(props).length > 0) payload.properties = props;
    if (archived !== undefined) payload.archived = archived;
    if (Object.keys(payload).length === 0) return errText("Provide at least one field to update.");
    const r = await notionFetch(`/pages/${page_id}`, payload, "PATCH");
    return r.ok ? okJson({ id: r.data.id, url: r.data.url, archived: r.data.archived, last_edited_time: r.data.last_edited_time }) : errText(r.error);
  });
});

function verifyBearerToken(authHeader: string, expectedToken: string): boolean {
  const expectedBuf = Buffer.from(`Bearer ${expectedToken}`, "utf8");
  const providedBuf = Buffer.from(authHeader, "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

async function authedHandler(req: Request): Promise<Response> {
  const expected = process.env.JAIOS_GATEWAY_TOKEN;
  if (!expected) {
    return new Response(JSON.stringify({ error: "Gateway token not configured" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (!verifyBearerToken(req.headers.get("authorization") ?? "", expected)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  return mcpHandler(req);
}

export { authedHandler as GET, authedHandler as POST };
