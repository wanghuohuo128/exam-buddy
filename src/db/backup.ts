import type { BackupPayload } from '@/types';
import { BACKUP_SCHEMA_VERSION, exportAll, importAll } from './db';

/**
 * 备份导出 / 导入（PRD 7.4）。
 * 纯本地 JSON，不经过任何网络；导入前做格式与版本校验。
 */

export function buildBackupFilename(exportedAt: string): string {
  return `exam-buddy-${exportedAt.slice(0, 10)}.json`;
}

/** 导出为 JSON 文件并触发下载 */
export function downloadBackup(): void {
  void exportAll().then((payload) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildBackupFilename(payload.exportedAt);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

export interface ParseResult {
  ok: boolean;
  error?: string;
  payload?: BackupPayload;
}

/** 校验备份文件：app 标识、schemaVersion 不高于当前版本 */
export function parseBackup(text: string): ParseResult {
  let payload: BackupPayload;
  try {
    payload = JSON.parse(text) as BackupPayload;
  } catch {
    return { ok: false, error: 'importBadFormat' };
  }
  if (!payload || payload.app !== 'exam-buddy') {
    return { ok: false, error: 'importBadFormat' };
  }
  if (typeof payload.schemaVersion !== 'number' || payload.schemaVersion > BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: 'importVersionTooNew' };
  }
  return { ok: true, payload };
}

/** 读取用户选择的备份文件并写库 */
export async function importBackupFile(file: File): Promise<ParseResult> {
  const text = await file.text();
  const parsed = parseBackup(text);
  if (!parsed.ok || !parsed.payload) {
    return parsed;
  }
  await importAll(parsed.payload);
  return { ok: true, payload: parsed.payload };
}
