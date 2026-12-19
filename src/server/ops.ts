import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  activityLogs,
  categories,
  engagements,
  projects,
  proposals,
  reports,
  tasks,
  users,
} from '../db/schema.ts';

export interface StructuredLogEntry {
  id: string;
  ts: string;
  level: 'info' | 'warn' | 'error';
  category: 'http' | 'auth' | 'security' | 'database' | 'ai' | 'billing' | 'email' | 'backup';
  message: string;
  method?: string;
  path?: string;
  statusCode?: number;
  durationMs?: number;
}

export interface OpsAlertEntry {
  id: string;
  ts: string;
  severity: 'info' | 'warning' | 'critical';
  source: string;
  title: string;
  detail: string;
  acknowledged: boolean;
}

export interface BackupRecord {
  id: string;
  createdAt: string;
  createdByUid: string;
  status: 'completed' | 'failed';
  checksumSha256?: string;
  totalRows: number;
  tables: Record<string, number>;
  error?: string;
}

const MAX_LOGS = 200;
const MAX_ALERTS = 100;
const MAX_BACKUPS = 20;

const logBuffer: StructuredLogEntry[] = [];
const alertBuffer: OpsAlertEntry[] = [];
const backupHistory: BackupRecord[] = [];
const serverStartedAt = Date.now();

export function recordLog(entry: Omit<StructuredLogEntry, 'id' | 'ts'>): StructuredLogEntry {
  const full: StructuredLogEntry = {
    id: `log_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    ts: new Date().toISOString(),
    ...entry,
  };
  logBuffer.unshift(full);
  if (logBuffer.length > MAX_LOGS) logBuffer.pop();

  const line = JSON.stringify(full);
  if (full.level === 'error') {
    console.error(line);
  } else if (full.level === 'warn') {
    console.warn(line);
  }
  return full;
}

export function recordAlert(
  alert: Omit<OpsAlertEntry, 'id' | 'ts' | 'acknowledged'>,
): OpsAlertEntry {
  // Deduplicate identical alerts firing within 30 seconds
  const recentDuplicate = alertBuffer.find(
    (a) =>
      !a.acknowledged &&
      a.source === alert.source &&
      a.title === alert.title &&
      Date.now() - Date.parse(a.ts) < 30_000,
  );
  if (recentDuplicate) return recentDuplicate;

  const full: OpsAlertEntry = {
    id: `alt_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    ts: new Date().toISOString(),
    acknowledged: false,
    ...alert,
  };
  alertBuffer.unshift(full);
  if (alertBuffer.length > MAX_ALERTS) alertBuffer.pop();
  return full;
}

export function acknowledgeAlert(alertId: string): boolean {
  const found = alertBuffer.find((a) => a.id === alertId);
  if (!found) return false;
  found.acknowledged = true;
  return true;
}

export function requestLoggingMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith('/api/')) return next();
  const started = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - started;
    const status = res.statusCode;
    const level: StructuredLogEntry['level'] =
      status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';

    recordLog({
      level,
      category: 'http',
      message: `${req.method} ${req.path} -> ${status}`,
      method: req.method,
      path: req.path,
      statusCode: status,
      durationMs,
    });

    if (status >= 500) {
      recordAlert({
        severity: 'critical',
        source: 'http-server',
        title: `Server 5xx error on ${req.path}`,
        detail: `${req.method} ${req.path} responded with HTTP ${status} in ${durationMs}ms.`,
      });
    }
  });
  return next();
}

export async function checkDatabaseHealth(): Promise<{
  connected: boolean;
  latencyMs: number;
  error?: string;
}> {
  const started = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    return { connected: true, latencyMs: Date.now() - started };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Database connection error';
    return { connected: false, latencyMs: Date.now() - started, error: msg };
  }
}

export async function createDatabaseBackupSnapshot(createdByUid: string): Promise<{
  record: BackupRecord;
  snapshot?: Record<string, unknown>;
}> {
  const id = `bkp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const createdAt = new Date().toISOString();
  try {
    const [
      userRows,
      categoryRows,
      projectRows,
      proposalRows,
      engagementRows,
      taskRows,
      reportRows,
      activityRows,
    ] = await Promise.all([
      db.select().from(users),
      db.select().from(categories),
      db.select().from(projects),
      db.select().from(proposals),
      db.select().from(engagements),
      db.select().from(tasks),
      db.select().from(reports),
      db.select().from(activityLogs),
    ]);

    const snapshot = {
      backupId: id,
      createdAt,
      schemaVersion: 'firework-ai-v1',
      data: {
        users: userRows,
        categories: categoryRows,
        projects: projectRows,
        proposals: proposalRows,
        engagements: engagementRows,
        tasks: taskRows,
        reports: reportRows,
        activityLogs: activityRows,
      },
    };

    const payloadJson = JSON.stringify(snapshot);
    const checksumSha256 = crypto.createHash('sha256').update(payloadJson).digest('hex');

    const tables: Record<string, number> = {
      users: userRows.length,
      categories: categoryRows.length,
      projects: projectRows.length,
      proposals: proposalRows.length,
      engagements: engagementRows.length,
      tasks: taskRows.length,
      reports: reportRows.length,
      activityLogs: activityRows.length,
    };
    const totalRows = Object.values(tables).reduce((acc, n) => acc + n, 0);

    const record: BackupRecord = {
      id,
      createdAt,
      createdByUid,
      status: 'completed',
      checksumSha256,
      totalRows,
      tables,
    };
    backupHistory.unshift(record);
    if (backupHistory.length > MAX_BACKUPS) backupHistory.pop();

    recordLog({
      level: 'info',
      category: 'backup',
      message: `Database backup snapshot ${id} completed (${totalRows} rows)`,
    });

    return { record, snapshot };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Database backup failed.';
    const record: BackupRecord = {
      id,
      createdAt,
      createdByUid,
      status: 'failed',
      totalRows: 0,
      tables: {},
      error: message,
    };
    backupHistory.unshift(record);
    if (backupHistory.length > MAX_BACKUPS) backupHistory.pop();

    recordAlert({
      severity: 'critical',
      source: 'backups',
      title: 'Database backup snapshot failed',
      detail: message,
    });
    return { record };
  }
}

export function getOpsOverview() {
  const mem = process.memoryUsage();
  return {
    uptimeSeconds: Math.round((Date.now() - serverStartedAt) / 1000),
    memoryMb: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
    },
    logs: logBuffer.slice(0, 60),
    alerts: alertBuffer.slice(0, 40),
    backups: backupHistory,
  };
}
