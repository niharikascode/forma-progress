import { z } from "zod";

// Contracts for agents (Claude sessions, scripts) that keep Forma up to date.
const key = z.string().trim().min(1).max(200);
const label = z.string().max(300);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .default(null);

/** Upsert projects and tasks by an external key. Re-sending is safe. */
export const syncSchema = z.object({
  projects: z
    .array(
      z.object({
        extKey: key,
        name: z.string().trim().min(1).max(150),
        description: z.string().max(10000).default(""),
        category: z
          .enum(["Work", "Learning", "Research", "Side Project", "Personal"])
          .default("Work"),
        status: z
          .enum(["Active", "Paused", "Completed", "Archived"])
          .default("Active"),
        priority: z.enum(["High", "Medium", "Low"]).default("Medium"),
        color: z
          .enum(["green", "purple", "orange", "blue", "pink"])
          .default("green"),
        targetDate: date,
      }),
    )
    .max(500)
    .default([]),
  tasks: z
    .array(
      z.object({
        extKey: key,
        projectExtKey: key,
        title: z.string().trim().min(1).max(200),
        description: z.string().max(10000).default(""),
        priority: z.enum(["High", "Medium", "Low"]).default("Medium"),
        status: z
          .enum(["Backlog", "Ready", "In Progress", "Blocked", "Done"])
          .default("Backlog"),
        dueDate: date,
      }),
    )
    .max(5000)
    .default([]),
  /** Synced projects missing from this payload are archived (never deleted). */
  archiveMissing: z.boolean().default(false),
});
export type SyncInput = z.input<typeof syncSchema>;

const meta = z.record(
  z.string().max(60),
  z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]),
);

/** A picture of everything the agent oversees, replaced on every push. */
export const commandCenterSchema = z.object({
  generatedAt: z.string().max(40),
  machines: z
    .array(
      z.object({
        id: key,
        name: label,
        role: label.default(""),
        hardware: label.default(""),
        gpu: z
          .object({
            usedMb: z.number().nonnegative(),
            totalMb: z.number().positive(),
            utilization: z.number().min(0).max(100).default(0),
          })
          .nullable()
          .default(null),
        disk: z
          .object({
            usedPercent: z.number().min(0).max(100),
            free: z.string().max(20),
          })
          .nullable()
          .default(null),
        services: z
          .array(
            z.object({
              name: label,
              status: z.string().max(40).default("running"),
              note: label.default(""),
            }),
          )
          .max(100)
          .default([]),
      }),
    )
    .max(50)
    .default([]),
  nodes: z
    .array(
      z.object({
        id: key,
        type: z.string().max(40),
        label,
        status: z.string().max(40).default(""),
        meta: meta.default({}),
      }),
    )
    .max(2000)
    .default([]),
  edges: z
    .array(z.object({ src: key, rel: z.string().max(60), dst: key }))
    .max(10000)
    .default([]),
  agents: z
    .array(
      z.object({
        name: label,
        status: z.string().max(40).default(""),
        where: label.default(""),
      }),
    )
    .max(100)
    .default([]),
  highlights: z
    .array(
      z.object({
        level: z.enum(["info", "warn", "alert"]).default("info"),
        message: z.string().max(500),
      }),
    )
    .max(50)
    .default([]),
});
export type CommandCenter = z.output<typeof commandCenterSchema>;

export const activitySchema = z.object({
  kind: z.string().trim().min(1).max(40).default("note"),
  ref: z.string().max(200).default(""),
  message: z.string().trim().min(1).max(2000),
});
export type Activity = {
  id: number;
  at: string;
  actor: string;
  kind: string;
  ref: string;
  message: string;
};
export const commandTextSchema = z.string().trim().min(1).max(4000);
export const commandResultSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["running", "done", "failed"]),
  result: z.string().max(50_000).default(""),
});
export type AgentCommand = {
  id: string;
  text: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  result: string;
  agent: string;
  createdAt: string;
  updatedAt: string;
};
export type CommandCenterState = {
  snapshot: CommandCenter | null;
  updatedAt: string | null;
  activity: Activity[];
  commands: AgentCommand[];
};
export type ApiToken = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
};
