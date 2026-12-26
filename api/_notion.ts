const NOTION_VERSION = "2022-06-28";

export const okJson = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

export const errText = (text: string) => ({
  isError: true as const,
  content: [{ type: "text" as const, text }],
});

export const resolveDbId = (dbId?: string) => dbId ?? process.env.NOTION_TASKS_DB_ID;

export function buildTaskProps(args: {
  title?: string;
  title_property?: string;
  status?: string;
  priority?: string;
  due_date?: string | null;
}) {
  const props: Record<string, unknown> = {};
  const titleKey = args.title_property ?? "Name";
  if (args.title !== undefined) props[titleKey] = { title: [{ text: { content: args.title } }] };
  if (args.status !== undefined) props.Status = { status: { name: args.status } };
  if (args.priority !== undefined) props.Priority = { select: { name: args.priority } };
  if (args.due_date !== undefined) {
    props["Due Date"] = args.due_date === null ? { date: null } : { date: { start: args.due_date } };
  }
  return props;
}

export async function notionFetch(
  path: string,
  body: Record<string, unknown>,
  method: "POST" | "PATCH" = "POST"
) {
  const token = process.env.NOTION_TOKEN;
  if (!token) return { ok: false as const, error: "NOTION_TOKEN is not configured." };
  const res = await fetch(`https://api.notion.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) return { ok: false as const, error: `Notion API (${res.status}): ${await res.text()}` };
  return { ok: true as const, data: await res.json() };
}
