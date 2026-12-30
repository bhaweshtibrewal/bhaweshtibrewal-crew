// Local usage log: one JSON line per call (time, tool, skill). It never leaves this machine.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface UsageEvent {
  ts: string;
  tool: string;
  skill?: string;
}

export class UsageLog {
  readonly file: string;
  constructor(dataDir: string) {
    this.file = join(dataDir, "usage.jsonl");
    this.dataDir = dataDir;
  }
  private readonly dataDir: string;

  record(tool: string, skill?: string, now: Date = new Date()): void {
    try {
      mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
      const ev: UsageEvent = { ts: now.toISOString(), tool, ...(skill ? { skill } : {}) };
      appendFileSync(this.file, JSON.stringify(ev) + "\n", { mode: 0o600 });
    } catch {
      // the log is a convenience: a failed write never breaks a tool call
    }
  }

  read(): UsageEvent[] {
    let text = "";
    try {
      text = readFileSync(this.file, "utf8");
    } catch {
      return [];
    }
    const out: UsageEvent[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const ev = JSON.parse(line) as UsageEvent;
        if (typeof ev.ts === "string" && typeof ev.tool === "string") out.push(ev);
      } catch {
        // skip a broken line
      }
    }
    return out;
  }
}

export interface UsageSummary {
  today: number;
  week: number;
  rows: { skill: string; today: number; week: number }[];
  tools: { tool: string; week: number }[];
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Today = the local calendar day. Week = the last 7 local days including today. */
export function summarize(events: UsageEvent[], now: Date = new Date()): UsageSummary {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
  const todayKey = dayKey(now);
  const bySkill = new Map<string, { today: number; week: number }>();
  const byTool = new Map<string, number>();
  let today = 0;
  let week = 0;
  for (const ev of events) {
    const t = new Date(ev.ts);
    if (Number.isNaN(t.getTime()) || t.getTime() < start || t.getTime() > now.getTime() + 60000) continue;
    const isToday = dayKey(t) === todayKey;
    week++;
    if (isToday) today++;
    byTool.set(ev.tool, (byTool.get(ev.tool) ?? 0) + 1);
    const key = ev.skill ?? "(catalogue only)";
    const row = bySkill.get(key) ?? { today: 0, week: 0 };
    row.week++;
    if (isToday) row.today++;
    bySkill.set(key, row);
  }
  const rows = [...bySkill.entries()].map(([skill, v]) => ({ skill, ...v })).sort((a, b) => b.week - a.week || a.skill.localeCompare(b.skill));
  const tools = [...byTool.entries()].map(([tool, w]) => ({ tool, week: w })).sort((a, b) => b.week - a.week);
  return { today, week, rows, tools };
}
